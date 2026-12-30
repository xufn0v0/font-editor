import { gt } from '@/i18n'
/* React 是唯一状态源；window.APP 只是给 font-engine.js 读的同步镜像。 */
export type GlyphCommands = Record<string, unknown>[]

export type FieldMap = Record<string, string | number | boolean>
export type Edits = {
  global: FieldMap
  specific: Record<number, FieldMap>
  _excludeOn?: boolean
  _exclude?: string
  _batch?: Record<number, boolean>
}

export type Repair = {
  id: string
  name: string
  char: string
  cp: number | null
  dataURL: string | null
  commands: GlyphCommands
  advanceWidth: number
  upm: number
}

export type SwapRow = { from: string; to: string }
export type FontAsset = { name: string; font: unknown; buffer: ArrayBuffer }
export type Override = { commands: GlyphCommands; advanceWidth: number; upm: number; source?: string }

export type PreviewPlatform = 'ios' | 'android' | 'windows' | null
export type VFAxis = { tag: string; min: number; max: number; def: number; name: string }
export type VFState = { axes: VFAxis[]; values: Record<string, number> }
export type Theme = 'light' | 'dark' | 'system'
export type ThemeInfo = { theme: Theme; systemDark: boolean; background: PageBackground }
export type BackgroundMode = 'theme' | 'color' | 'gradient' | 'image'
export type PageBackground = { mode: BackgroundMode; value: string }
/** 字体垂直度量覆盖值（font units）；null 表示保持原字体。 */
export type FontMetrics = { ascender: number | null; descender: number | null; lineGap: number | null }
export type Notice = { id: number; text: string } | null

export type EditorState = {
  originalBuffer: ArrayBuffer | null
  originalFont: unknown
  fontName: string
  fontFamily: string
  fontStyle: string
  edits: Edits
  overrides: Record<number, Override>
  repairs: Repair[]
  replaceFonts: FontAsset[]
  replaceTarget: FontAsset | null
  swaps: SwapRow[]
  history: string[]
  future: string[]
  metrics: FontMetrics
  previews: { orig: number; mod: number }
  previewText: string
  showBounds: boolean
  notifyOn: boolean
  previewPlatform: PreviewPlatform
  vf: VFState
  theme: Theme
  systemDark: boolean
  background: PageBackground
  status: string
  notice: Notice
  noticeSeq: number
}

export type Config = {
  version: number
  edits: Edits
  overrides: Record<number, Override>
  repairs: Repair[]
  swaps: SwapRow[]
  fontName: string
  fontFamily: string
  metrics?: FontMetrics
}

/** 项目文件的数据载荷：字体二进制 + 全部编辑 + 预览偏好（base64 编解码在 editorService 完成）。 */
export type ProjectData = {
  format: 'zizao-project'
  version: number
  savedAt: string
  fontName: string
  fontFamily: string
  fontStyle: string
  fontBuffer: ArrayBuffer
  edits: Edits
  overrides: Record<number, Override>
  repairs: Repair[]
  swaps: SwapRow[]
  metrics: FontMetrics
  replaceFonts: { name: string; buffer: ArrayBuffer }[]
  prefs: {
    previewText: string
    showBounds: boolean
    notifyOn: boolean
    previewPlatform: PreviewPlatform
    theme: Theme
    background: PageBackground
  }
}

type CommitOptions = { history?: boolean; persist?: boolean }

/** 写入 localStorage 的用户偏好；所有写入点共用，避免切换主题/背景时漏字段。 */
type PersistedState = Pick<EditorState,
  'edits' | 'overrides' | 'repairs' | 'swaps' | 'theme' | 'background' |
  'showBounds' | 'notifyOn' | 'previewText' | 'metrics' | 'previewPlatform'>

function persistedPayload(s: EditorState): PersistedState {
  return {
    edits: s.edits,
    overrides: s.overrides,
    repairs: s.repairs,
    swaps: s.swaps,
    theme: s.theme,
    background: s.background,
    showBounds: s.showBounds,
    notifyOn: s.notifyOn,
    previewText: s.previewText,
    metrics: s.metrics,
    previewPlatform: s.previewPlatform,
  }
}

