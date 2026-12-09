import { gt } from '@/i18n'
/* 业务流程服务：只调用 store 和字体引擎，不碰 DOM 控件。 */
import { store, cpOf, type FontAsset, type GlyphCommands, type Override, type Repair, type Config, type ProjectData, type VFAxis } from '../store'

type Engine = {
  baseGlyph: (cp: number) => { commands: GlyphCommands; advanceWidth: number; upm: number } | null
  svgToCommands: (d: string) => GlyphCommands
  toPath: (commands: GlyphCommands) => { getBoundingBox: () => { x1: number; y1: number; x2: number; y2: number } }
  buildExportFont: (onProgress: (done: number, total: number) => void) => Promise<ArrayBuffer>
  buildMasterAtWeight: (weight: number) => Promise<ArrayBuffer>
  download: (buffer: ArrayBuffer, name: string) => void
  render: (canvas: HTMLCanvasElement | null, text: string, edited: boolean, zoom: number, showBounds: boolean, platform?: 'ios' | 'android' | 'windows' | null) => void
}

type Globals = {
  opentype?: { parse: (buffer: ArrayBuffer) => unknown }
  engine?: Engine
  util?: { uid: () => string }
  ImageTracer?: {
    imageToSVG: (dataURL: string, cb: (svg: string) => void, options: Record<string, unknown>) => void
  }
  AppleFormats?: {
    buildTTC: (ttf: ArrayBuffer, onNote?: (msg: string) => void) => Promise<ArrayBuffer>
    buildSFUI: (ttf: ArrayBuffer, onNote?: (msg: string) => void) => Promise<ArrayBuffer>
    buildClockTTC: (ttf: ArrayBuffer, version: string, onNote?: (msg: string) => void) => Promise<ArrayBuffer>
    buildVF: (buildMaster: (weight: number) => Promise<ArrayBuffer>, range: { min: number; max: number }, onNote?: (msg: string) => void) => Promise<ArrayBuffer>
    buildWoff: (ttf: ArrayBuffer, flavor: 'woff' | 'woff2', onNote?: (msg: string) => void) => Promise<ArrayBuffer>
    buildVFInstance: (ttf: ArrayBuffer, axes: Record<string, number>, onNote?: (msg: string) => void) => Promise<ArrayBuffer>
    checkFont: (ttf: ArrayBuffer, previewText: string) => FontCheck
    missingFor: (ttf: ArrayBuffer, format: string, roster: unknown) => number[]
    loadRosters: () => Promise<unknown>
  }
}

const w = window as unknown as Globals

export type ExportFormat = 'ttf' | 'woff' | 'woff2' | 'vf' | 'sfui' | 'ttc' | 'clockttc'

export type CheckIssue = { key: string; vars?: Record<string, string | number> }
export type FontCheck = {
  ok: boolean
  errors: CheckIssue[]
  warnings: CheckIssue[]
  info: { unitsPerEm?: number; glyphCount?: number; cmapCount?: number; nameIds?: number[] }
}

