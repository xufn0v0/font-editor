import { gt } from '@/i18n'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { Slider } from '@/components/ui/slider'
import { Check, Eraser, Move, Paintbrush, Undo2, X } from 'lucide-react'
import type { GlyphCommands, Repair } from '@/store'

type Tool = 'brush' | 'eraser' | 'move'
type Engine = {
  drawPath: (ctx: CanvasRenderingContext2D, path: unknown, color: string) => void
  toPath: (commands: GlyphCommands) => unknown
}

function engine(): Engine {
  return (window as unknown as { engine: Engine }).engine
}

function clone(commands: GlyphCommands): GlyphCommands {
  return commands.map(cmd => ({ ...cmd }))
}

export default function GlyphEditorDialog({ repair, onClose, onConfirm }: {
  repair: Repair | null
  onClose: () => void
  onConfirm: (commands: GlyphCommands) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const last = useRef({ x: 0, y: 0 })
  const history = useRef<GlyphCommands[]>([])
  const [commands, setCommands] = useState<GlyphCommands>([])
  const [tool, setTool] = useState<Tool>('brush')
  const [color, setColor] = useState('#000000')
  const [size, setSize] = useState(8)
  const [scale, setScale] = useState(1)
  const [rotate, setRotate] = useState(0)
  const [showRef, setShowRef] = useState(true)

  useEffect(() => {
    if (!repair) return
    setCommands(clone(repair.commands))
    setTool('brush')
    setColor('#000000')
    setSize(8)
    setScale(1)
    setRotate(0)
    setShowRef(true)
    history.current = []
  }, [repair])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !repair) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const upm = repair.upm || 1000
    const k = (canvas.width * 0.78) / upm
    ctx.save()
    ctx.translate(canvas.width / 2, canvas.height / 2)
    ctx.rotate(rotate * Math.PI / 180)
    ctx.scale(scale * k, -scale * k)
    if (showRef) {
      ctx.globalAlpha = 0.25
      engine().drawPath(ctx, engine().toPath(repair.commands), '#94a3b8')
      ctx.globalAlpha = 1
    }
    engine().drawPath(ctx, engine().toPath(commands), color)
    ctx.restore()
  }, [commands, repair, color, scale, rotate, showRef])

  const pushHistory = () => {
    history.current.push(clone(commands))
    if (history.current.length > 30) history.current.shift()
  }

  const position = (event: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()
    const upm = repair?.upm || 1000
    const k = (canvas.width * 0.78) / upm
    const cssScale = canvas.width / rect.width
    const px = (event.clientX - rect.left) * cssScale
    const py = (event.clientY - rect.top) * cssScale
    const rad = rotate * Math.PI / 180
    const dx = px - canvas.width / 2
    const dy = py - canvas.height / 2
    const rx = dx * Math.cos(rad) + dy * Math.sin(rad)
    const ry = -dx * Math.sin(rad) + dy * Math.cos(rad)
    return { x: rx / (scale * k), y: -ry / (scale * k) }
  }

  const stamp = (point: { x: number; y: number }): GlyphCommands => {
    const half = size / 2
    return [
      { type: 'M', x: point.x - half, y: point.y - half },
      { type: 'L', x: point.x + half, y: point.y - half },
      { type: 'L', x: point.x + half, y: point.y + half },
      { type: 'L', x: point.x - half, y: point.y + half },
      { type: 'Z' },
    ]
  }

  const eraseAt = (point: { x: number; y: number }) => {
    const radius = Math.max(size, (repair?.upm || 1000) * 0.01)
    let best = -1
    let bestDistance = radius
    commands.forEach((cmd, index) => {
      if (typeof cmd.x !== 'number' || typeof cmd.y !== 'number') return
      const d = Math.hypot(cmd.x - point.x, cmd.y - point.y)
      if (d < bestDistance) { bestDistance = d; best = index }
    })
    if (best < 0) return
    let start = best
    while (start > 0 && commands[start - 1].type !== 'Z') start--
    let end = best
    while (end < commands.length - 1 && commands[end].type !== 'Z') end++
    setCommands(prev => prev.filter((_, index) => index < start || index > end))
  }

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!repair) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drawing.current = true
    pushHistory()
    const point = position(event)
    last.current = point
    if (tool === 'brush') setCommands(prev => [...prev, ...stamp(point)])
    else if (tool === 'eraser') eraseAt(point)
  }

  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !repair) return
    const point = position(event)
    if (tool === 'move') {
      const dx = point.x - last.current.x
      const dy = point.y - last.current.y
      setCommands(prev => prev.map(cmd => {
        const next = { ...cmd }
        ;(['x', 'x1', 'x2'] as const).forEach(key => {
          if (typeof next[key] === 'number') next[key] = (next[key] as number) + dx
        })
        ;(['y', 'y1', 'y2'] as const).forEach(key => {
          if (typeof next[key] === 'number') next[key] = (next[key] as number) + dy
        })
        return next
      }))
      last.current = point
    } else if (tool === 'brush') {
      setCommands(prev => [...prev, ...stamp(point)])
      last.current = point
    } else if (tool === 'eraser') {
      eraseAt(point)
      last.current = point
    }
  }

  return (
    <Dialog open={!!repair} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{gt('字形编辑')} <span className="text-xs opacity-60">{repair?.name}</span></DialogTitle>
        </DialogHeader>
        <div className="editor-tools mt-4">
          <div className="flex gap-1 rounded-md border bg-muted p-0.5">
            {(['brush', 'eraser', 'move'] as Tool[]).map(item => (
              <Button key={item} type="button" size="sm" variant={tool === item ? 'default' : 'ghost'}
                onClick={() => setTool(item)}>
                {{ brush: <><Paintbrush />{gt('画笔')}</>, eraser: <><Eraser />{gt('橡皮')}</>, move: <><Move />{gt('移动')}</> }[item]}
              </Button>
            ))}
          </div>
          <label className="tool-field">{gt('颜色')} <input type="color" className="color-input" value={color} onChange={e => setColor(e.target.value)} /></label>
          <label className="tool-field">{gt('笔触')} <span className="slider-wrap"><Slider min={1} max={80} value={[size]} onValueChange={v => setSize(v[0])} /></span><span className="tool-value">{size}</span></label>
          <Button type="button" size="sm" variant="outline" onClick={() => { if (history.current.length) setCommands(history.current.pop()!) }}><Undo2 />{gt('撤销')}</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => { pushHistory(); setCommands([]) }}><Eraser />{gt('清空')}</Button>
          <label className="tool-field">{gt('缩放')} <span className="slider-wrap"><Slider min={0.2} max={3} step={0.05} value={[scale]} onValueChange={v => setScale(v[0])} /></span><span className="tool-value">{scale.toFixed(2)}×</span></label>
          <label className="tool-field">{gt('旋转')} <span className="slider-wrap"><Slider min={-180} max={180} value={[rotate]} onValueChange={v => setRotate(v[0])} /></span><span className="tool-value">{rotate}°</span></label>
          <label className="tool-field gap-2"><Checkbox checked={showRef} onCheckedChange={v => setShowRef(v === true)} />{gt('参考层')}</label>
        </div>
        <div className="editor-canvas-wrap mt-3">
          <canvas
            ref={canvasRef}
            width={520}
            height={520}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => { drawing.current = false }}
            onPointerCancel={() => { drawing.current = false }}
          />
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose}><X />{gt('取消')}</Button>
          <Button type="button" size="sm" onClick={() => { onConfirm(commands); onClose() }}><Check />{gt('确认')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