/** 校验度量覆盖值：每项必须是有限数字或 null。 */
function readMetrics(raw: unknown): FontMetrics | null {
  if (!raw || typeof raw !== 'object') return null
  const m = raw as Partial<FontMetrics>
  const pick = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v)) ? v : null
  return { ascender: pick(m.ascender), descender: pick(m.descender), lineGap: pick(m.lineGap) }
}

const SYMBOL_CHARS = '！？。，、；：“”‘’（）【】《》—…·,.!?;:()"\'[]{}<>-_=+/\\@#$%^&*|~`'
const QUOTE_PAIRS: [string, string][] = [['“', '”'], ['‘', '’'], ['"', '"'], ["'", "'"]]

function initialState(): EditorState {
  return {
    originalBuffer: null,
    originalFont: null,
    fontName: gt('字体'),
    fontFamily: 'MyFont',
    fontStyle: 'Regular',
    edits: { global: {}, specific: {} },
    overrides: {},
    repairs: [],
    replaceFonts: [],
    replaceTarget: null,
    swaps: [],
    history: [],
    future: [],
    metrics: { ascender: null, descender: null, lineGap: null },
    previews: { orig: 1, mod: 1 },
    previewText: gt('我的爱 字体编辑 123 ❅ 测试'),
    showBounds: false,
    notifyOn: true,
    previewPlatform: null,
    vf: { axes: [], values: {} },
    theme: 'system',
    systemDark: false,
    background: { mode: 'theme', value: '' },
    // 状态存中文 key，显示时再 gt()：否则切语言后这里会停留在初始语言。
    status: '等待导入字体',
    notice: null,
    noticeSeq: 0,
  }
}

function historyPayload(s: EditorState): string {
  return JSON.stringify({
    edits: s.edits,
    overrides: s.overrides,
    repairs: s.repairs,
    swaps: s.swaps,
    fontName: s.fontName,
    fontFamily: s.fontFamily,
    fontStyle: s.fontStyle,
    metrics: s.metrics,
  })
}

function cpOf(ch: string): number | null {
  const first = Array.from(ch)[0]
  return first ? first.codePointAt(0) ?? null : null
}

function syncMirror(s: EditorState) {
  const w = window as unknown as { APP?: Record<string, unknown> }
  if (!w.APP) w.APP = {}
  Object.assign(w.APP, {
    originalBuffer: s.originalBuffer,
    originalFont: s.originalFont,
    fontName: s.fontName,
    fontFamily: s.fontFamily,
    fontStyle: s.fontStyle,
    edits: s.edits,
    overrides: s.overrides,
    repairs: s.repairs,
    replaceFonts: s.replaceFonts,
    replaceTarget: s.replaceTarget,
    swaps: s.swaps,
    history: s.history,
    previews: s.previews,
    metrics: s.metrics,
    baseSize: 48,
  })
}

class EditorStore {
  private state: EditorState = initialState()
  private listeners = new Set<() => void>()
  private themeListeners = new Set<() => void>()
  private themeSnapshot: ThemeInfo = { theme: 'system', systemDark: false, background: { mode: 'theme', value: '' } }
  private initialized = false
  private systemMedia: MediaQueryList | null = null

  getState = (): EditorState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** 主题单独订阅：切换主题只通知这里，不触发整个 App（及 88 个玻璃 canvas）重渲染。 */
  subscribeTheme = (listener: () => void): (() => void) => {
    this.themeListeners.add(listener)
    return () => this.themeListeners.delete(listener)
  }

  getThemeSnapshot = (): ThemeInfo => this.themeSnapshot

  private emit() {
    this.listeners.forEach(listener => listener())
  }

  private emitTheme() {
    this.themeSnapshot = { theme: this.state.theme, systemDark: this.state.systemDark, background: this.state.background }
    this.themeListeners.forEach(listener => listener())
  }

  private commit(updater: (prev: EditorState) => Partial<EditorState>, options: CommitOptions = {}) {
    const prev = this.state
    const next: EditorState = { ...prev, ...updater(prev) }
    if (options.history) {
      next.history = [...prev.history, historyPayload(prev)].slice(-40)
      next.future = [] // 产生新操作后，之前撤销的动作不能再重做
    }
    this.state = next
    syncMirror(next)
    if (options.persist) this.saveLocal()
    this.emit()
  }