export function downloadBuffer(buffer: ArrayBuffer, name: string, mime: string) {
  const blob = new Blob([buffer], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  a.remove()
}

/** 将当前对比预览合成为 PNG（与窗口所见一致：白底、原/改分割、标签），导出为图片。 */
export async function exportPreviewImage(comparePos: number) {
  const orig = document.getElementById('previewOrig') as HTMLCanvasElement | null
  const mod = document.getElementById('previewMod') as HTMLCanvasElement | null
  if (!orig || !mod || !orig.width || !mod.width) {
    store.toast(gt('预览尚未就绪，请先导入字体'))
    return
  }
  try {
    const dpr = window.devicePixelRatio || 1
    const W = orig.width
    const H = orig.height
    const out = document.createElement('canvas')
    out.width = W
    out.height = H
    const ctx = out.getContext('2d')
    if (!ctx) throw new Error(gt('无法创建画布'))

    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, W, H)
    ctx.drawImage(orig, 0, 0)
    const split = Math.round((Math.min(100, Math.max(0, comparePos)) / 100) * W)
    ctx.save()
    ctx.beginPath()
    ctx.rect(split, 0, W - split, H)
    ctx.clip()
    ctx.drawImage(mod, 0, 0)
    ctx.restore()

    const css = getComputedStyle(document.documentElement)
    const color = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback
    const primary = color('--primary', '#3b82f6')
    const muted = color('--muted', '#f4f4f5')
    const mutedFg = color('--muted-foreground', '#71717a')

    ctx.fillStyle = primary
    ctx.fillRect(Math.max(0, split - Math.round(dpr)), 0, Math.max(1, Math.round(2 * dpr)), H)

    const fontPx = 10 * dpr
    ctx.font = `600 ${fontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif`
    ctx.textBaseline = 'middle'
    const padX = 8 * dpr
    const padY = 2 * dpr
    const tagH = fontPx + padY * 2
    const tagY = 10 * dpr
    const drawTag = (text: string, x: number) => {
      const tw = ctx.measureText(text).width
      ctx.fillStyle = muted
      ctx.beginPath()
      ctx.roundRect(x, tagY, tw + padX * 2, tagH, tagH / 2)
      ctx.fill()
      ctx.fillStyle = mutedFg
      ctx.fillText(text, x + padX, tagY + tagH / 2)
    }
    drawTag(gt('原字体'), 10 * dpr)
    const rightText = gt('修改后')
    drawTag(rightText, W - 10 * dpr - (ctx.measureText(rightText).width + padX * 2))

    const blob = await new Promise<Blob | null>(resolve => out.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error(gt('图片生成失败'))
    const state = store.getState()
    const base = (state.fontName || gt('字体')).replace(/[\\/:*?"<>|]/g, '_')
    downloadBuffer(await blob.arrayBuffer(), base + gt('-预览.png'), 'image/png')
    store.toast(gt('预览图片已导出'))
  } catch (error) {
    store.toast(gt('导出预览图片失败：') + (error instanceof Error ? error.message : String(error)))
  }
}

function engine() {
  if (!w.engine) throw new Error(gt('字体引擎尚未加载'))
  return w.engine
}

function uid() {
  return w.util?.uid?.() ?? 'g' + Date.now().toString(36)
}

function copyCommands(commands: GlyphCommands): GlyphCommands {
  return commands.map(cmd => ({ ...cmd }))
}

// opentype.js 的 font.glyphs 是 GlyphSet（带 get(index)），不是普通数组。
function glyphAt(glyphs: unknown, index: number): unknown {
  if (!glyphs) return null
  const set = glyphs as { get?: (index: number) => unknown }
  if (typeof set.get === 'function') return set.get(index)
  return (glyphs as Record<number, unknown>)[index]
}

export async function parseFontFile(file: File): Promise<FontAsset> {
  if (!w.opentype) throw new Error(gt('opentype.js 尚未加载'))
  const buffer = await file.arrayBuffer()
  const font = w.opentype.parse(buffer.slice(0))
  return { name: file.name.replace(/\.[^.]+$/, ''), font, buffer }
}

/** 从解析后的字体读取 fvar 轴定义；非可变字体返回空数组，作为 VF 功能的显示开关。 */
export function detectVFAxes(font: unknown): VFAxis[] {
  const fvar = (font as { tables?: { fvar?: { axes?: { tag: string; minValue: number; defaultValue: number; maxValue: number; name?: Record<string, string> }[] } } }).tables?.fvar
  return (fvar?.axes ?? []).map(a => ({
    tag: a.tag,
    min: a.minValue,
    max: a.maxValue,
    def: a.defaultValue,
    name: a.name?.zh || a.name?.en || a.tag,
  }))
}

export async function importFont(file: File) {
  try {
    const asset = await parseFontFile(file)
    const font = asset.font as { glyphs?: unknown[]; names?: Record<string, { zh?: string; en?: string }> }
    const family = font.names?.fontFamily?.zh || font.names?.fontFamily?.en || asset.name
    store.setFontLoaded({ buffer: asset.buffer, font: asset.font, name: asset.name, family })
    // 可变字体：读取 fvar 轴定义，供轴向编辑面板使用。
    const axes = detectVFAxes(asset.font)
    store.setVFAxes(axes)
    store.toast(axes.length ? gt('字体导入成功（检测到可变字体）') : gt('字体导入成功'))
  } catch {
    store.setStatus('字体解析失败')
    store.toast(gt('无法解析该字体文件（仅支持 TTF/OTF）'))
  }
}

/** 把导入的可变字体按当前轴值实例化为静态 TTF（不改变工作区字体）。 */
export async function instantiateVF(axes: Record<string, number>, onNote?: (msg: string) => void): Promise<ArrayBuffer> {
  const state = store.getState()
  if (!state.originalBuffer) throw new Error(gt('请先导入字体'))
  const af = w.AppleFormats
  if (!af) throw new Error(gt('格式引擎尚未加载'))
  return af.buildVFInstance(state.originalBuffer, axes, onNote)
}

/** 将当前轴值实例化后的字体作为新的工作字体载入。 */
export async function applyVFInstanceAsFont(axes: Record<string, number>, onNote?: (msg: string) => void) {
  const buffer = await instantiateVF(axes, onNote)
  if (!w.opentype) throw new Error(gt('opentype.js 尚未加载'))
  const font = w.opentype.parse(buffer.slice(0))
  const names = (font as { names?: Record<string, { zh?: string; en?: string }> }).names
  const family = names?.fontFamily?.zh || names?.fontFamily?.en || 'VF Instance'
  store.setFontLoaded({ buffer, font, name: family, family })
  store.setVFAxes([]) // 实例化后不再是可变字体
}

/** 导出当前轴值实例化后的静态 TTF。 */
export async function exportVFInstance(axes: Record<string, number>, fileName: string, onNote?: (msg: string) => void) {
  const buffer = await instantiateVF(axes, onNote)
  downloadBuffer(buffer, (fileName || 'variable-instance') + '.ttf', 'font/ttf')
  store.toast(gt('字体已导出'))
}

export function traceImage(dataURL: string): Promise<string> {
  return new Promise(resolve => {
    try {
      w.ImageTracer?.imageToSVG(dataURL, resolve, {
        ltres: 1, qtres: 1, pathomit: 12, colorsampling: 0, numberofcolors: 2,
        mincolorratio: 0, colorquantcycles: 3, strokewidth: 1,
        viewbox: true, desc: false, roundingprec: 2, layering: 0,
      })
      if (!w.ImageTracer) resolve('')
    } catch {
      resolve('')
    }
  })
}

export function commandsFromSvg(svg: string): GlyphCommands {
  const d = (svg.match(/\bd\s*=\s*["']([^"']+)["']/) || [])[1] || ''
  return d ? engine().svgToCommands(d) : []
}

export function traceFallback(dataURL: string): Promise<GlyphCommands> {
  return new Promise(resolve => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = img.width || 200
      canvas.height = img.height || 200
      const ctx = canvas.getContext('2d')
      if (!ctx) { resolve([]); return }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      const commands: GlyphCommands = []
      const step = 4
      for (let y = 0; y < canvas.height; y += step) {
        for (let x = 0; x < canvas.width; x += step) {
          const i = (y * canvas.width + x) * 4
          if (pixels[i + 3] > 128 && (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3 < 128) {
            commands.push({ type: 'M', x, y }, { type: 'L', x: x + step, y },
              { type: 'L', x: x + step, y: y + step }, { type: 'L', x, y: y + step }, { type: 'Z' })
          }
        }
      }
      resolve(commands)
    }
    img.onerror = () => resolve([])
    img.src = dataURL
  })
}

export function normalizeCommands(commands: GlyphCommands, upm: number): GlyphCommands {
  if (!commands.length) return []
  const box = engine().toPath(copyCommands(commands)).getBoundingBox()
  const width = Math.max(1, box.x2 - box.x1)
  const height = Math.max(1, box.y2 - box.y1)
  const scale = (upm * 0.7) / Math.max(width, height)
  const ox = (box.x1 + box.x2) / 2
  const oy = (box.y1 + box.y2) / 2
  const fields = ['x', 'y', 'x1', 'y1', 'x2', 'y2'] as const
  return commands.map(cmd => {
    const next: Record<string, unknown> = { ...cmd }
    fields.forEach(key => {
      const value = next[key]
      if (typeof value !== 'number') return
      next[key] = key.startsWith('y') ? -(value - oy) * scale : (value - ox) * scale
    })
    return next
  })
}

export function makeRepair(name: string, commands: GlyphCommands, dataURL: string | null, upm: number): Repair | null {
  const normalized = normalizeCommands(commands, upm)
  if (!normalized.length) return null
  return {
    id: uid(), name, char: '', cp: null, dataURL,
    commands: normalized, advanceWidth: upm, upm,
  }
}

export async function commandsFromImage(file: File): Promise<{ commands: GlyphCommands; dataURL: string | null }> {
  if (file.name.toLowerCase().endsWith('.svg')) {
    const text = await file.text()
    let commands = commandsFromSvg(text)
    if (commands.length) return { commands, dataURL: null }
    // SVG 里可能只有 rect/circle 等基本形状；先栅格化再矢量化，避免这类文件被判为无效。
    const dataURL = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text)
    const traced = await traceImage(dataURL)
    commands = commandsFromSvg(traced)
    if (!commands.length) commands = await traceFallback(dataURL)
    return { commands, dataURL }
  }
  const dataURL = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error(gt('读取图片失败')))
    reader.readAsDataURL(file)
  })
  const svg = await traceImage(dataURL)
  let commands = commandsFromSvg(svg)
  if (!commands.length) commands = await traceFallback(dataURL)
  return { commands, dataURL }
}

