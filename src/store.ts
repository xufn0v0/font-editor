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

export type Theme = 'light' | 'dark' | 'system'
export type ThemeInfo = { theme: Theme; systemDark: boolean; background: PageBackground }
export type BackgroundMode = 'theme' | 'color' | 'gradient' | 'image'
export type PageBackground = { mode: BackgroundMode; value: string }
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
  previews: { orig: number; mod: number }
  previewText: string
  showBounds: boolean
  notifyOn: boolean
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
}

type CommitOptions = { history?: boolean; persist?: boolean }

/** 写入 localStorage 的用户偏好；所有写入点共用，避免切换主题/背景时漏字段。 */
type PersistedState = Pick<EditorState,
  'edits' | 'overrides' | 'repairs' | 'swaps' | 'theme' | 'background' |
  'showBounds' | 'notifyOn' | 'previewText'>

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
  }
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
    previews: { orig: 1, mod: 1 },
    previewText: gt('我的爱 字体编辑 123 ❅ 测试'),
    showBounds: false,
    notifyOn: true,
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
    if (options.history) next.history = [...prev.history, historyPayload(prev)].slice(-40)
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

  undo(): boolean {
    const raw = this.state.history[this.state.history.length - 1]
    if (!raw) return false
    let restored: Record<string, unknown>
    try {
      restored = JSON.parse(raw)
    } catch {
      return false
    }
    this.commit(prev => ({
      history: prev.history.slice(0, -1),
      edits: (restored.edits as Edits) ?? prev.edits,
      overrides: (restored.overrides as Record<number, Override>) ?? prev.overrides,
      repairs: (restored.repairs as Repair[]) ?? prev.repairs,
      swaps: (restored.swaps as SwapRow[]) ?? prev.swaps,
      fontName: (restored.fontName as string) ?? prev.fontName,
      fontFamily: (restored.fontFamily as string) ?? prev.fontFamily,
      fontStyle: (restored.fontStyle as string) ?? prev.fontStyle,
    }), { persist: true })
    return true
  }

  loadConfig(config: Config) {
    this.commit(prev => ({
      edits: config.edits ?? prev.edits,
      overrides: config.overrides ?? prev.overrides,
      repairs: config.repairs ?? prev.repairs,
      swaps: config.swaps ?? prev.swaps,
      fontName: config.fontName ?? prev.fontName,
      fontFamily: config.fontFamily ?? prev.fontFamily,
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
    }
  }
}

export const store = new EditorStore()
export { cpOf }