  private prefersDark() {
    return this.systemMedia?.matches ?? false
  }

  private applyTheme() {
    const mode = this.state.theme
    const resolved = mode === 'system' ? (this.prefersDark() ? 'dark' : 'light') : mode
    document.documentElement.classList.toggle('dark', resolved === 'dark')
    document.documentElement.dataset.theme = resolved
    document.documentElement.dataset.themeMode = mode
    this.applyBackground()
  }

  /** 页面背景独立于配色主题；theme 模式回落为 CSS 的 bg-background。 */
  private applyBackground() {
    const bg = this.state.background
    const root = document.documentElement
    root.dataset.bgMode = bg.mode
    if (bg.mode === 'theme' || !bg.value) {
      root.style.removeProperty('--page-bg')
      return
    }
    // 图片背景由独立的 <img> 层渲染：浏览器对 CSS 自定义属性值的长度有限制，
    // 照片级 data URL（>1MB）写入 --page-bg 会静默失败；img.src 无此限制。
    if (bg.mode === 'image') {
      root.style.removeProperty('--page-bg')
      return
    }
    root.style.setProperty('--page-bg', bg.value)
  }

  private watchSystemTheme() {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    this.systemMedia = media
    const onChange = (event: MediaQueryListEvent) => {
      // 只更新主题切片并单独通知，避免整棵组件树重渲染。
      this.state = { ...this.state, systemDark: event.matches }
      if (this.state.theme === 'system') this.applyTheme()
      this.emitTheme()
    }
    if (typeof media.addEventListener === 'function') media.addEventListener('change', onChange)
    else media.addListener(onChange)
  }

  init() {
    if (this.initialized) return
    this.initialized = true

    const w = window as unknown as { util?: Record<string, unknown> }
    if (w.util) {
      // font-engine.js 通过 util.isExcluded 读取排除字符；改为直接读 React 状态。
      w.util.isExcluded = (cp: number) => {
        const s = this.getState()
        if (!s.edits._excludeOn || !s.edits._exclude) return false
        return Array.from(s.edits._exclude).some(ch => ch.codePointAt(0) === cp)
      }
    }

    this.watchSystemTheme()

    let theme: Theme = 'system'
    try {
      const raw = localStorage.getItem('zizao_state_v1')
      if (raw) {
        const saved = JSON.parse(raw) as Partial<EditorState> & { theme?: string }
        theme = saved.theme === 'dark' || saved.theme === 'light' || saved.theme === 'system'
          ? saved.theme
          : 'system'
        const savedBg = saved.background
        const background = savedBg && ['theme', 'color', 'gradient', 'image'].includes(savedBg.mode)
          ? { mode: savedBg.mode, value: typeof savedBg.value === 'string' ? savedBg.value : '' }
          : this.state.background
        this.state = {
          ...this.state,
          edits: saved.edits ?? this.state.edits,
          overrides: saved.overrides ?? this.state.overrides,
          repairs: saved.repairs ?? this.state.repairs,
          swaps: saved.swaps ?? this.state.swaps,
          theme,
          systemDark: this.prefersDark(),
          background,
          showBounds: typeof saved.showBounds === 'boolean' ? saved.showBounds : this.state.showBounds,
          notifyOn: typeof saved.notifyOn === 'boolean' ? saved.notifyOn : this.state.notifyOn,
          previewText: typeof saved.previewText === 'string' ? saved.previewText : this.state.previewText,
          metrics: readMetrics(saved.metrics) ?? this.state.metrics,
          previewPlatform: (saved.previewPlatform === null || saved.previewPlatform === 'ios'
            || saved.previewPlatform === 'android' || saved.previewPlatform === 'windows')
            ? saved.previewPlatform : this.state.previewPlatform,
        }
      }
    } catch {
      /* 忽略损坏的本地数据 */
    }
    this.state = { ...this.state, systemDark: this.prefersDark() }
    this.applyTheme()
    syncMirror(this.state)
    this.emitTheme()
    this.emit()
  }

  saveLocal() {
    const s = this.state
    try {
      localStorage.setItem('zizao_state_v1', JSON.stringify(persistedPayload(s)))
    } catch {
      /* 忽略存储异常 */
    }
  }