export function createSymbol(ch: string): boolean {
  const state = store.getState()
  if (!state.originalFont) { store.toast(gt('请先导入字体')); return false }
  const cp = cpOf(ch)
  if (cp === null) return false
  const upm = (state.originalFont as { unitsPerEm: number }).unitsPerEm
  const base = engine().baseGlyph(cp)
  const commands = base && base.commands.length ? copyCommands(base.commands) : [
    { type: 'M', x: upm * 0.25, y: upm * 0.25 },
    { type: 'L', x: upm * 0.75, y: upm * 0.25 },
    { type: 'L', x: upm * 0.75, y: upm * 0.75 },
    { type: 'L', x: upm * 0.25, y: upm * 0.75 },
    { type: 'Z' },
  ] as GlyphCommands
  const repair: Repair = {
    id: uid(), name: gt('符号 ') + ch, char: ch, cp, dataURL: null,
    commands, advanceWidth: upm, upm,
  }
  store.addRepairs([repair])
  store.assignChar(repair.id, ch)
  store.toast(gt('已新增符号 ') + ch)
  return true
}

export function execReplace(): number {
  const state = store.getState()
  if (!state.originalFont) { store.toast(gt('请先导入字体')); return 0 }
  if (!state.replaceFonts.length) { store.toast(gt('请先添加替换字体')); return 0 }
  const targetFont = (state.replaceTarget?.font ?? state.originalFont) as {
    unitsPerEm: number
    tables: { cmap: { glyphIndexMap: Record<string, number> } }
    glyphs: unknown
  }
  const dstUpm = targetFont.unitsPerEm
  const result: Record<number, Override> = {}
  state.replaceFonts.forEach(asset => {
    const src = asset.font as {
      unitsPerEm: number
      tables: { cmap: { glyphIndexMap: Record<string, number> } }
      glyphs: unknown
    }
    const map = src.tables.cmap.glyphIndexMap || {}
    const ratio = dstUpm / src.unitsPerEm
    Object.keys(map).forEach(key => {
      const cp = Number(key)
      if (cp < 32) return
      const glyph = glyphAt(src.glyphs, map[key]) as
        | { path?: { commands: GlyphCommands }; advanceWidth: number }
        | null
      if (!glyph?.path?.commands.length) return
      const commands = glyph.path.commands.map(cmd => {
        const next: Record<string, unknown> = { ...cmd }
        ;(['x', 'y', 'x1', 'y1', 'x2', 'y2'] as const).forEach(field => {
          const value = next[field]
          if (typeof value === 'number') next[field] = value * ratio
        })
        return next
      })
      result[cp] = { commands, advanceWidth: glyph.advanceWidth * ratio, upm: dstUpm }
    })
  })
  store.applyReplace(result)
  store.toast(gt('已替换 ') + Object.keys(result).length + gt(' 个字符'))
  return Object.keys(result).length
}

