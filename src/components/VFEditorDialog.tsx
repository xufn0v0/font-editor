import { gt } from '@/i18n'
import { useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { Input } from '@/components/ui/input'
import { Check, Download, LoaderCircle, SlidersHorizontal, X } from 'lucide-react'
import { store, type VFAxis } from '@/store'
import { useEditorState } from '@/useStore'
import { applyVFInstanceAsFont, exportVFInstance } from '@/services/editorService'
import { toast } from '@/components/ui/sonner'

/** 可变字体轴向编辑：调整 fvar 轴值，实例化为静态字体应用或导出。 */
export default function VFEditorDialog({ open, onOpenChange }: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const state = useEditorState()
  const [busy, setBusy] = useState(false)
  const [fileName, setFileName] = useState('')
  const axes = state.vf.axes
  const values = state.vf.values

  const setAxis = (axis: VFAxis, value: number) => store.setVFValue(axis.tag, value)

  const doApply = async () => {
    if (busy) return
    setBusy(true)
    try {
      await applyVFInstanceAsFont(values, msg => toast(msg))
      store.toast(gt('已应用为当前字体'))
      onOpenChange(false)
    } catch (e) {
      store.toast(gt('实例化失败：') + (e instanceof Error ? e.message : String(e)))
    } finally { setBusy(false) }
  }

  const doExport = async () => {
    if (busy) return
    setBusy(true)
    try {
      await exportVFInstance(values, fileName.trim() || 'variable-instance', msg => toast(msg))
      onOpenChange(false)
    } catch (e) {
      store.toast(gt('导出失败：') + (e instanceof Error ? e.message : String(e)))
    } finally { setBusy(false) }
  }

  return (
    <Dialog open={open} onOpenChange={o => { if (!busy) onOpenChange(o) }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle><SlidersHorizontal className="inline size-4 mr-1" />{gt('可变字体轴向编辑')}</DialogTitle>
          <DialogDescription>{gt('当前字体是可变字体。调整轴向值后，可实例化为静态字体应用到工作区，或直接导出。')}</DialogDescription>
        </DialogHeader>
        <div className="mt-4 space-y-4">
          {axes.length === 0 && <p className="hint">{gt('当前字体没有可变轴。')}</p>}
          {axes.map(axis => {
            const val = values[axis.tag] ?? axis.def
            const span = axis.max - axis.min
            const step = span >= 100 ? 1 : (span >= 10 ? 0.1 : 0.01)
            return (
              <div key={axis.tag} className="vf-axis-row">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium">{axis.name} <span className="text-muted-foreground">({axis.tag})</span></span>
                  <Input type="number" className="h-7 w-24" value={val} step={step}
                    min={axis.min} max={axis.max}
                    onChange={e => setAxis(axis, Math.min(axis.max, Math.max(axis.min, Number(e.target.value))))} />
                </div>
                <Slider min={axis.min} max={axis.max} step={step} value={[val]}
                  onValueChange={v => setAxis(axis, v[0])} />
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>{axis.min}</span><span>{gt('默认')} {axis.def}</span><span>{axis.max}</span>
                </div>
              </div>
            )
          })}
          {axes.length > 0 && (
            <>
              <label className="block text-xs">{gt('导出文件名（不含扩展名）')}
                <Input className="h-9 mt-1" value={fileName} spellCheck={false}
                  placeholder={gt('可变字体实例')} onChange={e => setFileName(e.target.value)} />
              </label>
              <p className="hint">{gt('实例化需要启动本地字体引擎，首次约需数秒。')}</p>
            </>
          )}
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}><X />{gt('关闭')}</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy || !axes.length} onClick={() => void doApply()}>
            {busy ? <LoaderCircle className="animate-spin" /> : <Check />}{gt('应用为当前字体')}
          </Button>
          <Button type="button" size="sm" disabled={busy || !axes.length} onClick={() => void doExport()}>
            {busy ? <LoaderCircle className="animate-spin" /> : <Download />}{gt('导出此实例')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