  toast(text: string) {
    this.commit(prev => ({ noticeSeq: prev.noticeSeq + 1, notice: { id: prev.noticeSeq + 1, text } }))
  }

  setStatus(status: string) {
    this.commit(() => ({ status }))
  }

  setPreviewText(previewText: string) {
    this.commit(() => ({ previewText }), { persist: true })
  }

  setShowBounds(showBounds: boolean) {
    this.commit(() => ({ showBounds }), { persist: true })
  }

  setNotifyOn = (notifyOn: boolean) => {
    this.commit(() => ({ notifyOn }), { persist: true })
  }

  setZoom(target: 'orig' | 'mod', value: number) {
    this.commit(prev => ({ previews: { ...prev.previews, [target]: value } }))
  }

  setTheme(theme: Theme) {
    // 先同步渲染主题（不等待 React），再单独通知主题订阅者；全程不碰 commit/emit，
    // 因此主题切换不会重渲染整个工作区与所有玻璃 canvas。
    this.state = { ...this.state, theme, systemDark: this.prefersDark() }
    this.applyTheme()
    this.emitTheme()
    try { localStorage.setItem('zizao_state_v1', JSON.stringify(persistedPayload(this.state))) } catch { /* 忽略存储异常 */ }
  }

  /** 设置页面背景。与主题类似，直接改根节点样式，不触发整棵组件树重渲染。 */
  setBackground(background: PageBackground) {
    this.state = { ...this.state, background }
    this.applyBackground()
    this.emitTheme()
    try { localStorage.setItem('zizao_state_v1', JSON.stringify(persistedPayload(this.state))) } catch { /* 忽略存储异常 */ }
  }

  setFontLoaded(payload: { buffer: ArrayBuffer; font: unknown; name: string; family: string }) {
    this.commit(() => ({
      originalBuffer: payload.buffer,
      originalFont: payload.font,
      fontName: payload.name,
      fontFamily: payload.family,
      fontStyle: 'Regular',
      metrics: { ascender: null, descender: null, lineGap: null },
      overrides: {},
      repairs: [],
      replaceFonts: [],
      replaceTarget: null,
      status: '已加载：' + payload.name,
    }), { history: true, persist: true })
  }

  setFontMeta(fontFamily: string, fontStyle: string) {
    this.commit(() => ({ fontFamily, fontStyle }), { history: true, persist: true })
  }

  /** 设置字体垂直度量覆盖；传 null 表示保持原字体。 */
  setMetrics(patch: Partial<FontMetrics>) {
    this.commit(prev => ({ metrics: { ...prev.metrics, ...patch } }), { history: true, persist: true })
  }

  /** 平台渲染模拟切换（仅影响预览，不写入字体）。 */
  setPreviewPlatform(platform: PreviewPlatform) {
    this.commit(() => ({ previewPlatform: platform }), { persist: true })
  }

  /** 设置导入字体的可变轴定义（导入时调用，非持久化——字体不落盘）。 */
  setVFAxes(axes: VFAxis[]) {
    const values: Record<string, number> = {}
    axes.forEach(a => { values[a.tag] = a.def })
    this.commit(() => ({ vf: { axes, values } }))
  }

  /** 更新某个可变轴的当前值（非持久化）。 */
  setVFValue(tag: string, value: number) {
    this.commit(prev => ({ vf: { ...prev.vf, values: { ...prev.vf.values, [tag]: value } } }))
  }

  onFieldChange(scope: 'global' | 'specific', cp: number | null, key: string, value: string | number | boolean) {
    this.commit(prev => {
      if (scope === 'global' || cp === null) {
        return { edits: { ...prev.edits, global: { ...prev.edits.global, [key]: value } } }
      }
      const current = prev.edits.specific[cp] ?? {}
      return {
        edits: {
          ...prev.edits,
          specific: { ...prev.edits.specific, [cp]: { ...current, [key]: value } },
        },
      }
    }, { persist: true })
  }