export function downloadTarget() {
  const state = store.getState()
  const target = state.replaceTarget ?? {
    name: state.fontName,
    buffer: state.originalBuffer as ArrayBuffer,
    font: state.originalFont,
  }
  if (!target.buffer) { store.toast(gt('无可下载的字体')); return }
  engine().download(target.buffer, target.name + '.ttf')
}

export function execSwap(source: string = 'main') {
  const state = store.getState()
  if (!state.originalFont) { store.toast(gt('请先导入字体')); return }
  const rows = state.swaps.filter(row => row.from && row.to)
  const result: Record<number, Override> = {}
  const dstUpm = (state.originalFont as { unitsPerEm: number }).unitsPerEm
  const sourceIndex = source.startsWith('font-') ? Number(source.slice(5)) : -1
  const asset = sourceIndex >= 0 ? state.replaceFonts[sourceIndex] : null
  let applied = 0

  rows.forEach(row => {
    const fromCp = cpOf(row.from)
    const toCp = cpOf(row.to)
    if (fromCp === null || toCp === null) return
    let override: Override | null = null
    if (asset) {
      const font = asset.font as {
        unitsPerEm: number
        tables?: { cmap?: { glyphIndexMap?: Record<string, number> } }
        glyphs?: unknown
      }
      const index = font.tables?.cmap?.glyphIndexMap?.[String(toCp)]
      const glyph = index === undefined ? null : glyphAt(font.glyphs, index) as
        | { path?: { commands: GlyphCommands }; advanceWidth: number }
        | null
      if (glyph?.path?.commands.length) {
        const ratio = dstUpm / font.unitsPerEm
        const commands = glyph.path.commands.map(cmd => {
          const next: Record<string, unknown> = { ...cmd }
          ;(['x', 'y', 'x1', 'y1', 'x2', 'y2'] as const).forEach(field => {
            const value = next[field]
            if (typeof value === 'number') next[field] = value * ratio
          })
          return next
        })
        override = { commands, advanceWidth: glyph.advanceWidth * ratio, upm: dstUpm, source: asset.name }
      }
    } else {
      const glyph = engine().baseGlyph(toCp)
      if (glyph) {
        override = { commands: copyCommands(glyph.commands), advanceWidth: glyph.advanceWidth, upm: glyph.upm }
      }
    }
    if (override) {
      result[fromCp] = override
      applied++
    }
  })

  store.applySwap(result, rows)
  const missing = rows.length - applied
  store.toast(gt('已执行 ') + applied + gt(' 行互换') + (missing ? '，' + missing + gt(' 行未找到字形') : ''))
}

