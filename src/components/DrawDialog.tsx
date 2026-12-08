import { gt } from '@/i18n'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Slider } from '@/components/ui/slider'
import { Check, Eraser, Settings2, Undo2, X } from 'lucide-react'

export default function DrawDialog({ open, onClose, onConfirm }: {
  open: boolean
  onClose: () => void
  onConfirm: (dataURL: string) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const last = useRef({ x: 0, y: 0 })
  const history = useRef<ImageData[]>([])
  const [color, setColor] = useState('#000000')
  const [size, setSize] = useState(6)
  const [width, setWidth] = useState(240)
  const [height, setHeight] = useState(240)

  const context = () => {
    const ctx = canvasRef.current?.getContext('2d') ?? null
    if (ctx) {
      ctx.strokeStyle = color
      ctx.lineWidth = size
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
    }
    return ctx
  }

  useEffect(() => {
    if (!open) return
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    history.current = []
  }, [open])

  const resize = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const w = Math.min(800, Math.max(32, width || 240))
    const h = Math.min(800, Math.max(32, height || 240))
    canvas.width = w
    canvas.height = h
    const ctx = context()
    if (ctx) {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, w, h)
    }
  }

  const position = (event: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()
    return {
      x: (event.clientX - rect.left) * canvas.width / rect.width,
      y: (event.clientY - rect.top) * canvas.height / rect.height,
    }
  }

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    const ctx = context()
    if (!ctx) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drawing.current = true
    history.current.push(ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height))
    last.current = position(event)
  }

  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const ctx = context()
    if (!ctx || !drawing.current) return
    const point = position(event)
    ctx.beginPath()
    ctx.moveTo(last.current.x, last.current.y)
    ctx.lineTo(point.x, point.y)
    ctx.stroke()
    last.current = point
  }

  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onClose() }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>{gt('画板')}</DialogTitle></DialogHeader>
        <div className="tool-row mt-4">
          <label className="tool-field">{gt('颜色')} <input type="color" className="color-input" value={color} onChange={e => setColor(e.target.value)} /></label>
          <label className="tool-field">{gt('粗细')} <span className="slider-wrap"><Slider min={1} max={40} value={[size]} onValueChange={v => setSize(v[0])} /></span><span className="tool-value">{size}</span></label>
          <label className="tool-field">{gt('画布宽')} <Input type="number" className="h-8 w-20" min={32} max={800} value={String(width)} onChange={e => setWidth(Number(e.target.value))} /></label>
          <label className="tool-field">{gt('画布高')} <Input type="number" className="h-8 w-20" min={32} max={800} value={String(height)} onChange={e => setHeight(Number(e.target.value))} /></label>
          <Button type="button" size="sm" variant="outline" onClick={resize}><Settings2 />{gt('调整')}</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => {
            const ctx = context()
            if (ctx && history.current.length) ctx.putImageData(history.current.pop()!, 0, 0)
          }}><Undo2 />{gt('撤销')}</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => {
            const ctx = context()
            if (!ctx) return
            history.current.push(ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height))
            ctx.fillStyle = '#fff'
            ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
          }}><Eraser />{gt('清空')}</Button>
        </div>
        <div className="editor-canvas-wrap mt-3">
          <canvas
            ref={canvasRef}
            width={240}
            height={240}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => { drawing.current = false }}
            onPointerCancel={() => { drawing.current = false }}
          />
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose}><X />{gt('取消')}</Button>
          <Button type="button" size="sm" onClick={() => {
            const canvas = canvasRef.current
            if (canvas) onConfirm(canvas.toDataURL('image/png'))
            onClose()
          }}><Check />{gt('确定')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