  /** 把一个字段变更同时应用到多个字符（批量编辑：第一个是主字符，其余同步）。 */
  onFieldChangeMulti(cps: number[], key: string, value: string | number | boolean) {
    this.commit(prev => {
      const specific = { ...prev.edits.specific }
      cps.forEach(cp => {
        if (cp === null || !Number.isFinite(cp)) return
        specific[cp] = { ...(specific[cp] ?? {}), [key]: value }
      })
      return { edits: { ...prev.edits, specific } }
    }, { persist: true })
  }

  setExclude(excludeOn: boolean, exclude?: string) {
    this.commit(prev => ({
      edits: { ...prev.edits, _excludeOn: excludeOn, _exclude: exclude ?? prev.edits._exclude ?? '' },
    }), { persist: true })
  }

  setExcludeChars(exclude: string) {
    this.commit(prev => ({ edits: { ...prev.edits, _exclude: exclude } }), { persist: true })
  }

  setBatchTargets(type: 'digits' | 'symbols', on: boolean) {
    const chars = type === 'digits' ? '0123456789' : SYMBOL_CHARS
    this.commit(prev => {
      const batch = { ...(prev.edits._batch ?? {}) }
      Array.from(chars).forEach(ch => {
        const cp = ch.codePointAt(0)
        if (cp === undefined) return
        if (on) batch[cp] = true
        else delete batch[cp]
      })
      return { edits: { ...prev.edits, _batch: batch } }
    }, { persist: true })
  }

  applyBatch(chars: string[], apply: boolean, sourceCp: number | null) {
    this.commit(prev => {
      const source = sourceCp === null ? {} : (prev.edits.specific[sourceCp] ?? {})
      const specific = { ...prev.edits.specific }
      chars.forEach(ch => {
        const cp = ch.codePointAt(0)
        if (cp === undefined) return
        if (apply) specific[cp] = { ...source }
        else delete specific[cp]
      })
      return { edits: { ...prev.edits, specific } }
    }, { history: true, persist: true })
  }

  centerQuotes() {
    this.commit(prev => {
      if (!prev.originalFont) return {}
      const specific = { ...prev.edits.specific }
      QUOTE_PAIRS.forEach(([left, right]) => {
        [left, right].forEach(ch => {
          const cp = ch.codePointAt(0)
          if (cp === undefined) return
          specific[cp] = { ...(specific[cp] ?? {}), baseline: 20, size: 85 }
        })
      })
      return { edits: { ...prev.edits, specific } }
    }, { history: true, persist: true })
  }

  clearSpecific(cp: number) {
    this.commit(prev => {
      const specific = { ...prev.edits.specific }
      delete specific[cp]
      return { edits: { ...prev.edits, specific } }
    }, { history: true, persist: true })
  }

  clearSpecificMany(cps: number[]) {
    this.commit(prev => {
      const specific = { ...prev.edits.specific }
      cps.forEach(cp => { delete specific[cp] })
      return { edits: { ...prev.edits, specific } }
    }, { history: true, persist: true })
  }

  setOverrides(overrides: Record<number, Override>) {
    this.commit(() => ({ overrides }), { history: true, persist: true })
  }

  applyReplace(overrides: Record<number, Override>) {
    this.commit(prev => ({ overrides: { ...prev.overrides, ...overrides } }), { history: true, persist: true })
  }

  applySwap(overrides: Record<number, Override>, swaps: SwapRow[]) {
    this.commit(prev => {
      const specific = { ...prev.edits.specific }
      Object.keys(overrides).forEach(key => { delete specific[Number(key)] })
      return { overrides: { ...prev.overrides, ...overrides }, swaps, edits: { ...prev.edits, specific } }
    }, { history: true, persist: true })
  }

  addRepairs(items: Repair[]) {
    this.commit(prev => ({ repairs: [...prev.repairs, ...items] }), { history: true, persist: true })
  }

  updateRepair(id: string, patch: Partial<Repair>) {
    this.commit(prev => ({ repairs: prev.repairs.map(item => item.id === id ? { ...item, ...patch } : item) }), { persist: true })
  }

  removeRepair(id: string) {
    this.commit(prev => {
      const target = prev.repairs.find(item => item.id === id)
      const overrides = { ...prev.overrides }
      if (target?.cp !== null && target?.cp !== undefined) delete overrides[target.cp]
      return { repairs: prev.repairs.filter(item => item.id !== id), overrides }
    }, { history: true, persist: true })
  }