export type ExportOptions = {
  format: ExportFormat
  clockVersion?: 'ios15' | 'ios16'
  vfRange?: { min: number; max: number }
  /** 自定义文件名（不含扩展名）；留空则按当前字体名与格式自动生成 */
  fileName?: string
}

/** 各格式推荐的文件主名（不含扩展名）。UI 与导出共用，保持一致。 */
export function defaultExportBase(format: ExportFormat, clockVersion: 'ios15' | 'ios16' = 'ios16') {
  const state = store.getState()
  const suffix = state.fontFamily && state.fontFamily !== state.fontName ? '-' + state.fontFamily : ''
  const base = (state.fontName || 'font') + suffix
  if (format === 'sfui') return 'SFUI_' + base
  if (format === 'clockttc') return clockVersion === 'ios15' ? 'SFUISoft' : 'ADTTime'
  if (format === 'vf') return base + '-VF'
  return base
}

/** 各格式对应的文件扩展名。 */
export function exportExtension(format: ExportFormat) {
  if (format === 'ttc' || format === 'clockttc') return '.ttc'
  if (format === 'woff') return '.woff'
  if (format === 'woff2') return '.woff2'
  return '.ttf'
}

/** 各格式共用的导出入口。进度按 0..1 汇报，供通知进度条显示。 */
export async function exportFont(options: ExportOptions, onProgress?: (value: number) => void, onNote?: (msg: string) => void) {
  const state = store.getState()
  if (!state.originalFont) { store.toast(gt('请先导入字体')); return }
  await new Promise<void>(resolve => window.setTimeout(resolve, 30))
  const { format } = options
  const ext = exportExtension(format)
  const base = (options.fileName && options.fileName.trim()) || defaultExportBase(format, options.clockVersion)
  const progress = (v: number) => onProgress?.(Math.max(0, Math.min(1, v)))
  try {
    if (format === 'ttf') {
      const buffer = await engine().buildExportFont((done, total) => progress(total ? done / total : 0))
      engine().download(buffer, base + ext)
    } else if (format === 'woff' || format === 'woff2') {
      const af = w.AppleFormats
      if (!af) throw new Error(gt('格式引擎尚未加载'))
      const ttf = await engine().buildExportFont((done, total) => progress((total ? done / total : 0) * 0.5))
      const note = (msg: string) => onNote?.(msg)
      const buffer = await af.buildWoff(ttf, format, (msg: string) => { note(msg); progress(0.75) })
      progress(1)
      downloadBuffer(buffer, base + ext, format === 'woff2' ? 'font/woff2' : 'font/woff')
    } else {
      const af = w.AppleFormats
      if (!af) throw new Error(gt('格式引擎尚未加载'))
      // 先生成用户编辑后的静态 TTF，再按目标格式重新封装。前 30% 留给静态字体。
      const ttf = await engine().buildExportFont((done, total) => progress((total ? done / total : 0) * 0.3))
      const note = (msg: string) => onNote?.(msg)
      let buffer: ArrayBuffer
      let filename: string
      let mime: string
      if (format === 'ttc') {
        buffer = await af.buildTTC(ttf, note)
        filename = base + ext; mime = 'font/collection'
      } else if (format === 'sfui') {
        const { sfui } = (await af.loadRosters()) as { sfui: unknown }
        const missing = af.missingFor(ttf, 'sfui', sfui)
        if (missing.length) {
          const ok = window.confirm(gt('SFUI 需要固定字符集中的字符，这份字体缺少 ') + missing.length + gt(' 个。缺少的字会显示为空白。仍要导出吗？'))
          if (!ok) throw new Error(gt('已取消 SFUI 导出'))
        }
        buffer = await af.buildSFUI(ttf, note)
        filename = base + ext; mime = 'font/ttf'
      } else if (format === 'clockttc') {
        const version = options.clockVersion || 'ios16'
        const clockTtf = ttf
        buffer = await af.buildClockTTC(clockTtf, version, note)
        filename = base + ext; mime = 'font/collection'
      } else {
        const range = options.vfRange || { min: 100, max: 900 }
        buffer = await af.buildVF((weight: number) => engine().buildMasterAtWeight(weight), range, note)
        filename = base + ext; mime = 'font/ttf'
      }
      progress(1)
      downloadBuffer(buffer, filename, mime)
    }
    store.toast(gt('字体已导出'))
  } catch (error) {
    store.toast(gt('导出失败：') + (error instanceof Error ? error.message : String(error)))
    throw error
  }
}

