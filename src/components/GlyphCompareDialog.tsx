import { gt } from '@/i18n'
import { useEffect, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { ScanSearch, X } from 'lucide-react'
import { cpOf } from '@/store'

type Glyph = { path: unknown; advanceWidth: number; upm: number }
type Engine = {
  rawGlyph: (cp: number) => Glyph | null
  glyphFor: (cp: number) => Glyph | null
  drawPath: (ctx: CanvasRenderingContext2D, path: unknown, color: string) => void
}

function engine(): Engine {
  return (window as unknown as { engine: Engine }).engine
}

type Mode = 'side' | 'overlay'

/** 单字形放大对比：原始轮廓 vs 调整后轮廓，支持并排 / 叠加与差异高亮。 */
export default function GlyphCompareDialog({ open, onOpenChange, initialChar = '' }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialChar?: string
}) {
  const [char, setChar] = useState(initialChar)
  const [zoom, setZoom] = useState(2)
  const [mode, setMode] = useState<Mode>('side')
  const [showDiff, setShowDiff] = useState(true)
  const origRef = useRef<HTMLCanvasElement>(null)
  const modRef = useRef<HTMLCanvasElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => { if (open) setChar(initialChar || '') }, [open, initialChar])

  const cp = cpOf(char)
  const orig = cp != null ? engine().rawGlyph(cp) : null
  const mod = cp != null ? engine().glyphFor(cp) : null

  useEffect(() => {
    // 在给定 canvas 上按同一坐标系绘制若干字形（后画的半透明叠加在前者之上）。
    const paint = (
      canvas: HTMLCanvasElement | null,
      layers: { glyph: Glyph; color: string; alpha: number }[],
      upmRef: number
    ) => {
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const W = canvas.width, H = canvas.height
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, W, H)
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, W, H)
      if (!layers.length) {
        ctx.fillStyle = '#94a3b8'; ctx.font = '16px sans-serif'; ctx.textAlign = 'center'
        ctx.fillText(gt('无字形'), W / 2, H / 2)
        return
      }
      const k = (W * 0.7 / (upmRef || 1000)) * zoom
      for (const layer of layers) {
        ctx.save()
        ctx.translate(W / 2, H * 0.72)
        ctx.scale(k, -k)
        ctx.globalAlpha = layer.alpha
        engine().drawPath(ctx, layer.glyph.path, layer.color)
        ctx.restore()
      }
    }

    if (mode === 'side') {
      const upm = (orig || mod)?.upm || 1000
      const origLayers: { glyph: Glyph; color: string; alpha: number }[] = []
      const modLayers: { glyph: Glyph; color: string; alpha: number }[] = []
      if (orig) origLayers.push({ glyph: orig, color: '#111827', alpha: 1 })
      if (mod && showDiff && orig) modLayers.push({ glyph: mod, color: '#2563eb', alpha: 0.35 })
      if (mod) modLayers.unshift({ glyph: mod, color: '#111827', alpha: 1 })
      if (orig && showDiff && mod) origLayers.push({ glyph: orig, color: '#ef4444', alpha: 0.3 })
      paint(origRef.current, origLayers, upm)
      paint(modRef.current, modLayers, upm)
    } else {
      const upm = (orig || mod)?.upm || 1000
      const layers: { glyph: Glyph; color: string; alpha: number }[] = []
      if (orig) layers.push({ glyph: orig, color: '#ef4444', alpha: 0.45 })
      if (mod) layers.push({ glyph: mod, color: '#2563eb', alpha: 0.5 })
      paint(overlayRef.current, layers, upm)
    }
  }, [zoom, mode, showDiff, orig, mod])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle><ScanSearch className="inline size-4 mr-1" />{gt('单字形放大对比')}</DialogTitle>
          <DialogDescription>{gt('放大查看某个字符的原始轮廓与修改后轮廓，快速检查修符与字重效果。')}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-3 mt-3">
          <label className="flex items-center gap-2 text-xs">
            {gt('字符')}
            <Input className="h-8 w-20 text-center" value={char} maxLength={2} spellCheck={false}
              placeholder={gt('输入一个字符')} onChange={e => setChar(e.target.value)} />
          </label>
          <div className="flex gap-1 rounded-md border bg-muted p-0.5">
            <Button type="button" size="sm" variant={mode === 'side' ? 'default' : 'ghost'} onClick={() => setMode('side')}>
              {gt('并排')}
            </Button>
            <Button type="button" size="sm" variant={mode === 'overlay' ? 'default' : 'ghost'} onClick={() => setMode('overlay')}>
              {gt('叠加')}
            </Button>
          </div>
          <label className="flex items-center gap-2 text-xs min-w-40">
            {gt('缩放')}
            <span className="slider-wrap flex-1"><Slider min={1} max={6} step={0.1} value={[zoom]} onValueChange={v => setZoom(v[0])} /></span>
            <span className="tool-value">{zoom.toFixed(1)}×</span>
          </label>
          <label className="flex items-center gap-2 text-xs">
            <Checkbox checked={showDiff} onCheckedChange={v => setShowDiff(v === true)} />
            {gt('差异高亮')}
          </label>
          <Button type="button" size="sm" variant="ghost" onClick={() => onOpenChange(false)}><X />{gt('关闭')}</Button>
        </div>

        {mode === 'side' ? (
          <div className="grid grid-cols-2 gap-3 mt-3">
            <div>
              <div className="text-xs text-muted-foreground mb-1">{gt('原始')}</div>
              <canvas ref={origRef} width={480} height={480} className="glyph-compare-canvas" />
            </div>
            <div>
              <div className="text-xs text-muted-foreground mb-1">{gt('修改后')}</div>
              <canvas ref={modRef} width={480} height={480} className="glyph-compare-canvas" />
            </div>
          </div>
        ) : (
          <div className="mt-3">
            <div className="flex gap-4 text-xs text-muted-foreground mb-1">
              <span><i className="diff-swatch diff-orig" />{gt('原始')}</span>
              <span><i className="diff-swatch diff-mod" />{gt('修改后')}</span>
            </div>
            <canvas ref={overlayRef} width={960} height={480} className="glyph-compare-canvas" />
          </div>
        )}
        <p className="hint mt-2">
          {mode === 'overlay'
            ? gt('叠加模式下红色为原始轮廓、蓝色为修改后轮廓，重叠区域呈紫色。')
            : gt('并排模式下半透明色块标出另一版本的轮廓，便于看出改动。')}
        </p>
      </DialogContent>
    </Dialog>
  )
}