  assignChar(id: string, ch: string) {
    const cp = cpOf(ch)
    if (cp === null) return
    this.commit(prev => {
      const overrides = { ...prev.overrides }
      const repairs = prev.repairs.map(item => {
        if (item.id !== id) return item
        if (item.cp !== null) delete overrides[item.cp]
        overrides[cp] = {
          commands: item.commands.map(cmd => ({ ...cmd })),
          advanceWidth: item.advanceWidth,
          upm: item.upm || 1000,
        }
        return { ...item, char: ch, cp }
      })
      return { repairs, overrides }
    }, { history: true, persist: true })
  }

  setReplaceTarget(target: FontAsset | null) {
    this.commit(() => ({ replaceTarget: target }))
  }

  addReplaceFont(font: FontAsset) {
    this.commit(prev => ({ replaceFonts: [...prev.replaceFonts, font] }))
  }

  useCurrentAsTarget() {
    this.commit(prev => {
      if (!prev.originalFont || !prev.originalBuffer) return {}
      return { replaceTarget: { name: prev.fontName, font: prev.originalFont, buffer: prev.originalBuffer } }
    })
  }

  useCurrentAsSource() {
    this.commit(prev => {
      if (!prev.originalFont || !prev.originalBuffer) return {}
      return {
        replaceFonts: [...prev.replaceFonts, { name: prev.fontName, font: prev.originalFont, buffer: prev.originalBuffer }],
      }
    })
  }

  setSwaps(swaps: SwapRow[]) {
    this.commit(() => ({ swaps }), { persist: true })
  }

  addSwapRow(row: SwapRow = { from: '', to: '' }) {
    this.commit(prev => ({ swaps: [...prev.swaps, row] }), { persist: true })
  }

  updateSwapRow(index: number, patch: Partial<SwapRow>) {
    this.commit(prev => ({ swaps: prev.swaps.map((row, i) => i === index ? { ...row, ...patch } : row) }), { persist: true })
  }

  removeSwapRow(index: number) {
    this.commit(prev => ({ swaps: prev.swaps.filter((_, i) => i !== index) }), { persist: true })
  }

  pushHistory() {
    this.commit(() => ({}), { history: true })
  }

  /** 把快照里的可撤销字段恢复到给定状态上（history/future 由调用方单独处理）。 */
  private restoreFrom(restored: Record<string, unknown>, prev: EditorState): Partial<EditorState> {
    return {
      edits: (restored.edits as Edits) ?? prev.edits,
      overrides: (restored.overrides as Record<number, Override>) ?? prev.overrides,
      repairs: (restored.repairs as Repair[]) ?? prev.repairs,
      swaps: (restored.swaps as SwapRow[]) ?? prev.swaps,
      fontName: (restored.fontName as string) ?? prev.fontName,
      fontFamily: (restored.fontFamily as string) ?? prev.fontFamily,
      fontStyle: (restored.fontStyle as string) ?? prev.fontStyle,
      metrics: (restored.metrics as FontMetrics) ?? prev.metrics,
    }
  }

  undo(): boolean {
    const raw = this.state.history[this.state.history.length - 1]
    if (!raw) return false
    let restored: Record<string, unknown>
    try {
      restored = JSON.parse(raw)
    } catch {
      return false
    }
    const current = historyPayload(this.state) // 当前状态存入 future，供 redo 恢复
    this.commit(prev => ({
      history: prev.history.slice(0, -1),
      future: [...prev.future, current].slice(-40),
      ...this.restoreFrom(restored, prev),
    }), { persist: true })
    return true
  }

  redo(): boolean {
    const raw = this.state.future[this.state.future.length - 1]
    if (!raw) return false
    let restored: Record<string, unknown>
    try {
      restored = JSON.parse(raw)
    } catch {
      return false
    }
    const current = historyPayload(this.state) // 当前状态回压 history，可再次撤销
    this.commit(prev => ({
      future: prev.future.slice(0, -1),
      history: [...prev.history, current].slice(-40),
      ...this.restoreFrom(restored, prev),
    }), { persist: true })
    return true
  }