/** 检查当前编辑结果（先生成静态 TTF 再扫描结构）。 */
export async function checkCurrentFont(onProgress?: (value: number) => void): Promise<FontCheck | null> {
  const state = store.getState()
  if (!state.originalFont) { store.toast(gt('请先导入字体')); return null }
  const af = w.AppleFormats
  if (!af) { store.toast(gt('格式引擎尚未加载')); return null }
  const ttf = await engine().buildExportFont((done, total) => onProgress?.(total ? done / total : 0))
  return af.checkFont(ttf, state.previewText || '')
}

export async function exportTTF(onProgress?: (value: number) => void) {
  return exportFont({ format: 'ttf' }, onProgress)
}

export function downloadConfig() {
  const config = store.exportConfig()
  const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = gt('字体编辑配置.json')
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 3000)
  store.toast(gt('配置已保存'))
}

export async function loadConfigFile(file: File) {
  try {
    const config = JSON.parse(await file.text()) as Config
    store.loadConfig(config)
    store.toast(gt('配置已载入'))
  } catch {
    store.toast(gt('配置文件格式错误'))
  }
}

/** ArrayBuffer → base64，分块避免大字体触发栈溢出 / 参数过长。 */
function bufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  const CHUNK = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)))
  }
  return btoa(binary)
}

