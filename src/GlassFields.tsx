import { Fragment, type ReactNode } from 'react'
import { Slider } from '@/components/ui/slider'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { FIELD_DEFS } from './fieldDefs'
import { store } from './store'
import { useEditorState } from './useStore'
import { gt } from '@/i18n'

export default function GlassFields({ id, scope, cp, extraCps, insertAfter, children }: {
  id: string
  scope: 'global' | 'specific'
  cp: number | null
  /** 批量编辑时除主字符外同步应用字段变更的字符码点。 */
  extraCps?: number[]
  insertAfter?: string
  children?: ReactNode
}) {
  const state = useEditorState()
  const source = scope === 'global' || cp === null
    ? state.edits.global
    : (state.edits.specific[cp] ?? {})
  const valueOf = (key: string, fallback: string | number | boolean) =>
    source[key] !== undefined ? source[key] : fallback
  const number = (key: string, fallback: number) => {
    const value = valueOf(key, fallback)
    return typeof value === 'number' ? value : fallback
  }
  const change = (key: string, value: string | number | boolean) => {
    if (scope === 'specific' && cp !== null && extraCps && extraCps.length) {
      store.onFieldChangeMulti([cp, ...extraCps], key, value)
    } else {
      store.onFieldChange(scope, cp, key, value)
    }
  }

  return (
    <div className="fields" id={id}>
      {FIELD_DEFS.flatMap(def => {
        let row: ReactNode
        if (def.type === 'range') {
          const fallback = def.def as number
          const current = number(def.key, fallback)
          row = (
            <div className="field-row" key={def.key}>
              <label className="field-label">{gt(def.label)}</label>
              <div className="slider-wrap">
                <Slider
                  min={def.min ?? 0}
                  max={def.max ?? 100}
                  step={def.step ?? 1}
                  value={[current]}
                  onValueChange={v => change(def.key, v[0])}
                />
              </div>
              <div className="field-num-wrap">
                <Input
                  type="number"
                  className="field-num h-7 px-1"
                  min={def.min}
                  max={def.max}
                  step={def.step}
                  value={String(current)}
                  onChange={e => change(def.key, Number(e.target.value))}
                />
              </div>
              <span className="field-unit">{def.unit}</span>
            </div>
          )
        } else if (def.type === 'check') {
          const on = valueOf(def.key, false) === true
          const angle = number('italicAngle', 12)
          row = (
            <div className="field-row" key={def.key}>
              <label className="field-label">{gt(def.label)}</label>
              <Checkbox checked={on} onCheckedChange={v => change(def.key, v === true)} />
              <div className="field-num-wrap">
                <Input
                  type="number"
                  className="field-num h-7 px-1"
                  min={-45}
                  max={45}
                  step={0.5}
                  disabled={!on}
                  value={String(angle)}
                  onChange={e => change('italicAngle', Number(e.target.value))}
                />
              </div>
              <span className="field-unit">°</span>
            </div>
          )
        } else {
          const color = String(valueOf('color', '#000000'))
          row = (
          <div className="field-row" key={def.key}>
            <label className="field-label">{gt(def.label)}</label>
            <input
              type="color"
              className="color-input"
              value={/^#[0-9a-f]{6}$/i.test(color) ? color : '#000000'}
              onChange={e => change('color', e.target.value)}
            />
            <Input
              className="hex-input h-7 px-2"
              maxLength={7}
              value={color}
              onChange={e => {
                const v = e.target.value
                if (/^#[0-9a-f]{6}$/i.test(v)) change('color', v)
              }}
            />
          </div>
          )
        }
        return insertAfter === def.key
          ? [row, <Fragment key={def.key + '-insert'}>{children}</Fragment>]
          : [row]
      })}
    </div>
  )
}