  /** 一键重置「字体调整」面板参数（全局/指定字符调整、排除、批量、字体度量）；不影响修符、替换与互换、VF 轴值，且可撤销。 */
  resetAdjustParams() {
    this.commit(() => ({
      edits: { global: {}, specific: {} },
      metrics: { ascender: null, descender: null, lineGap: null },
      status: '调整参数已重置',
    }), { history: true, persist: true })
  }

  loadConfig(config: Config) {
    this.commit(prev => ({
      edits: config.edits ?? prev.edits,
      overrides: config.overrides ?? prev.overrides,
      repairs: config.repairs ?? prev.repairs,
      swaps: config.swaps ?? prev.swaps,
      fontName: config.fontName ?? prev.fontName,
      fontFamily: config.fontFamily ?? prev.fontFamily,
      metrics: config.metrics ? (readMetrics(config.metrics) ?? prev.metrics) : prev.metrics,
    }), { history: true, persist: true })
  }

  exportConfig(): Config {
    const s = this.state
    return {
      version: 1,
      edits: s.edits,
      overrides: s.overrides,
      repairs: s.repairs.map(item => ({ ...item, commands: item.commands.map(cmd => ({ ...cmd })) })),
      swaps: s.swaps,
      fontName: s.fontName,
      fontFamily: s.fontFamily,
      metrics: s.metrics,
    }
  }

  /** 打包整个项目：字体二进制 + 编辑 + 偏好。无字体时返回 null。 */
  exportProject(): ProjectData | null {
    const s = this.state
    if (!s.originalBuffer) return null
    return {
      format: 'zizao-project',
      version: 1,
      savedAt: new Date().toISOString(),
      fontName: s.fontName,
      fontFamily: s.fontFamily,
      fontStyle: s.fontStyle,
      fontBuffer: s.originalBuffer,
      edits: s.edits,
      overrides: s.overrides,
      repairs: s.repairs.map(item => ({ ...item, commands: item.commands.map(cmd => ({ ...cmd })) })),
      swaps: s.swaps,
      metrics: s.metrics,
      replaceFonts: s.replaceFonts.map(f => ({ name: f.name, buffer: f.buffer })),
      prefs: {
        previewText: s.previewText,
        showBounds: s.showBounds,
        notifyOn: s.notifyOn,
        previewPlatform: s.previewPlatform,
        theme: s.theme,
        background: s.background,
      },
    }
  }

  /** 还原项目（字体由调用方先解析成 ArrayBuffer 传入）。 */
  loadProject(data: ProjectData, parsedFont: unknown) {
    this.commit(prev => ({
      originalBuffer: data.fontBuffer,
      originalFont: parsedFont,
      fontName: data.fontName || prev.fontName,
      fontFamily: data.fontFamily || prev.fontFamily,
      fontStyle: data.fontStyle || 'Regular',
      edits: data.edits ?? prev.edits,
      overrides: data.overrides ?? prev.overrides,
      repairs: data.repairs ?? prev.repairs,
      swaps: data.swaps ?? prev.swaps,
      metrics: data.metrics ? (readMetrics(data.metrics) ?? prev.metrics) : prev.metrics,
      replaceFonts: [],
      replaceTarget: null,
      previewText: data.prefs?.previewText ?? prev.previewText,
      showBounds: typeof data.prefs?.showBounds === 'boolean' ? data.prefs.showBounds : prev.showBounds,
      notifyOn: typeof data.prefs?.notifyOn === 'boolean' ? data.prefs.notifyOn : prev.notifyOn,
      previewPlatform: data.prefs?.previewPlatform ?? null,
      theme: (['light', 'dark', 'system'] as string[]).includes(data.prefs?.theme) ? data.prefs.theme : prev.theme,
      background: data.prefs?.background ?? prev.background,
      history: [],
      future: [],
      status: '已加载：' + (data.fontName || '项目字体'),
    }), { persist: true })
    // 主题/背景不走 commit（避免整树重渲染），需单独应用根节点样式
    if (data.prefs?.theme) this.setTheme(data.prefs.theme)
    if (data.prefs?.background) this.setBackground(data.prefs.background)
  }
}

export const store = new EditorStore()
export { cpOf }