/** base64 → ArrayBuffer。 */
function base64ToBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer
}

/** 保存完整项目（字体 + 编辑 + 偏好）为 .zizao.json 文件。 */
export function downloadProject() {
  const data = store.exportProject()
  if (!data) { store.toast(gt('请先导入字体')); return }
  const payload = {
    format: data.format,
    version: data.version,
    savedAt: data.savedAt,
    fontName: data.fontName,
    fontFamily: data.fontFamily,
    fontStyle: data.fontStyle,
    fontBase64: bufferToBase64(data.fontBuffer),
    edits: data.edits,
    overrides: data.overrides,
    repairs: data.repairs,
    swaps: data.swaps,
    metrics: data.metrics,
    replaceFonts: data.replaceFonts.map(f => ({ name: f.name, base64: bufferToBase64(f.buffer) })),
    prefs: data.prefs,
  }
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = (data.fontName || '字造项目').replace(/[\\/:*?"<>|]/g, '_') + '.zizao.json'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 5000)
  store.toast(gt('项目已保存'))
}

/** 载入项目文件：解析字体二进制与全部编辑状态。 */
export async function loadProjectFile(file: File) {
  try {
    const raw = JSON.parse(await file.text()) as Record<string, unknown>
    if (raw.format !== 'zizao-project' || typeof raw.fontBase64 !== 'string') {
      store.toast(gt('项目文件格式错误'))
      return
    }
    if (!w.opentype) throw new Error(gt('opentype.js 尚未加载'))
    const fontBuffer = base64ToBuffer(raw.fontBase64)
    const parsedFont = w.opentype.parse(fontBuffer.slice(0))
    const data: ProjectData = {
      format: 'zizao-project',
      version: Number(raw.version) || 1,
      savedAt: String(raw.savedAt || ''),
      fontName: String(raw.fontName || ''),
      fontFamily: String(raw.fontFamily || ''),
      fontStyle: String(raw.fontStyle || 'Regular'),
      fontBuffer,
      edits: (raw.edits ?? {}) as ProjectData['edits'],
      overrides: (raw.overrides ?? {}) as ProjectData['overrides'],
      repairs: (raw.repairs ?? []) as ProjectData['repairs'],
      swaps: (raw.swaps ?? []) as ProjectData['swaps'],
      metrics: (raw.metrics ?? { ascender: null, descender: null, lineGap: null }) as ProjectData['metrics'],
      replaceFonts: [],
      prefs: (raw.prefs ?? {}) as ProjectData['prefs'],
    }
    store.loadProject(data, parsedFont)
    // 还原 VF 检测：项目里的字体同样按 fvar 轴决定 VF 功能是否可见。
    store.setVFAxes(detectVFAxes(parsedFont))
    // 替换字体逐个解析还原（解析失败则跳过，不影响主字体）
    const replaceRaw = Array.isArray(raw.replaceFonts) ? raw.replaceFonts as { name: string; base64: string }[] : []
    for (const item of replaceRaw) {
      try {
        const buf = base64ToBuffer(item.base64)
        store.addReplaceFont({ name: item.name, font: w.opentype.parse(buf.slice(0)), buffer: buf })
      } catch { /* 跳过无法解析的替换字体 */ }
    }
    store.toast(gt('项目已载入'))
  } catch {
    store.toast(gt('项目文件格式错误'))
  }
}

export function renderPreview() {
  const state = store.getState()
  const orig = document.getElementById('previewOrig') as HTMLCanvasElement | null
  const mod = document.getElementById('previewMod') as HTMLCanvasElement | null
  engine().render(orig, state.previewText || ' ', false, state.previews.orig, false, state.previewPlatform)
  engine().render(mod, state.previewText || ' ', true, state.previews.mod, state.showBounds, state.previewPlatform)
}
