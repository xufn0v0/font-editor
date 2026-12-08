export type FieldDef = {
  key: string
  label: string
  type: 'range' | 'check' | 'color'
  min?: number
  max?: number
  step?: number
  def: string | number | boolean
  unit?: string
}

export const FIELD_DEFS: FieldDef[] = [
  { key: 'size', label: '字号', type: 'range', min: 50, max: 200, step: 1, def: 100, unit: '%' },
  { key: 'widthScale', label: '字宽', type: 'range', min: 50, max: 150, step: 1, def: 100, unit: '%' },
  { key: 'letterSpacing', label: '字距', type: 'range', min: -20, max: 60, step: 1, def: 0, unit: '%' },
  { key: 'weight', label: '字重', type: 'range', min: 100, max: 900, step: 10, def: 400, unit: '' },
  { key: 'italic', label: '斜体', type: 'check', def: false },
  { key: 'xOffset', label: '水平偏移', type: 'range', min: -40, max: 40, step: 1, def: 0, unit: '%' },
  { key: 'baseline', label: '垂直偏移', type: 'range', min: -40, max: 40, step: 1, def: 0, unit: '%' },
  { key: 'color', label: '颜色', type: 'color', def: '#000000' },
  { key: 'fine', label: '对比度', type: 'range', min: 0, max: 100, step: 1, def: 50, unit: '' },
  { key: 'brightness', label: '亮度', type: 'range', min: 0, max: 200, step: 1, def: 100, unit: '%' },
  { key: 'hue', label: '色相', type: 'range', min: 0, max: 360, step: 1, def: 0, unit: '°' },
]
