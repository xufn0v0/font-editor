import { useEffect, useRef, useState, type ComponentProps, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Popover, PopoverContent, PopoverTrigger,
} from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import { Slider } from '@/components/ui/slider'
import { Toaster, toast } from '@/components/ui/sonner'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import {
  AlignCenter, ArrowLeftRight, ArrowRight, Blend, Boxes, Check, CircleHelp, Download, Droplets,
  Ellipsis, Eraser, ExternalLink, FileDown, FolderOpen, GripVertical, Heart, ImageDown, ImagePlus, Info, Library, List, LoaderCircle,
  Maximize2, Minimize2, Minus, Monitor, Moon, Package, PackageOpen, Palette, PenLine, Pencil, Plus, RefreshCw, Replace, RotateCcw, Save,
  Languages, Redo2, Scale, ScanSearch, Search, SlidersHorizontal, Smartphone, Sparkles, Sun, Trash2, TriangleAlert, Type, Undo2, Upload, WandSparkles, Workflow, Wrench, X, ZoomIn,
} from 'lucide-react'
import GlassFields from '@/GlassFields'
import GlyphEditorDialog from '@/components/GlyphEditorDialog'
import GlyphCompareDialog from '@/components/GlyphCompareDialog'
import VFEditorDialog from '@/components/VFEditorDialog'
import DrawDialog from '@/components/DrawDialog'
import { store, cpOf, type GlyphCommands } from '@/store'
import { useEditorState, useTheme } from '@/useStore'
import { gt, useI18n } from '@/i18n'
import { LOCALE_LABELS, type Locale } from '@/locales'
import {
  checkCurrentFont, commandsFromSvg, commandsFromImage, createSymbol, defaultExportBase, downloadConfig, downloadProject, downloadTarget,
  execReplace, execSwap, exportExtension, exportFont, exportPreviewImage, importFont, loadConfigFile, loadProjectFile, makeRepair,
  parseFontFile, renderPreview, traceFallback, traceImage,
  type ExportFormat, type FontCheck,
} from '@/services/editorService'

/** 每次渲染时重算：模块级 gt() 只在加载时执行一次，切语言后不会更新。 */
function getExportFormats(isVF: boolean): { value: ExportFormat; label: string; hint: string }[] {
  const formats: { value: ExportFormat; label: string; hint: string }[] = [
    { value: 'ttf', label: gt('TTF 标准字体'), hint: gt('普通静态 TrueType 字体，通用性最好') },
    { value: 'woff', label: gt('WOFF 网页字体'), hint: gt('兼容旧浏览器的压缩网页字体') },
    { value: 'woff2', label: gt('WOFF2 网页字体'), hint: gt('体积更小的现代网页字体，推荐用于网站') },
    { value: 'sfui', label: gt('SFUI 系统字体'), hint: gt('按 iOS 系统字体结构重建，用于替换系统 UI 字体') },
    { value: 'ttc', label: gt('TTC 字体合集'), hint: gt('多字面合集，用于替换系统中文主字体') },
    { value: 'clockttc', label: gt('锁屏 TTC'), hint: gt('锁屏时钟合集，仅取数字的 0–9 与冒号') },
  ]
  // VF 相关入口只在导入可变字体（fvar 轴）时暴露。
  if (isVF) formats.splice(3, 0, { value: 'vf', label: gt('VF 可变字体'), hint: gt('带连续粗细轴，可在此设置最细/最粗端点') })
  return formats
}

type SymbolMode = { kind: 'create' } | { kind: 'assign'; ids: string[] } | null

/** 开源依赖清单：名称与许可证为固定标识，分组/用途说明在渲染时翻译。notice 为必须保留的署名声明。 */
type LicenseItem = { name: string; license?: string; url: string; note: string; notice?: string; tone?: 'accent' | 'warm' }
type LicenseGroup = { title: string; icon: ReactNode; tone?: 'accent' | 'warm'; items: LicenseItem[] }
function getLicenseGroups(): LicenseGroup[] {
  return [
    {
      title: gt('本项目'), icon: <Sparkles />, tone: 'accent',
      items: [
        {
          name: '字造 font-editor', url: 'https://github.com/xufn0v0/font-editor',
          note: gt('本项目的开源仓库，包含完整源码与构建说明'), tone: 'accent',
        },
      ],
    },
    {
      title: gt('算法致谢与来源'), icon: <Heart />, tone: 'warm',
      items: [
        {
          name: '字体工坊 V6', license: 'PolyForm NC 1.0.0', url: 'https://github.com/satakeaya63-source/font-editor',
          note: gt('加粗 / 剪细算法来源，作者无异；源码公开、个人免费、禁止倒卖'), tone: 'warm',
          // Required Notice 按 V6 许可要求原样保留，不随界面语言翻译。
          notice: 'Required Notice: Copyright 无异（小红书号 49686051226）',
        },
      ],
    },
    {
      title: gt('字体引擎与图形'), icon: <Boxes />,
      items: [
        { name: 'opentype.js', license: 'MIT', url: 'https://github.com/opentypejs/opentype.js', note: gt('解析与写入 OpenType / TrueType 字体') },
        { name: 'fonteditor-core', license: 'MIT', url: 'https://github.com/editor-buddy/fonteditor-core', note: gt('字形轮廓、cmap 与字体表编辑') },
        { name: 'imagetracer.js', license: 'MIT', url: 'https://github.com/imagetracerjs/imagetracerjs', note: gt('位图描摹转矢量路径') },
        { name: 'Paper.js', license: 'MIT', url: 'https://github.com/paperjs/paper.js', note: gt('矢量图形运算与曲线处理') },
        { name: 'Clipper', license: 'Boost-1.0', url: 'https://github.com/AngusJohnson/Clipper2', note: gt('多边形布尔与偏移运算') },
      ],
    },
    {
      title: gt('字体转换工具链'), icon: <Workflow />,
      items: [
        { name: 'Pyodide', license: 'MPL-2.0', url: 'https://github.com/pyodide/pyodide', note: gt('浏览器内的离线 Python 运行时') },
        { name: 'fontTools', license: 'MIT', url: 'https://github.com/fonttools/fonttools', note: gt('WOFF/WOFF2、VF 与 TTC 字体转换') },
        { name: 'Brotli', license: 'MIT', url: 'https://github.com/google/brotli', note: gt('WOFF2 压缩所需的压缩算法') },
      ],
    },
    {
      title: gt('界面与构建'), icon: <Wrench />,
      items: [
        { name: 'React', license: 'MIT', url: 'https://github.com/facebook/react', note: gt('界面渲染') },
        { name: 'Radix UI', license: 'MIT', url: 'https://github.com/radix-ui/primitives', note: gt('无样式可访问组件') },
        { name: 'Tailwind CSS', license: 'MIT', url: 'https://github.com/tailwindlabs/tailwindcss', note: gt('样式系统') },
        { name: 'Lucide', license: 'ISC', url: 'https://github.com/lucide-icons/lucide', note: gt('图标库') },
        { name: 'Sonner', license: 'MIT', url: 'https://github.com/emilkowalski/sonner', note: gt('通知提示') },
        { name: 'Vite', license: 'MIT', url: 'https://github.com/vitejs/vite', note: gt('开发与构建工具') },
        { name: 'TypeScript', license: 'Apache-2.0', url: 'https://github.com/microsoft/TypeScript', note: gt('类型化 JavaScript') },
      ],
    },
  ]
}

/** 状态栏文案在 store 里保留中文 key，显示时按当前语言翻译；带文件名的情况只翻译前缀。 */
function displayStatus(status: string) {
  const loadedPrefix = '已加载：'
  if (status.startsWith(loadedPrefix)) return gt(loadedPrefix) + status.slice(loadedPrefix.length)
  return gt(status)
}

/** 纯图标按钮统一带文字 tooltip，避免「只有图标不知道干什么」。 */
function IconButton({ label, children, ...props }: ComponentProps<typeof Button> & {
  label: string
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="outline" size="icon-sm" aria-label={label} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/** 可见分段导航：主模块常驻显示，一眼可见全部选项。 */
function Segmented({ value, onValueChange, options, ariaLabel }: {
  value: string
  onValueChange: (value: string) => void
  options: { value: string; label: string; icon: ReactNode; badge?: ReactNode }[]
  ariaLabel: string
}) {
  return (
    <div className="segmented" role="tablist" aria-label={ariaLabel}>
      {options.map(o => (
        <button key={o.value} type="button" role="tab" aria-selected={o.value === value}
          className={'segmented-item' + (o.value === value ? ' active' : '')}
          onClick={() => onValueChange(o.value)}>
          {o.icon}<span>{o.label}</span>{o.badge}
        </button>
      ))}
    </div>
  )
}

/** 空状态：未导入字体时引导拖放或点击选择，替代铺满的禁用字段。 */
function FontEmptyState({ onPick }: { onPick: () => void }) {
  const [dragOver, setDragOver] = useState(false)
  return (
    <div className={'font-empty' + (dragOver ? ' is-over' : '')}
      onDragOver={e => { e.preventDefault(); setDragOver(true) }}
      onDragLeave={() => setDragOver(false)}
      onDrop={e => {
        e.preventDefault()
        setDragOver(false)
        const file = e.dataTransfer.files?.[0]
        if (file) void importFont(file)
      }}>
      <div className="font-empty-icon"><FolderOpen /></div>
      <h2>{gt('先导入一款字体')}</h2>
      <p className="font-empty-sub">{gt('把 TTF / OTF 字体拖到这里，或点击下方按钮选择')}</p>
      <Button type="button" onClick={onPick}><Upload />{gt('选择字体文件')}</Button>
      <p className="font-empty-note">{gt('所有处理都在本机浏览器完成，字体不会上传。')}</p>
    </div>
  )
}

/** 导出进度通知：标题 + 百分比 + 进度条，随引擎分阶段回调刷新。 */
function ExportProgressToast({ value }: { value: number }) {
  const percent = Math.round(value * 100)
  return (
    <div className="export-progress-toast">
      <div className="export-progress-head">
        <LoaderCircle className="animate-spin" />
        <span>{gt('正在生成字体')}</span>
        <span className="export-progress-pct">{percent}%</span>
      </div>
      <div className="export-progress-track">
        <div className="export-progress-bar" style={{ width: percent + '%' }} />
      </div>
    </div>
  )
}

/** 视图下拉：当前项的图标 + 名称常驻显示，选项里可带图标与角标。 */
function ViewSelect({ value, onValueChange, options, className, ariaLabel }: {
  value: string
  onValueChange: (value: string) => void
  options: { value: string; label: string; icon: ReactNode; badge?: ReactNode }[]
  className?: string
  ariaLabel: string
}) {
  const current = options.find(o => o.value === value)
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger className={`bg-card dark:bg-card dark:hover:bg-card ${className ?? ''}`} aria-label={ariaLabel}>
        <span className="flex min-w-0 items-center gap-1.5">
          {current?.icon}
          <span className="truncate">{current?.label}</span>
          {current?.badge}
        </span>
      </SelectTrigger>
      <SelectContent position="popper" sideOffset={4}>
        {options.map(o => (
          <SelectItem key={o.value} value={o.value}>
            <span className="flex items-center gap-1.5">{o.icon}{o.label}{o.badge}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

const PREVIEW_OPACITY_KEY = 'zizao_preview_opacity_v1'
const PREVIEW_VISIBLE_KEY = 'zizao_preview_visible_v1'
const PREVIEW_BOX_KEY = 'zizao_preview_box_v1'

function readPreviewOpacity() {
  try {
    const raw = localStorage.getItem(PREVIEW_OPACITY_KEY)
    if (raw == null) return 100
    const value = Number(raw)
    return Number.isFinite(value) ? Math.min(100, Math.max(25, Math.round(value))) : 100
  } catch {
    return 100
  }
}

function readPreviewVisible() {
  try {
    const raw = localStorage.getItem(PREVIEW_VISIBLE_KEY)
    return raw == null ? true : raw === '1'
  } catch {
    return true
  }
}

type PreviewBox = { x: number; y: number; w: number; h: number }

function readPreviewBox(): PreviewBox | null {
  try {
    const raw = localStorage.getItem(PREVIEW_BOX_KEY)
    if (!raw) return null
    const b = JSON.parse(raw) as Partial<PreviewBox>
    if (['x', 'y', 'w', 'h'].every(k => Number.isFinite(b[k as keyof PreviewBox]))) {
      return { x: b.x!, y: b.y!, w: b.w!, h: b.h! }
    }
  } catch {
    /* 忽略损坏数据 */
  }
  return null
}

/** 系统窗口式浮动预览窗：浅色标题栏 + 透明度/最小化/最大化/关闭，可拖动、可调整大小。 */
function FloatingPreview({ title, open, onOpenChange, onClose, onExportImage, zoomValue, onZoomChange, children }: {
  title: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onClose: () => void
  onExportImage?: () => void
  zoomValue: number
  onZoomChange: (value: number) => void
  children: ReactNode
}) {
  const [zoomOpen, setZoomOpen] = useState(false)
  const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max))
  // 让窗口尺寸/位置始终落在视口内：窄屏下默认宽度按视口收窄，避免超出被裁切。
  const fitToViewport = (b: PreviewBox): PreviewBox => {
    const vw = window.innerWidth, vh = window.innerHeight, m = 12
    const w = clamp(b.w, 200, vw - m * 2)
    const h = clamp(b.h, 160, vh - m * 2)
    return { x: clamp(b.x, 0, vw - w), y: clamp(b.y, 0, vh - 40), w, h }
  }
  // 默认停靠右侧且不居中压住字段区；尺寸收窄以减少遮挡。用户拖动过则优先用记忆位置。
  const [box, setBox] = useState<PreviewBox>(() => fitToViewport(readPreviewBox() ?? (() => {
    const vw = window.innerWidth
    const w = Math.min(480, Math.max(320, vw - 48))
    return { x: Math.max(12, vw - w - 20), y: 96, w, h: 360 }
  })()))
  const [maximized, setMaximized] = useState(false)
  const [opacity, setOpacity] = useState(readPreviewOpacity)
  const cardRef = useRef<HTMLDivElement | null>(null)
  const boxRef = useRef(box)
  const restoreBox = useRef<typeof box | null>(null)
  const drag = useRef<{ dx: number; dy: number; box: typeof box } | null>(null)
  const resize = useRef<{ x: number; y: number; left: number; top: number; w: number; h: number } | null>(null)

  // 透明度只改 DOM 样式并本地保存：不进入全局 store，避免滑块拖动时重渲染整个编辑区。
  const changeOpacity = (value: number) => {
    const next = Math.min(100, Math.max(25, Math.round(value)))
    setOpacity(next)
    if (cardRef.current) cardRef.current.style.opacity = String(next / 100)
    try { localStorage.setItem(PREVIEW_OPACITY_KEY, String(next)) } catch { /* 忽略存储异常 */ }
  }
  useEffect(() => {
    if (cardRef.current) cardRef.current.style.opacity = String(opacity / 100)
  }, [opacity])

  // 视口变化（旋转屏幕 / 拖窄浏览器）时把窗口收回可视范围，避免变窄后超出被裁切。
  useEffect(() => {
    const onResize = () => {
      if (maximized) return
      const fitted = fitToViewport(boxRef.current)
      if (fitted.w !== boxRef.current.w || fitted.h !== boxRef.current.h || fitted.x !== boxRef.current.x || fitted.y !== boxRef.current.y) {
        commitBox(fitted)
      }
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
    // fitToViewport / commitBox 仅依赖 ref 与 setBox，无需进依赖数组
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maximized])

  // 拖动过程直接改 DOM 样式，不触发 React 重渲染，避免快速拖动时整页闪烁。
  const applyBox = (next: typeof box) => {
    boxRef.current = next
    const el = cardRef.current
    if (!el) return
    el.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`
    el.style.width = `${next.w}px`
    el.style.height = `${open ? next.h : 36}px`
  }
  const commitBox = (next: typeof box, persist = true) => {
    boxRef.current = next
    setBox(next)
    if (persist) {
      try { localStorage.setItem(PREVIEW_BOX_KEY, JSON.stringify(next)) } catch { /* 忽略存储异常 */ }
    }
  }

  const onDragDown = (e: ReactPointerEvent) => {
    if ((e.target as HTMLElement).closest('button') || maximized) return
    const start = boxRef.current
    drag.current = { dx: e.clientX - start.x, dy: e.clientY - start.y, box: start }
    const move = (cx: number, cy: number) => {
      if (!drag.current) return
      const d = drag.current
      applyBox({
        ...d.box,
        x: clamp(cx - d.dx, 0, window.innerWidth - d.box.w),
        y: clamp(cy - d.dy, 0, window.innerHeight - 40),
      })
    }
    const onPointerMove = (ev: PointerEvent) => move(ev.clientX, ev.clientY)
    const onTouchMove = (ev: TouchEvent) => {
      if (ev.touches.length) { ev.preventDefault(); move(ev.touches[0].clientX, ev.touches[0].clientY) }
    }
    const cancelPointer = () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointercancel', cancelPointer)
    }
    const up = () => {
      if (drag.current) commitBox(boxRef.current)
      drag.current = null
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancelPointer)
      window.removeEventListener('touchend', up)
      window.removeEventListener('touchcancel', up)
    }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancelPointer)
    window.addEventListener('touchend', up)
    window.addEventListener('touchcancel', up)
  }

  const onResizeDown = (e: ReactPointerEvent, edge: 'left' | 'right' | 'corner' = 'corner') => {
    e.stopPropagation()
    const start = boxRef.current
    resize.current = { x: e.clientX, y: e.clientY, left: start.x, top: start.y, w: start.w, h: start.h }
    const move = (cx: number, cy: number) => {
      if (!resize.current) return
      const r = resize.current
      const dx = cx - r.x
      const base = { x: r.left, y: r.top, w: r.w, h: r.h }
      if (edge === 'right') {
        applyBox({ ...base, w: clamp(r.w + dx, 320, window.innerWidth - r.left - 12) })
      } else if (edge === 'left') {
        const right = r.left + r.w
        const x = clamp(r.left + dx, 0, right - 320)
        applyBox({ ...base, x, w: clamp(right - x, 320, window.innerWidth - x - 12) })
      } else {
        applyBox({
          ...base,
          w: clamp(r.w + dx, 320, window.innerWidth - r.left - 12),
          h: clamp(r.h + cy - r.y, 200, window.innerHeight - r.top - 12),
        })
      }
    }
    const onPointerMove = (ev: PointerEvent) => move(ev.clientX, ev.clientY)
    const onTouchMove = (ev: TouchEvent) => {
      if (ev.touches.length) { ev.preventDefault(); move(ev.touches[0].clientX, ev.touches[0].clientY) }
    }
    const cancelPointer = () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointercancel', cancelPointer)
    }
    const up = () => {
      if (resize.current) commitBox(boxRef.current)
      resize.current = null
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancelPointer)
      window.removeEventListener('touchend', up)
      window.removeEventListener('touchcancel', up)
    }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancelPointer)
    window.addEventListener('touchend', up)
    window.addEventListener('touchcancel', up)
  }

  const toggleMaximize = () => {
    if (maximized) {
      const restored = restoreBox.current ?? boxRef.current
      commitBox(restored)
      setMaximized(false)
    } else {
      restoreBox.current = boxRef.current
      // 全屏尺寸不写入存储：刷新后仍按记忆的普通窗口位置/大小恢复
      commitBox({ x: 0, y: 0, w: window.innerWidth, h: window.innerHeight }, false)
      setMaximized(true)
    }
  }

  return (
    <Card ref={cardRef} className="floating-preview"
      style={{
        left: 0, top: 0,
        transform: `translate3d(${box.x}px, ${box.y}px, 0)`,
        width: box.w, height: open ? box.h : 36,
      }}>
      <div className="window-titlebar" onPointerDown={onDragDown}>
        <span className="window-title">{title}</span>
        <div className="window-controls" onPointerDown={e => e.stopPropagation()}>
          <Popover open={zoomOpen} onOpenChange={setZoomOpen}>
            <PopoverTrigger asChild>
              <button type="button" className="window-control window-control-zoom" aria-label={gt('预览缩放')}>
                <ZoomIn /><span className="window-control-zoom-val">{zoomValue.toFixed(1)}×</span>
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-56" align="end" sideOffset={6}>
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-medium">{gt('预览缩放')}</span>
                <span className="text-muted-foreground tabular-nums">{zoomValue.toFixed(1)}×</span>
              </div>
              <Slider min={0.5} max={3} step={0.1} value={[zoomValue]}
                onValueChange={v => onZoomChange(v[0])} />
            </PopoverContent>
          </Popover>
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" className="window-control" aria-label={gt('窗口透明度')}><Droplets /></button>
            </PopoverTrigger>
            <PopoverContent className="w-56" align="end" sideOffset={6}>
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-medium">{gt('窗口透明度')}</span>
                <span className="text-muted-foreground tabular-nums">{opacity}%</span>
              </div>
              <Slider min={25} max={100} step={5} value={[opacity]}
                onValueChange={v => changeOpacity(v[0])} />
              <div className="mt-3 flex gap-1">
                {[100, 80, 60].map(p => (
                  <Button key={p} type="button" size="xs" variant={opacity === p ? 'secondary' : 'ghost'}
                    className="flex-1" onClick={() => changeOpacity(p)}>{p}%</Button>
                ))}
              </div>
            </PopoverContent>
          </Popover>
          {onExportImage && (
            <button type="button" className="window-control" aria-label={gt('导出预览图片')} onClick={onExportImage}><ImageDown /></button>
          )}
          <button type="button" className="window-control" aria-label={open ? gt('最小化') : gt('还原内容')}
            onClick={() => open ? onOpenChange(false) : (onOpenChange(true), setMaximized(false), commitBox(restoreBox.current ?? boxRef.current))}>
            <Minus />
          </button>
          <button type="button" className="window-control" aria-label={maximized ? gt('还原') : gt('最大化')}
            onClick={toggleMaximize}>{maximized ? <Minimize2 /> : <Maximize2 />}</button>
          <button type="button" className="window-control window-control-close" aria-label={gt('关闭')}
            onClick={onClose}><X /></button>
        </div>
      </div>
      {open && (
        <>
          <div className="float-body">{children}</div>
          {!maximized && (
            <>
              <span className="float-resize-edge float-resize-left" aria-label={gt('向左调整窗口宽度')}
                onPointerDown={e => onResizeDown(e, 'left')} />
              <span className="float-resize-edge float-resize-right" aria-label={gt('向右调整窗口宽度')}
                onPointerDown={e => onResizeDown(e, 'right')} />
              <span className="float-resize" aria-label={gt('调整窗口大小')} onPointerDown={e => onResizeDown(e, 'corner')}><GripVertical /></span>
            </>
          )}
        </>
      )}
    </Card>
  )
}

/** 合并后的配色按钮：只显示当前模式图标，点击依次切换浅色 → 深色 → 跟随系统。 */
/** 语言切换：Languages 图标 + 下拉，切换即时生效并持久化；当前项打勾。 */
function LocaleControl() {
  const { locale, setLocale } = useI18n()
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" size="icon-sm" aria-label="Language"><Languages /></Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Language</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end">
        {(['zh', 'en', 'ja'] as Locale[]).map(code => (
          <DropdownMenuItem key={code} onSelect={() => setLocale(code)}>
            <span className="flex w-full items-center justify-between gap-4">
              {LOCALE_LABELS[code]}{locale === code && <Check className="size-4" />}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function ThemeControl() {
  const { theme, systemDark } = useTheme()
  const modes = ['light', 'dark', 'system'] as const
  const labels = {
    light: gt('浅色'),
    dark: gt('深色'),
    system: gt('跟随系统（当前') + (systemDark ? gt('深色') : gt('浅色')) + gt('）'),
  }
  const Icon = theme === 'dark' ? Moon : theme === 'system' ? Monitor : Sun
  const next = () => store.setTheme(modes[(modes.indexOf(theme) + 1) % modes.length])
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="outline" size="icon-sm"
          aria-label={gt('配色：') + labels[theme] + gt('，点击切换')}
          onClick={next}>
          <Icon />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{gt('配色：')}{labels[theme]}{gt('，点击切换')}</TooltipContent>
    </Tooltip>
  )
}

/** 与导出格式同理：色板名称也要在每次渲染时按当前语言重新生成。 */
function getBgPresets(): { label: string; value: string }[] {
  return [
    { label: gt('暖白'), value: '#f5f1ea' },
    { label: gt('雾灰'), value: '#e8eaed' },
    { label: gt('墨黑'), value: '#1f2023' },
    { label: gt('藏蓝'), value: '#1b2a4a' },
    { label: gt('晨曦'), value: 'linear-gradient(135deg,#f6d365,#fda085)' },
    { label: gt('薄荷'), value: 'linear-gradient(135deg,#a8edea,#fed6e3)' },
    { label: gt('极光'), value: 'linear-gradient(135deg,#4facfe,#00f2fe)' },
    { label: gt('暮紫'), value: 'linear-gradient(135deg,#667eea,#764ba2)' },
    { label: gt('深空'), value: 'linear-gradient(135deg,#232526,#414345)' },
  ]
}

/** 把图片压到长边 ≤1600、JPEG 0.82，控制 data URL 体积，避免撑爆 localStorage。 */
function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(gt('读取图片失败')))
    reader.onload = () => {
      const raw = String(reader.result || '')
      const img = new Image()
      img.onerror = () => resolve(raw) // 解码失败时退回原始数据
      img.onload = () => {
        const maxSide = 1600
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w; canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) { resolve(raw); return }
        ctx.drawImage(img, 0, 0, w, h)
        resolve(canvas.toDataURL('image/jpeg', 0.82))
      }
      img.src = raw
    }
    reader.readAsDataURL(file)
  })
}

/** 图片背景层：用 <img> 渲染，绕开 CSS 自定义属性的长度限制。 */
function PageBackgroundImage() {
  const { background } = useTheme()
  if (background.mode !== 'image' || !background.value) return null
  return createPortal(
    <div className="page-bg-image" aria-hidden="true"><img src={background.value} alt="" /></div>,
    document.body,
  )
}

type BgTab = 'theme' | 'preset' | 'color' | 'gradient' | 'image'

/** 从实际生效背景推断它属于哪个分段，用于生效态高亮（预设色块可能是纯色或渐变）。 */
function tabOfBackground(bg: { mode: string; value: string }): BgTab {
  if (bg.mode === 'theme') return 'theme'
  if (bg.mode === 'image') return 'image'
  if (getBgPresets().some(p => p.value === bg.value)) return 'preset'
  return bg.mode === 'color' ? 'color' : 'gradient'
}

/** 当前生效背景的简短描述，展示在面板标题右侧。与高亮分段保持一致。 */
function backgroundLabel(bg: { mode: string; value: string }, tab: BgTab): string {
  if (tab === 'theme') return gt('跟随主题')
  if (tab === 'image') return gt('本地图片')
  if (tab === 'color') return gt('纯色')
  if (tab === 'gradient') return gt('自定义渐变')
  return getBgPresets().find(p => p.value === bg.value)?.label ?? gt('预设')
}

function BackgroundControl() {
  const { background } = useTheme()
  const [open, setOpen] = useState(false)
  const [panel, setPanel] = useState<BgTab>('theme')
  const [color, setColor] = useState('#f5f1ea')
  const [gradA, setGradA] = useState('#a8edea')
  const [gradB, setGradB] = useState('#fed6e3')
  const [activeTab, setActiveTab] = useState<BgTab>(() => tabOfBackground(background))
  const imageRef = useRef<HTMLInputElement>(null)

  const active = (mode: string, value?: string) => background.mode === mode && (!value || background.value === value)
  const set = (mode: 'theme' | 'color' | 'gradient' | 'image', value: string, tab: BgTab) => {
    store.setBackground({ mode, value })
    setActiveTab(tab)
  }

  // 打开时默认展开当前生效分段，并把取色器草稿值同步为当前背景。
  const onOpenChange = (v: boolean) => {
    if (v) {
      const tab = tabOfBackground(background)
      setPanel(tab)
      setActiveTab(tab)
      if (background.mode === 'color') setColor(background.value)
    }
    setOpen(v)
  }

  // 点分段即切换背景（预设除外，它需先展开色板再选具体色块）。
  const selectTab = (t: BgTab) => {
    setPanel(t)
    if (t === 'theme') set('theme', '', t)
    else if (t === 'color') set('color', color, t)
    else if (t === 'gradient') set('gradient', `linear-gradient(135deg,${gradA},${gradB})`, t)
    else setActiveTab(t) // image：有图片则保留现状仅展开面板
  }

  const onImage = (file?: File) => {
    if (!file) return
    void compressImageFile(file).then(value => { set('image', value, 'image'); setPanel('image'); setOpen(false) })
  }

  const tabs: { value: BgTab; label: string; icon: ReactNode }[] = [
    { value: 'theme', label: gt('跟随主题'), icon: <Monitor /> },
    { value: 'preset', label: gt('预设'), icon: <Palette /> },
    { value: 'color', label: gt('纯色'), icon: <Droplets /> },
    { value: 'gradient', label: gt('渐变'), icon: <Blend /> },
    { value: 'image', label: gt('图片'), icon: <ImagePlus /> },
  ]

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button type="button" variant="outline" size="icon-sm" aria-label={gt('页面背景')}><Palette /></Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{gt('页面背景')}</TooltipContent>
      </Tooltip>
      <PopoverContent className="w-80" align="end" sideOffset={6}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium">{gt('页面背景')}</span>
          <span className="bg-current-badge">{gt('当前生效')}
            <b>{backgroundLabel(background, activeTab)}</b>
          </span>
        </div>

        {/* 互斥类型分段：选中即生效，点击只展开对应面板 */}
        <div className="bg-tabs" role="tablist" aria-label={gt('页面背景')}>
          {tabs.map(t => (
            <button key={t.value} type="button" role="tab" aria-selected={activeTab === t.value}
              className={'bg-tab' + (activeTab === t.value ? ' active' : '')}
              onClick={() => selectTab(t.value)}>
              {t.icon}<span>{t.label}</span>
              {activeTab === t.value && <Check className="bg-tab-check" />}
            </button>
          ))}
        </div>

        <div className="bg-panel">
          {panel === 'theme' && (
            <p className="hint !mt-0">{gt('背景颜色跟随当前明暗主题，切换主题时会自动变化。')}</p>
          )}

          {panel === 'preset' && (
            <div className="grid grid-cols-5 gap-2">
              {getBgPresets().map(p => {
                const on = active(p.value.startsWith('#') ? 'color' : 'gradient', p.value)
                return (
                  <button key={p.value} type="button" title={p.label}
                    className={'bg-swatch' + (on ? ' is-active' : '')}
                    style={{ background: p.value }}
                    onClick={() => set(p.value.startsWith('#') ? 'color' : 'gradient', p.value, 'preset')}>
                    {on && <Check className="bg-swatch-check" />}
                  </button>
                )
              })}
            </div>
          )}

          {panel === 'color' && (
            <label className="text-xs flex items-center gap-2 flex-1">{gt('纯色')}
              <input type="color" className="color-input" value={color}
                onChange={e => { setColor(e.target.value); set('color', e.target.value, 'color') }} />
            </label>
          )}

          {panel === 'gradient' && (
            <div className="flex items-center gap-1.5">
              <input type="color" className="color-input" value={gradA}
                onChange={e => { setGradA(e.target.value); set('gradient', `linear-gradient(135deg,${e.target.value},${gradB})`, 'gradient') }} />
              <span className="text-muted-foreground">→</span>
              <input type="color" className="color-input" value={gradB}
                onChange={e => { setGradB(e.target.value); set('gradient', `linear-gradient(135deg,${gradA},${e.target.value})`, 'gradient') }} />
              <span className="hint !mt-0 ml-1">{gt('自定义渐变')}</span>
            </div>
          )}

          {panel === 'image' && (
            <div className="flex items-center gap-2">
              <input ref={imageRef} type="file" accept="image/*" hidden onChange={e => {
                onImage(e.target.files?.[0]); e.target.value = ''
              }} />
              <Button type="button" variant="outline" size="xs" className="flex-1"
                onClick={() => imageRef.current?.click()}><ImagePlus />{gt('本地图片')}</Button>
              {background.mode === 'image' && (
                <Button type="button" variant="ghost" size="xs" onClick={() => { set('theme', '', 'theme'); setPanel('theme') }}>{gt('清除')}</Button>
              )}
            </div>
          )}
        </div>

        <p className="hint !mt-2">{gt('图片仅在本地使用，不会上传。')}</p>
      </PopoverContent>
    </Popover>
  )
}

export default function App() {
  // 订阅语言：切换时触发整树重渲染，所有 gt() 文案即时更新。
  useI18n()
  const state = useEditorState()
  const fontFileRef = useRef<HTMLInputElement>(null)
  const configFileRef = useRef<HTMLInputElement>(null)
  const projectFileRef = useRef<HTMLInputElement>(null)
  const imageFileRef = useRef<HTMLInputElement>(null)
  const targetFontRef = useRef<HTMLInputElement>(null)
  const sourceFontsRef = useRef<HTMLInputElement>(null)

  const [mainTab, setMainTab] = useState('adjust')
  const [adjustTab, setAdjustTab] = useState('global')
  const [replaceTab, setReplaceTab] = useState('between')
  const [previewTextOpen, setPreviewTextOpen] = useState(false)
  const [previewDraft, setPreviewDraft] = useState('')
  const [previewOpen, setPreviewOpen] = useState(true)
  const [previewVisible, setPreviewVisible] = useState(readPreviewVisible)
  const compareStageRef = useRef<HTMLDivElement | null>(null)
  const [comparePos, setComparePos] = useState(50)
  const [helpOpen, setHelpOpen] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
  const [licensesOpen, setLicensesOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [glyphCompareOpen, setGlyphCompareOpen] = useState(false)
  const [glyphCompareChar, setGlyphCompareChar] = useState('')
  const [vfEditorOpen, setVfEditorOpen] = useState(false)
  const [fontNameOpen, setFontNameOpen] = useState(false)
  const [fontMeta, setFontMeta] = useState({ family: '', style: 'Regular' })
  const [fontManagerOpen, setFontManagerOpen] = useState(false)
  const [specificChar, setSpecificChar] = useState('')
  const [batchOpen, setBatchOpen] = useState(false)
  const [batchChars, setBatchChars] = useState('')
  const [quickText, setQuickText] = useState('')
  const [quickOpen, setQuickOpen] = useState(false)
  const [swapQuickOpen, setSwapQuickOpen] = useState(false)
  const [swapFrom, setSwapFrom] = useState('')
  const [swapTo, setSwapTo] = useState('')
  const [symbolMode, setSymbolMode] = useState<SymbolMode>(null)
  const [symbolText, setSymbolText] = useState('')
  const [editorId, setEditorId] = useState<string | null>(null)
  const [drawOpen, setDrawOpen] = useState(false)
  const [swapFont, setSwapFont] = useState('main')
  const [exporting, setExporting] = useState(false)
  const [checking, setChecking] = useState(false)
  const [checkResult, setCheckResult] = useState<FontCheck | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportFormat, setExportFormat] = useState<ExportFormat>('ttf')
  const [clockVersion, setClockVersion] = useState<'ios15' | 'ios16'>('ios16')
  const [exportName, setExportName] = useState('')
  const [exportNameEdited, setExportNameEdited] = useState(false)
  const [vfMin, setVfMin] = useState(300)
  const [vfMax, setVfMax] = useState(700)
  const [exportNote, setExportNote] = useState('')

  const specificCp = cpOf(specificChar)
  // 批量编辑目标：目标字符输入框里的所有字符 + 数字/符号快捷选择。
  const targetChars = Array.from(specificChar)
  const targetCps = Array.from(new Set(targetChars.map(ch => ch.codePointAt(0)!).filter(cp => Number.isFinite(cp))))
  const presetCps: number[] = []
  if (state.edits._batch?.['48']) for (let cp = 48; cp <= 57; cp++) presetCps.push(cp) // 0-9
  if (state.edits._batch?.['65281']) {
    const symbols = '！？。，、；：“”‘’（）【】《》—…·,.!?;:()"\'[]{}<>-_=+/\\@#$%^&*|~`'
    for (const ch of symbols) { const cp = ch.codePointAt(0); if (cp !== undefined) presetCps.push(cp) }
  }
  const allTargetCps = Array.from(new Set([...targetCps, ...presetCps]))
  const extraCps = specificCp === null ? allTargetCps : allTargetCps.filter(cp => cp !== specificCp)
  const batchCount = allTargetCps.length
  // 原字体度量占位值（font units），供字体度量编辑参考。
  const origMetrics = (() => {
    const f = state.originalFont as { ascender?: number; descender?: number; unitsPerEm?: number; tables?: { hhea?: { lineGap?: number } } } | null
    if (!f) return { ascender: 800, descender: -200, lineGap: 0 }
    return {
      ascender: Math.round(f.ascender ?? 800),
      descender: Math.round(f.descender ?? -200),
      lineGap: Math.round(f.tables?.hhea?.lineGap ?? 0),
    }
  })()
  const editorRepair = state.repairs.find(item => item.id === editorId) ?? null
  const swapOptions = [
    { value: 'main', label: state.fontName + gt('（主字体）') },
    ...state.replaceFonts.map((font, index) => ({ value: 'font-' + index, label: font.name })),
  ]
  // VF 功能统一由导入字体的 fvar 轴决定，静态字体不暴露任何 VF 入口。
  const isVF = state.vf.axes.length > 0
  const exportFormats = getExportFormats(isVF)

  // 字体切换后 VF 功能消失时，清理残留的 VF 状态，避免隐藏的导出项仍在生效。
  useEffect(() => {
    if (isVF) return
    setVfEditorOpen(false)
    if (exportFormat === 'vf') {
      setExportFormat('ttf')
      if (!exportNameEdited) setExportName(defaultExportBase('ttf', clockVersion))
    }
  }, [isVF, exportFormat, exportNameEdited, clockVersion])

  useEffect(() => {
    const frame = requestAnimationFrame(() => renderPreview())
    return () => cancelAnimationFrame(frame)
  }, [state.previewText, state.showBounds, state.previews, state.edits, state.overrides, state.originalFont, state.previewPlatform])

  // 预览窗口显隐持久化：状态栏开关与浮窗关闭按钮都会改 previewVisible，统一在此落盘。
  useEffect(() => {
    try { localStorage.setItem(PREVIEW_VISIBLE_KEY, previewVisible ? '1' : '0') } catch { /* 忽略存储异常 */ }
  }, [previewVisible])

  // 浮动窗口尺寸变化时按新宽度重新排版，避免画布沿用旧宽度导致文字裁切或留白。
  useEffect(() => {
    if (!previewVisible || !previewOpen) return
    const stage = compareStageRef.current
    if (!stage || typeof ResizeObserver === 'undefined') return
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => renderPreview())
    })
    observer.observe(stage)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [previewVisible, previewOpen])

  useEffect(() => {
    if (!state.notice || !state.notifyOn) return
    toast(state.notice.text, { description: gt('字造 · 本地处理') })
  }, [state.notice, state.notifyOn])

  const startCompareDrag = (e: ReactPointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return
    const stage = e.currentTarget as HTMLElement
    const update = (clientX: number) => {
      const r = stage.getBoundingClientRect()
      const pct = ((clientX - r.left) / r.width) * 100
      setComparePos(Math.min(100, Math.max(0, pct)))
    }
    const onPointerMove = (ev: PointerEvent) => update(ev.clientX)
    // 触摸端除 pointermove 外再监听 touchmove：部分移动浏览器会在手势识别后发 pointercancel，
    // 此时 pointer 链路结束但 touchmove 仍持续，用它继续跟随手指，避免拖到一半卡住。
    const onTouchMove = (ev: TouchEvent) => {
      if (ev.touches.length) { ev.preventDefault(); update(ev.touches[0].clientX) }
    }
    // pointercancel 只摘掉 pointer 链路，保留 touchmove 让触摸继续跟随；真正结束由 pointerup/touchend 触发。
    const cancelPointer = () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointercancel', cancelPointer)
    }
    const up = () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancelPointer)
      window.removeEventListener('touchend', up)
      window.removeEventListener('touchcancel', up)
    }
    update(e.clientX)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancelPointer)
    window.addEventListener('touchend', up)
    window.addEventListener('touchcancel', up)
  }

  const undo = () => {
    if (store.undo()) store.toast(gt('已撤销上一步'))
    else store.toast(gt('没有可撤销的操作'))
  }

  const redo = () => {
    if (store.redo()) store.toast(gt('已重做上一步'))
    else store.toast(gt('没有可重做的操作'))
  }

  const addRepairs = async (files: File[]) => {
    if (!state.originalFont) { store.toast(gt('请先导入字体')); return }
    const upm = (state.originalFont as { unitsPerEm: number }).unitsPerEm
    const created = []
    for (const file of files) {
      try {
        const { commands, dataURL } = await commandsFromImage(file)
        const repair = makeRepair(file.name.replace(/\.[a-z]+$/i, ''), commands, dataURL, upm)
        if (repair) created.push(repair)
      } catch {
        store.toast(gt('处理失败：') + file.name)
      }
    }
    if (!created.length) { store.toast(gt('没有识别到有效轮廓')); return }
    store.addRepairs(created)
    setSymbolMode({ kind: 'assign', ids: created.map(item => item.id) })
    setSymbolText('')
    store.toast(gt('已导入 ') + created.length + gt(' 个修符'))
  }

  const addDrawnRepair = async (dataURL: string) => {
    const upm = ((state.originalFont as { unitsPerEm: number } | null)?.unitsPerEm) ?? 1000
    const svg = await traceImage(dataURL)
    let commands = commandsFromSvg(svg)
    if (!commands.length) commands = await traceFallback(dataURL)
    const repair = makeRepair(gt('画板'), commands, dataURL, upm)
    if (!repair) { store.toast(gt('画板未识别到有效轮廓')); return }
    store.addRepairs([repair])
    setSymbolMode({ kind: 'assign', ids: [repair.id] })
    setSymbolText('')
    store.toast(gt('画板已加入修符'))
  }

  const confirmSymbol = () => {
    const ch = Array.from(symbolText)[0]
    if (!ch) { store.toast(gt('请输入字符')); return }
    if (symbolMode?.kind === 'create') {
      createSymbol(ch)
    } else if (symbolMode?.kind === 'assign') {
      const [id, ...rest] = symbolMode.ids
      store.assignChar(id, ch)
      if (rest.length) {
        setSymbolMode({ kind: 'assign', ids: rest })
        setSymbolText('')
        return
      }
    }
    setSymbolMode(null)
  }

  const applyQuickMatch = () => {
    const chars = Array.from(quickText).filter(ch => ch.trim())
    if (chars.length !== state.repairs.length) {
      store.toast(gt('字符数量需与修符数量一致（') + state.repairs.length + '）')
      return
    }
    state.repairs.forEach((repair, index) => store.assignChar(repair.id, chars[index]))
    setQuickOpen(false)
    store.toast(gt('已匹配'))
  }

  const doExport = async () => {
    if (exporting) return
    const format = exportFormat
    if (format === 'vf' && (!Number.isInteger(vfMin) || !Number.isInteger(vfMax) ||
        vfMin < 100 || vfMin > 400 || vfMax < 400 || vfMax > 1000 || vfMin >= vfMax)) {
      store.toast(gt('端点范围需满足 100 ≤ 最细 ≤ 400 ≤ 最粗 ≤ 1000，且最细小于最粗'))
      return
    }
    setExporting(true)
    setExportNote('')
    const id = 'export-progress'
    const notifyProgress = (value: number) => {
      toast.custom(() => <ExportProgressToast value={value} />, {
        id,
        duration: Infinity,
        dismissible: false,
      })
    }
    notifyProgress(0)
    try {
      await exportFont(
        { format, clockVersion, vfRange: { min: vfMin, max: vfMax }, fileName: exportName.trim() },
        notifyProgress,
        setExportNote,
      )
      setExportOpen(false)
    } catch {
      // 服务层已弹出失败通知；保留弹窗方便重试。
    } finally {
      toast.dismiss(id)
      setExporting(false)
      setExportNote('')
    }
  }

  const runCheck = async () => {
    if (checking) return
    setChecking(true); setCheckResult(null)
    try {
      const id = toast.loading(gt('正在检查字体…'))
      const result = await checkCurrentFont()
      toast.dismiss(id)
      setCheckResult(result)
      if (!result) return
      if (result.ok && !result.warnings.length) store.toast(gt('检查通过，未发现问题'))
      else store.toast(gt('检查完成，请查看报告'))
    } catch (e) {
      store.toast(gt('检查失败：') + (e instanceof Error ? e.message : String(e)))
    } finally { setChecking(false) }
  }

  const changeExportFormat = (value: ExportFormat) => {
    setExportFormat(value)
    if (!exportNameEdited) setExportName(defaultExportBase(value, clockVersion))
  }

  const changeClockVersion = (value: 'ios15' | 'ios16') => {
    setClockVersion(value)
    if (!exportNameEdited && exportFormat === 'clockttc') setExportName(defaultExportBase(exportFormat, value))
  }

  const openExport = () => {
    setExportNote('')
    setExportName(defaultExportBase(exportFormat, clockVersion))
    setExportNameEdited(false)
    setExportOpen(true)
  }

  const openFontName = () => {
    setFontMeta({ family: state.fontFamily, style: state.fontStyle })
    setFontNameOpen(true)
  }

  // 全局快捷键：始终读取最新 handler，避免 effect 频繁重注册。
  const shortcutsRef = useRef({ undo, redo, openExport, doExport, downloadConfig: () => downloadConfig(),
    setMainTab, setAdjustTab, setHelpOpen, setSearchOpen, setGlyphCompareOpen,
    fontInput: () => fontFileRef.current?.click(), setPreviewVisible })
  useEffect(() => {
    shortcutsRef.current = { undo, redo, openExport, doExport, downloadConfig: () => downloadConfig(),
      setMainTab, setAdjustTab, setHelpOpen, setSearchOpen, setGlyphCompareOpen,
      fontInput: () => fontFileRef.current?.click(), setPreviewVisible }
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
      const mod = e.ctrlKey || e.metaKey
      const h = shortcutsRef.current
      if (mod && e.key.toLowerCase() === 'z') {
        if (typing) return
        e.preventDefault()
        if (e.shiftKey) h.redo(); else h.undo()
        return
      }
      if (mod && e.key.toLowerCase() === 'y') {
        if (typing) return
        e.preventDefault(); h.redo(); return
      }
      if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); h.fontInput(); return }
      if (mod && e.key.toLowerCase() === 'e') { if (typing) return; e.preventDefault(); h.openExport(); return }
      if (mod && e.key.toLowerCase() === 's') { if (typing) return; e.preventDefault(); h.downloadConfig(); return }
      // Alt+1/2/3/4 切换主工作区；不在输入控件中触发。
      if (e.altKey && !mod && !typing) {
        const map: Record<string, string> = { '1': 'adjust', '2': 'repair', '3': 'replace' }
        if (map[e.key]) { e.preventDefault(); h.setMainTab(map[e.key]); h.setAdjustTab('global'); }
        return
      }
      // Ctrl+/ 或 ? 打开帮助
      if ((mod && e.key === '/') || (!mod && e.key === '?' && !typing)) {
        e.preventDefault(); h.setHelpOpen(true); return
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <TooltipProvider delayDuration={200}>
      <Toaster position="bottom-center" richColors />
      <PageBackgroundImage />

      <div className="app-shell">
        <Card className="topbar">
          <CardContent className="flex items-center justify-between gap-4 p-0 flex-wrap">
            <div className="brand">
              <span className="brand-mark">{gt('字')}</span>
              <div>
                <h1>{gt('字造')} <small>{gt('字体编辑工坊')}</small></h1>
              </div>
            </div>
            <div className="top-actions">
              <div className="top-actions-utils">
              <IconButton label={gt('导入字体')} variant="default" onClick={() => fontFileRef.current?.click()}><Upload /></IconButton>
              <IconButton label={gt('导出字体')} variant="secondary" onClick={openExport} disabled={exporting}><Download /></IconButton>
              <LocaleControl />
              <ThemeControl />
              <BackgroundControl />
              <IconButton label={gt('使用帮助')} onClick={() => setHelpOpen(true)}><CircleHelp /></IconButton>
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="outline" size="icon-sm" aria-label={gt('更多')}><Ellipsis /></Button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent>{gt('更多')}</TooltipContent>
                </Tooltip>
                <DropdownMenuContent align="end" className="more-menu w-52">
                  <DropdownMenuItem onSelect={downloadProject}><span className="more-menu-icon"><Package /></span>{gt('保存项目')}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => projectFileRef.current?.click()}><span className="more-menu-icon"><PackageOpen /></span>{gt('打开项目')}</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={downloadConfig}><span className="more-menu-icon"><Save /></span>{gt('保存配置')}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => configFileRef.current?.click()}><span className="more-menu-icon"><FolderOpen /></span>{gt('载入配置')}</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setSearchOpen(true)}><span className="more-menu-icon"><Search /></span>{gt('字符速查')}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => { setGlyphCompareChar(''); setGlyphCompareOpen(true) }}><span className="more-menu-icon"><ScanSearch /></span>{gt('单字形放大对比')}</DropdownMenuItem>
                  {isVF && <DropdownMenuItem onSelect={() => setVfEditorOpen(true)}><span className="more-menu-icon"><SlidersHorizontal /></span>{gt('可变字体轴向编辑')}</DropdownMenuItem>}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setLicensesOpen(true)}><span className="more-menu-icon"><Scale /></span>{gt('开源许可与来源')}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              </div>
              <input ref={fontFileRef} type="file" accept=".ttf,.otf" hidden onChange={e => {
                const file = e.target.files?.[0]
                if (file) void importFont(file)
                e.target.value = ''
              }} />
              <input ref={configFileRef} type="file" accept=".json" hidden onChange={e => {
                const file = e.target.files?.[0]
                if (file) void loadConfigFile(file)
                e.target.value = ''
              }} />
              <input ref={projectFileRef} type="file" accept=".zizao.json,application/json" hidden onChange={e => {
                const file = e.target.files?.[0]
                if (file) void loadProjectFile(file)
                e.target.value = ''
              }} />
            </div>
          </CardContent>
        </Card>

        <Card className="statusbar">
          {/* 组 1：字体信息 */}
          <div className="status-group">
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" className={'status-pill status-pill-edit' + (state.originalFont ? ' ok' : '')} onClick={openFontName}>
                  {displayStatus(state.status)}<Pencil />
                </button>
              </TooltipTrigger>
              <TooltipContent>{gt('编辑字体名称')}</TooltipContent>
            </Tooltip>
          </div>
          <span className="status-sep" />
          {/* 组 2：预览控制 */}
          <div className="status-group">
            <Button type="button" variant="outline" size="sm" className="preview-text-btn"
              onClick={() => { setPreviewDraft(state.previewText); setPreviewTextOpen(true) }}>
              <Type />{gt('预览文字')}
              <span className="preview-text-detail">{state.previewText || gt('（空）')}</span>
              <Pencil />
            </Button>
            <label className="inline-check gap-2">
              <Checkbox checked={state.showBounds} onCheckedChange={v => store.setShowBounds(v === true)} />{gt('显示边界')}
            </label>
            <ViewSelect className="w-28" ariaLabel={gt('平台渲染预览')}
              value={state.previewPlatform ?? 'native'}
              onValueChange={v => store.setPreviewPlatform(v === 'native' ? null : v as 'ios' | 'android' | 'windows')}
              options={[
                { value: 'native', label: gt('原生'), icon: <Monitor /> },
                { value: 'ios', label: 'iOS', icon: <Smartphone /> },
                { value: 'android', label: 'Android', icon: <Smartphone /> },
                { value: 'windows', label: 'Windows', icon: <Monitor /> },
              ]} />
            <label className="inline-check gap-2">
              <Switch checked={previewVisible} onCheckedChange={setPreviewVisible} />{gt('预览窗口')}
            </label>
          </div>
          <span className="status-sep" />
          {/* 组 3：历史操作与通知 */}
          <div className="status-group">
            <IconButton label={gt('撤销')} onClick={undo}><Undo2 /></IconButton>
            <IconButton label={gt('重做')} onClick={redo}><Redo2 /></IconButton>
            <Button type="button" variant="outline" size="sm" onClick={() => renderPreview()}><RefreshCw />{gt('刷新预览')}</Button>
            <label className="inline-check gap-2">
              <Switch checked={state.notifyOn} onCheckedChange={store.setNotifyOn} />{gt('通知')}
            </label>
          </div>
        </Card>

        {previewVisible && !!state.originalFont && createPortal(
          <div className="floating-preview-layer">
            <FloatingPreview title={gt('字体对比（拖动中线对比）')} open={previewOpen} onOpenChange={setPreviewOpen}
              onClose={() => setPreviewVisible(false)}
              onExportImage={() => { void exportPreviewImage(comparePos) }}
              zoomValue={state.previews.mod}
              onZoomChange={v => { store.setZoom('orig', v); store.setZoom('mod', v) }}>
              <div ref={compareStageRef} className="compare-stage" onPointerDown={startCompareDrag}>
                <div className="compare-scroll">
                  <div className="compare-canvas-wrap">
                    <div className="compare-layer">
                      <canvas id="previewOrig" />
                    </div>
                    <div className="compare-layer compare-mod" style={{ clipPath: `inset(0 0 0 ${comparePos}%)` }}>
                      <canvas id="previewMod" />
                    </div>
                  </div>
                </div>
                <span className="compare-tag compare-tag-l">{gt('原字体')}</span>
                <span className="compare-tag compare-tag-r">{gt('修改后')}</span>
                <div className="compare-divider" style={{ left: `${comparePos}%` }}>
                  <span className="compare-handle"><ArrowLeftRight /></span>
                </div>
              </div>
            </FloatingPreview>
          </div>,
          document.body,
        )}

        <div className="tabs-row">
          <Segmented
            ariaLabel={gt('功能模块')}
            value={mainTab}
            onValueChange={setMainTab}
            options={[
              { value: 'adjust', label: gt('字体调整'), icon: <SlidersHorizontal /> },
              { value: 'repair', label: gt('字体修符'), icon: <WandSparkles />, badge: <span className="tab-badge">{state.repairs.length}</span> },
              { value: 'replace', label: gt('字体替换'), icon: <Replace /> },
            ]}
          />
          {mainTab === 'adjust' && (
            <ViewSelect
              ariaLabel={gt('调整方式')}
              className="w-36"
              value={adjustTab}
              onValueChange={setAdjustTab}
              options={[
                { value: 'global', label: gt('全局调整'), icon: <SlidersHorizontal /> },
                { value: 'specific', label: gt('指定字符'), icon: <Type /> },
              ]}
            />
          )}
          {mainTab === 'replace' && (
            <ViewSelect
              ariaLabel={gt('替换方式')}
              className="w-36"
              value={replaceTab}
              onValueChange={setReplaceTab}
              options={[
                { value: 'between', label: gt('字体间替换'), icon: <Replace /> },
                { value: 'inner', label: gt('字体内互换'), icon: <ArrowLeftRight /> },
              ]}
            />
          )}
        </div>

        <Card className="workspace">
          <CardContent className="workspace-inner p-0">
            {!state.originalFont && <FontEmptyState onPick={() => fontFileRef.current?.click()} />}
            <div className={state.originalFont ? 'workspace-panels' : 'workspace-panels hidden'}>
            <section className={'panel' + (mainTab === 'adjust' ? ' active' : '')} id="panel-adjust">
              <div className="adjust-toolbar">
                <p className="hint">{gt('未改动的项保持字体原样；只有你调整过的项才会写入导出文件。')}</p>
                <Button type="button" variant="outline" size="sm" className="adjust-reset-btn" onClick={() => setResetOpen(true)}>
                  <RotateCcw />{gt('重置调整参数')}
                </Button>
              </div>
              <div className={'sub-panel' + (adjustTab === 'global' ? ' active' : '')} id="sub-global">
                <div className="metrics-row">
                  <span className="field-label">{gt('字体度量')}</span>
                  <label className="metric-field">{gt('上伸')}
                    <Input type="number" className="field-num h-7 px-1 shrink-0" value={state.metrics.ascender ?? ''}
                      placeholder={String(origMetrics.ascender)}
                      onChange={e => store.setMetrics({ ascender: e.target.value === '' ? null : Number(e.target.value) })} />
                  </label>
                  <label className="metric-field">{gt('下伸')}
                    <Input type="number" className="field-num h-7 px-1 shrink-0" value={state.metrics.descender ?? ''}
                      placeholder={String(origMetrics.descender)}
                      onChange={e => store.setMetrics({ descender: e.target.value === '' ? null : Number(e.target.value) })} />
                  </label>
                  <label className="metric-field">{gt('行距')}
                    <Input type="number" className="field-num h-7 px-1 shrink-0" value={state.metrics.lineGap ?? ''}
                      placeholder={String(origMetrics.lineGap)}
                      onChange={e => store.setMetrics({ lineGap: e.target.value === '' ? null : Number(e.target.value) })} />
                  </label>
                  <Button type="button" variant="ghost" size="sm"
                    onClick={() => store.setMetrics({ ascender: null, descender: null, lineGap: null })}>{gt('重置')}</Button>
                  <span className="field-help w-full">{gt('单位：字体单位；留空保持原值，影响行高与排版。')}</span>
                </div>
                <GlassFields id="globalFields" scope="global" cp={null} insertAfter="fine">
                  <div className="field-row exclude-row">
                    <label className="field-label">{gt('排除字符')}</label>
                    <label className="inline-check gap-2">
                      <Checkbox checked={!!state.edits._excludeOn} onCheckedChange={v => store.setExclude(v === true)} />{gt('启用')}
                    </label>
                    <Input className="h-8 w-64" value={state.edits._exclude ?? ''} disabled={!state.edits._excludeOn}
                      placeholder={gt('这些字符不跟随全局调整')} onChange={e => store.setExcludeChars(e.target.value)} />
                    <span className="field-help w-full">{gt('行距是全局设置，不按字符排除。')}</span>
                  </div>
                </GlassFields>
              </div>

              <div className={'sub-panel' + (adjustTab === 'specific' ? ' active' : '')} id="sub-specific">
                <div className="specific-target">
                  <label className="field-label">{gt('目标字符')}</label>
                  <Input className="h-8 w-32 text-center" placeholder={gt('可输入多个字符')} value={specificChar} onChange={e => setSpecificChar(e.target.value)} />
                  <label className="inline-check gap-2"><Checkbox checked={!!state.edits._batch?.['48']} onCheckedChange={v => store.setBatchTargets('digits', v === true)} />{gt('全部数字')}</label>
                  <label className="inline-check gap-2"><Checkbox checked={!!state.edits._batch?.['65281']} onCheckedChange={v => store.setBatchTargets('symbols', v === true)} />{gt('全部符号')}</label>
                  <Button type="button" variant="outline" size="sm" onClick={() => setBatchOpen(prev => !prev)}><List />{gt('批量字符')}</Button>
                  <Popover>
                    <PopoverTrigger asChild><Button type="button" variant="outline" size="sm"><Search />{gt('字符速查')}</Button></PopoverTrigger>
                    <PopoverContent className="text-xs w-72">{gt('常用：的 一 是 了 我 不 人 在 他 有 这 中 · A-Z · 0-9')}</PopoverContent>
                  </Popover>
                </div>
                {batchOpen && (
                  <div className="batch-box" id="batchBox">
                    <Textarea rows={2} placeholder={gt('一次输入多个字符，例如：你好世界ABC')} value={batchChars} onChange={e => setBatchChars(e.target.value)} />
                    <div className="inline-actions mt-2">
                      <Button type="button" size="sm" onClick={() => {
                        const chars = Array.from(batchChars).filter(ch => ch.trim())
                        if (!chars.length) { store.toast(gt('请输入字符')); return }
                        store.applyBatch(chars, true, specificCp)
                        store.toast(gt('已应用 ') + chars.length + gt(' 个字符'))
                      }}><Check />{gt('应用到这些字符')}</Button>
                      <Button type="button" variant="outline" size="sm" onClick={() => {
                        const chars = Array.from(batchChars).filter(ch => ch.trim())
                        if (!chars.length) { store.toast(gt('请输入字符')); return }
                        store.applyBatch(chars, false, specificCp)
                        store.toast(gt('已清除 ') + chars.length + gt(' 个字符'))
                      }}><Eraser />{gt('清除这些字符的调整')}</Button>
                    </div>
                  </div>
                )}
                <p className="hint">
                  {batchCount > 1
                    ? gt('正在批量编辑 ') + batchCount + gt(' 个字符；下方调整会同时应用到全部目标。')
                    : (specificCp ? gt('正在编辑字符「') + Array.from(specificChar)[0] + '」' : gt('先确定字符，再调整下方参数，最后点“应用”。'))}
                </p>
                <GlassFields id="specificFields" scope="specific" cp={specificCp} extraCps={extraCps} />
                <div className="inline-actions" style={{ marginTop: 12 }}>
                  <Button type="button" size="sm" onClick={() => { store.pushHistory(); store.saveLocal(); store.toast(gt('已应用')) }}><Check />{gt('应用')}</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => {
                    if (!allTargetCps.length) { store.toast(gt('请先输入字符')); return }
                    store.clearSpecificMany(allTargetCps)
                    store.toast(gt('已清除') + ' ' + allTargetCps.length + gt(' 个字符'))
                  }}><Eraser />{gt('清除所选字符')}</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => { store.centerQuotes(); store.toast(gt('引号已按数字样式居中')) }}><AlignCenter />{gt('引号按数字居中')}</Button>
                </div>
              </div>
            </section>

            <section className={'panel' + (mainTab === 'repair' ? ' active' : '')} id="panel-repair">
              <div className="tool-row">
                <Button type="button" variant="outline" size="sm" onClick={() => imageFileRef.current?.click()}><ImagePlus />{gt('导入图片')}</Button>
                <input ref={imageFileRef} type="file" accept="image/*,.svg" multiple hidden onChange={e => {
                  const files = Array.from(e.target.files ?? [])
                  if (files.length) void addRepairs(files)
                  e.target.value = ''
                }} />
                <Button type="button" variant="outline" size="sm" onClick={() => {
                  if (!state.originalFont) { store.toast(gt('请先导入字体')); return }
                  setDrawOpen(true)
                }}><PenLine />{gt('画板')}</Button>
                <Button type="button" size="sm" onClick={() => { setSymbolText(''); setSymbolMode({ kind: 'create' }) }}><Plus />{gt('新增符号')}</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => {
                  if (!state.repairs.length) { store.toast(gt('请先导入图片或符号')); return }
                  setQuickText('')
                  setQuickOpen(true)
                }}><WandSparkles />{gt('快速匹配')}</Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="ghost" size="icon-sm" className="hint-btn" aria-label={gt('修符帮助')}><CircleHelp /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem onSelect={() => setHelpOpen(true)}><CircleHelp />{gt('修符使用说明')}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => {
                      if (!state.repairs.length) { store.toast(gt('请先导入图片或符号')); return }
                      setQuickText(''); setQuickOpen(true)
                    }}><WandSparkles />{gt('快速匹配字符')}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <p className="hint">{gt('图片会转为黑白矢量轮廓写进字形；建议用黑白高对比图片。字形不会上传到任何服务器。')}</p>
              <div id="glyphList" className="glyph-list">
                {state.repairs.length === 0 && <div className="empty">{gt('还没有修符，先导入一张图片吧')}</div>}
                {state.repairs.map(repair => (
                  <div className="glyph-card" key={repair.id}>
                    <GlyphThumb commands={repair.commands} upm={repair.upm} />
                    <div className="glyph-info">
                      <label className="glyph-char-label">{gt('字符')}
                        <Input className="h-8 w-12 text-center" value={repair.char} maxLength={2} placeholder="—"
                          onChange={e => {
                            const ch = Array.from(e.target.value)[0]
                            if (ch) store.assignChar(repair.id, ch)
                          }} />
                      </label>
                      <span className="glyph-actions">
                        <Button type="button" size="sm" variant="outline" onClick={() => setEditorId(repair.id)}><Pencil />{gt('编辑')}</Button>
                        <Button type="button" size="sm" variant="destructive" onClick={() => store.removeRepair(repair.id)}><Trash2 />{gt('删除')}</Button>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className={'panel' + (mainTab === 'replace' ? ' active' : '')} id="panel-replace">
              <div className={'sub-panel' + (replaceTab === 'between' ? ' active' : '')} id="sub-between">
                <p className="hint">{gt('用替换字体里的字形，覆盖主字体中相同字符的图样。优先级：列表越靠前越高。')}</p>
                <div className="tool-row">
                  <Button type="button" variant="outline" size="sm" onClick={() => setFontManagerOpen(true)}><Library />{gt('导入 / 管理字体')}</Button>
                  <Button type="button" size="sm" onClick={() => execReplace()}><Replace />{gt('执行替换')}</Button>
                  <Button type="button" variant="outline" size="sm" onClick={downloadTarget}><FileDown />{gt('下载被替换字体')}</Button>
                </div>
                <div className="replace-status">{state.replaceTarget ? gt('被替换字体：') + state.replaceTarget.name : gt('未选择被替换字体（默认用主字体）')}</div>
                <div className="replace-status">{gt('替换字体（按优先级）：')}{state.replaceFonts.map(font => font.name).join(' → ') || gt('无')}</div>
              </div>
              <div className={'sub-panel' + (replaceTab === 'inner' ? ' active' : '')} id="sub-inner">
                <p className="hint">{gt('“左 → 右”表示左边字符改成右边字符的图样。按快照同时执行，可实现真正的循环互换。')}</p>
                <div className="tool-row">
                  <Select value={swapFont} onValueChange={v => setSwapFont(v || 'main')}>
                    <SelectTrigger className="w-44 h-8"><SelectValue placeholder={gt('操作字体')} /></SelectTrigger>
                    <SelectContent>
                      {swapOptions.map(opt => <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Button type="button" variant="outline" size="sm" onClick={() => { setSwapFrom(''); setSwapTo(''); setSwapQuickOpen(true) }}><WandSparkles />{gt('快速匹配')}</Button>
                </div>
                <div id="swapRows">
                  {state.swaps.map((row, index) => (
                    <div className="swap-row" key={index}>
                      <Input className="h-8 w-16 text-center" value={row.from} maxLength={2} placeholder={gt('左')}
                        onChange={e => store.updateSwapRow(index, { from: e.target.value })} />
                      <ArrowRight className="swap-arrow size-3.5" aria-hidden="true" />
                      <Input className="h-8 w-16 text-center" value={row.to} maxLength={2} placeholder={gt('右')}
                        onChange={e => store.updateSwapRow(index, { to: e.target.value })} />
                      <IconButton label={gt('删除互换行')} variant="ghost" onClick={() => store.removeSwapRow(index)}><X /></IconButton>
                    </div>
                  ))}
                  {!state.swaps.length && <div className="hint">{gt('还没有互换行，点「添加一行」开始。')}</div>}
                </div>
                <div className="inline-actions" style={{ marginTop: 10 }}>
                  <Button type="button" variant="outline" size="sm" onClick={() => store.addSwapRow()}><Plus />{gt('添加一行')}</Button>
                  <Button type="button" size="sm" onClick={() => execSwap(swapFont)}><ArrowLeftRight />{gt('执行互换')}</Button>
                  <Button type="button" variant="outline" size="sm" onClick={undo}><Undo2 />{gt('上一步')}</Button>
                  <Button type="button" variant="outline" size="sm" onClick={redo}><Redo2 />{gt('下一步')}</Button>
                </div>
              </div>
            </section>
            </div>
          </CardContent>
        </Card>
      </div>

      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{gt('使用帮助')}</DialogTitle>
            <DialogDescription>{gt('字造 · 本地字体编辑工坊')}</DialogDescription>
          </DialogHeader>
          <div className="mt-2 max-h-[60vh] space-y-5 overflow-y-auto pr-1 text-[13px] leading-relaxed">
            <section>
              <h3 className="mb-2 font-semibold">{gt('说明')}</h3>
              <p className="mb-3 text-muted-foreground">
                {gt('字造是一款在浏览器中运行的本地字体编辑工坊：所有编辑均在浏览器本地完成，字体与图片不会上传。基于 opentype.js · imagetracer.js · fonteditor-core · shadcn/ui 构建，支持字体调整、修符、替换与 TTF 导出。')}
              </p>
              <ul className="space-y-2 text-muted-foreground">
                <li><strong className="text-foreground">{gt('字体调整')}</strong>{gt('：全局调整作用于全部字符；指定字符只影响你选中的字或批量字符。未改动的项保持字体原样。')}</li>
                <li><strong className="text-foreground">{gt('字体修符')}</strong>{gt('：把黑白高对比图片或画板手绘转成矢量字形，再指定给它一个字符；也能新增字体里没有的符号。')}</li>
                <li><strong className="text-foreground">{gt('字体替换')}</strong>{gt('：字体间替换按列表优先级取用其他字体的字形；字体内互换按快照同时执行，可实现循环互换。')}</li>
                <li><strong className="text-foreground">{gt('导出字体')}</strong>{gt('：可修改字体内部名称，并按需导出 TTF、WOFF/WOFF2 网页字体、VF 可变字体、SFUI、TTC 合集或锁屏 TTC，用于 Web 与 iOS 系统字体替换。点击“检查字体”可在导出前扫描必要表、命名、字符映射与预览文字缺字，给出健康报告。')}</li>
              </ul>
            </section>
            <Separator />
            <section>
              <h3 className="mb-2 font-semibold">{gt('快速上手')}</h3>
              <ol className="list-decimal space-y-1.5 pl-5 text-muted-foreground">
                <li>{gt('导入 TTF / OTF 字体，在浮动对比窗中拖动中间分隔线，左右对比原字体与修改效果；拖动标题栏移动窗口、右下角手柄调整大小，状态栏的「预览窗口」开关可隐藏/显示。')}</li>
                <li>{gt('浮动窗标题栏可调整缩放与透明度、导出预览图片，也能最大化或最小化；缩放按钮在标题栏右侧。')}</li>
                <li>{gt('在「字体调整」里改全局参数，或切到「指定字符」只改某几个字。')}</li>
                <li>{gt('需要新图样时，到「字体修符」导入图片或用画板绘制，再指定字符。')}</li>
                <li>{gt('按需在「字体替换」中覆盖或互换字形。')}</li>
                <li>{gt('点顶栏「导出字体」，选好格式与文件名后保存成品；需要图片可在浮动窗标题栏点「导出预览图片」。')}</li>
              </ol>
            </section>
            <Separator />
            <section>
              <h3 className="mb-2 font-semibold">{gt('提示')}</h3>
              <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
                <li>{gt('配置可保存为 JSON 后再次载入，方便复用或接着编辑；如需连字体一起归档，用“保存项目”导出 .zizao.json（含字体与全部编辑、偏好），再用“打开项目”完整恢复。')}</li>
                <li>{gt('对比窗的缩放对原字体与修改后同步生效；预览文字、缩放和「显示边界」只影响查看，不会写进字体文件。')}</li>
                <li>{gt('顶栏图标可切换语言、配色（浅色 / 深色 / 跟随系统）、页面背景与更多工具；状态栏可编辑字体名称、设置预览文字、显示边界、撤销/重做、刷新预览、开关通知与预览窗口。')}</li>
                <li>{gt('想清空「字体调整」面板的全部参数，可点面板中的「重置调整参数」按钮；修符、替换与互换不受影响，并支持撤销恢复。')}</li>
                <li>{gt('语言、主题、背景、预览文字、显示边界 / 通知 / 预览窗口开关，以及浮动窗的位置、尺寸和透明度会保存在本机浏览器，刷新后保持；清除浏览器数据会重置。')}</li>
              </ul>
            </section>
            <Separator />
            <section>
              <h3 className="mb-2 font-semibold">{gt('快捷键')}</h3>
              <div className="shortcut-grid text-muted-foreground">
                <span><kbd>Ctrl/⌘</kbd> + <kbd>Z</kbd></span><span>{gt('撤销')}</span>
                <span><kbd>Ctrl/⌘</kbd> + <kbd>Y</kbd></span><span>{gt('重做')}</span>
                <span><kbd>Ctrl/⌘</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd></span><span>{gt('重做')}</span>
                <span><kbd>Ctrl/⌘</kbd> + <kbd>O</kbd></span><span>{gt('导入字体')}</span>
                <span><kbd>Ctrl/⌘</kbd> + <kbd>E</kbd></span><span>{gt('导出字体')}</span>
                <span><kbd>Ctrl/⌘</kbd> + <kbd>S</kbd></span><span>{gt('保存配置')}</span>
                <span><kbd>Alt</kbd> + <kbd>1</kbd> / <kbd>2</kbd> / <kbd>3</kbd></span><span>{gt('切换字体调整 / 修符 / 替换')}</span>
                <span><kbd>Ctrl/⌘</kbd> + <kbd>/</kbd></span><span>{gt('打开帮助')}</span>
              </div>
              <p className="hint mt-2">{gt('在输入框内输入时，撤销/重做与部分快捷键不会触发，以免影响编辑文字。')}</p>
            </section>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><RotateCcw className="reset-title-icon" />{gt('重置调整参数')}</DialogTitle>
            <DialogDescription>{gt('将清空「字体调整」面板的全部参数，恢复到初始状态。')}</DialogDescription>
          </DialogHeader>
          <ul className="reset-list mt-2 space-y-1.5 text-[13px] text-muted-foreground">
            <li><TriangleAlert aria-hidden="true" />{gt('清空：全局与指定字符调整、排除字符、批量标记、字体度量')}</li>
            <li><Info aria-hidden="true" />{gt('保留：修符、字体替换与互换、可变字体轴向值、已导入字体与界面偏好；本次操作可撤销')}</li>
          </ul>
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" size="sm" onClick={() => setResetOpen(false)}><X />{gt('取消')}</Button>
            <Button type="button" size="sm" onClick={() => {
              store.resetAdjustParams()
              setResetOpen(false)
              store.toast(gt('已重置调整参数，可用撤销恢复'))
            }}><RotateCcw />{gt('确认重置')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={licensesOpen} onOpenChange={setLicensesOpen}>
        <DialogContent className="sm:max-w-2xl license-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Scale className="license-title-icon" />{gt('开源许可与来源')}</DialogTitle>
            <DialogDescription>{gt('字造由以下开源项目构建。感谢各项目作者与社区的努力。')}</DialogDescription>
          </DialogHeader>
          <div className="license-scroll mt-2 max-h-[60vh] space-y-5 overflow-y-auto pr-1 text-[13px] leading-relaxed">
            {getLicenseGroups().map(group => (
              <section key={group.title} className={`license-group${group.tone ? ` license-group-${group.tone}` : ''}`}>
                <h3 className="license-group-title">
                  <span className="license-group-icon">{group.icon}</span>
                  {group.title}
                  <span className="license-group-count">{group.items.length}</span>
                </h3>
                <ul className="space-y-1.5">
                  {group.items.map(item => (
                    <li key={item.name} className={`license-item${item.tone ? ` license-item-${item.tone}` : ''}`}>
                      <div className="license-row">
                        <a href={item.url} target="_blank" rel="noreferrer" className="license-name">
                          {item.name}<ExternalLink aria-hidden="true" />
                        </a>
                        <span className="license-note">{item.note}</span>
                        {item.license && <span className={`license-tag${item.tone ? ` license-tag-${item.tone}` : ''}`}>{item.license}</span>}
                      </div>
                      {item.notice && <div className="license-notice"><Info aria-hidden="true" />{item.notice}</div>}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            <p className="license-footer"><Info aria-hidden="true" />{gt('以上均为各自作者的开源项目，按其对应许可证使用；完整条款请以各项目仓库为准。')}</p>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={searchOpen} onOpenChange={setSearchOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{gt('字符速查')}</DialogTitle>
            <DialogDescription>{gt('点击字符即可设为“指定字符”的目标。')}</DialogDescription>
          </DialogHeader>
          <div className="char-grid mt-4">
            {gt('的一是在不了有和人这中大为上个国我以要他时来用们生到作地于出就分对成会可主发年动同工也能下过子说产种面而方后多定行学法所民得经十三之进着等部度家电力里如水化高自二理起小物现实加量都两体制机当使点从业本去把性好应开它合还因由其些然前外天政四日那社义事平形相全表间样与关各重新线内数正心反你明看原又么利比或但质气第向道命此变条只没结解问意建月公无系军很情者最立代想已通并提直题党程展五果料象员革位入常文总次品式活设及管特件长求老头基资边流路级少图山统接知较将组见计别她手角期根论运农指几九区强放决西被干做必战先回则任取据处队南给色光门即保治北造百规热领七海口东导器压志世金增争济阶油思术极交受联什认六共权收证改清己美再采转更单风切打白教速花带安场身车例真务具万每目至达走积示议声报斗完类八离华名确才科张信马节话米整空元况今集温传土许步群广石记需段研界拉林律叫且究观越织装影算低持音众书布复容儿须际商非验连断深难近矿千周委素技备半办青省列习响约支般史感劳便团往酸历市克何除消构府称太准精值号率族维划选标写存候毛亲快效斯院查江型眼王按格养易置派层片始却专状育厂京识适属圆包火住调满县局照参红细引听该铁价严龙飞').split('').slice(0, 160).map(ch => (
              <button key={ch} type="button" className="char-cell" onClick={() => {
                setSpecificChar(ch)
                setMainTab('adjust')
                setAdjustTab('specific')
                setSearchOpen(false)
              }}>{ch}</button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={fontNameOpen} onOpenChange={setFontNameOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{gt('字体内部名称')}</DialogTitle>
            <DialogDescription>{gt('阅读软件、字体 App 中显示的名称，与下载文件名无关。')}</DialogDescription>
          </DialogHeader>
          <div className="mt-4 space-y-3">
            <label className="block text-xs">{gt('家族名')}
              <Input className="h-8 mt-1" value={fontMeta.family} onChange={e => setFontMeta(prev => ({ ...prev, family: e.target.value }))} />
            </label>
            <label className="block text-xs">{gt('样式名')}
              <Input className="h-8 mt-1" value={fontMeta.style} onChange={e => setFontMeta(prev => ({ ...prev, style: e.target.value }))} />
            </label>
          </div>
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" size="sm" onClick={() => setFontNameOpen(false)}><X />{gt('取消')}</Button>
            <Button type="button" size="sm" onClick={() => {
              store.setFontMeta(fontMeta.family.trim() || state.fontFamily, fontMeta.style.trim() || 'Regular')
              setFontNameOpen(false)
              store.toast(gt('字体名称已更新，导出时生效'))
            }}><Check />{gt('应用')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={exportOpen} onOpenChange={open => { if (!exporting) setExportOpen(open) }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{gt('导出字体')}</DialogTitle>
            <DialogDescription>{gt('选择要生成的格式。所有处理均在本机完成，字体不会上传。')}</DialogDescription>
          </DialogHeader>
          <div className="mt-4 space-y-4">
            <label className="block text-xs">{gt('导出格式')}
              <Select value={exportFormat} onValueChange={v => changeExportFormat(v as ExportFormat)}>
                <SelectTrigger className="h-9 mt-1"><SelectValue /></SelectTrigger>
                <SelectContent position="popper" sideOffset={4}>
                  {exportFormats.map(f => (
                    <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <p className="hint !mt-1">{exportFormats.find(f => f.value === exportFormat)?.hint}</p>

            <label className="block text-xs">{gt('文件名')}
              <div className="mt-1 flex items-center gap-2">
                <Input className="h-9 flex-1" value={exportName} spellCheck={false}
                  placeholder={gt('输入导出文件名')}
                  onChange={e => { setExportName(e.target.value); setExportNameEdited(true) }} />
                <span className="shrink-0 text-xs text-muted-foreground">{exportExtension(exportFormat)}</span>
              </div>
            </label>
            <p className="hint !mt-1">
              {gt('可自定义文件名，扩展名由所选格式自动添加。')}{exportFormat === 'clockttc' && gt('锁屏 TTC 通常需使用系统要求的文件名（SFUISoft / ADTTime）。')}
            </p>

            {exportFormat === 'vf' && (
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs">{gt('最细端（100–400）')}
                  <Input className="h-8 mt-1" type="number" min={100} max={400} value={vfMin}
                    onChange={e => setVfMin(Number(e.target.value))} />
                </label>
                <label className="block text-xs">{gt('最粗端（400–1000）')}
                  <Input className="h-8 mt-1" type="number" min={400} max={1000} value={vfMax}
                    onChange={e => setVfMax(Number(e.target.value))} />
                </label>
              </div>
            )}

            {exportFormat === 'clockttc' && (
              <label className="block text-xs">{gt('锁屏适用版本')}
                <Select value={clockVersion} onValueChange={v => changeClockVersion(v as 'ios15' | 'ios16')}>
                  <SelectTrigger className="h-9 mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent position="popper" sideOffset={4}>
                    <SelectItem value="ios15">iOS 15</SelectItem>
                    <SelectItem value="ios16">iOS 16</SelectItem>
                  </SelectContent>
                </Select>
              </label>
            )}

            {exportNote && <p className="hint">{exportNote}</p>}
            {['woff', 'woff2', 'sfui', 'ttc', 'clockttc', 'vf'].includes(exportFormat) && (
              <p className="hint">{gt('该格式由内置的本地字体引擎构建，首次使用需启动引擎，可能耗时数秒。')}</p>
            )}
            {checkResult && (
              <div className={'font-check-report' + (checkResult.ok ? ' ok' : ' bad')}>
                <div className="font-check-title">
                  {checkResult.ok ? <Check /> : <CircleHelp />}
                  {checkResult.ok ? gt('检查通过') : gt('发现问题')}
                  <span className="text-muted-foreground">
                    {checkResult.info.unitsPerEm !== undefined && 'UPM ' + checkResult.info.unitsPerEm}
                    {checkResult.info.glyphCount !== undefined && ' · ' + checkResult.info.glyphCount + gt(' 字形')}
                    {checkResult.info.cmapCount !== undefined && ' · ' + checkResult.info.cmapCount + gt(' 字符映射')}
                  </span>
                </div>
                {checkResult.errors.map((msg, i) => <div key={'e' + i} className="font-check-error">✕ {gt(msg.key, msg.vars)}</div>)}
                {checkResult.warnings.map((msg, i) => <div key={'w' + i} className="font-check-warn">! {gt(msg.key, msg.vars)}</div>)}
              </div>
            )}
          </div>
          <DialogFooter className="mt-4">
            <Button type="button" variant="ghost" size="sm" disabled={checking || exporting} onClick={() => void runCheck()}>
              {checking ? <LoaderCircle className="animate-spin" /> : <CircleHelp />}{gt('检查字体')}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={exporting} onClick={() => setExportOpen(false)}><X />{gt('取消')}</Button>
            <Button type="button" size="sm" disabled={exporting} onClick={() => void doExport()}>
              {exporting ? <LoaderCircle className="animate-spin" /> : <Download />}{exporting ? gt('导出中') : gt('导出')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={previewTextOpen} onOpenChange={setPreviewTextOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{gt('预览文字')}</DialogTitle>
            <DialogDescription>{gt('输入要预览的字符或句子，会同步显示在对比窗左右两侧。仅用于查看，不会写进字体文件。')}</DialogDescription>
          </DialogHeader>
          <div className="mt-4">
            <Textarea rows={4} className="resize-none" value={previewDraft}
              placeholder={gt('例如：我的爱 字体编辑 123')}
              onChange={e => setPreviewDraft(e.target.value)} />
            <p className="mt-2 text-xs text-muted-foreground">{gt('支持中文、英文、数字和符号；留空时对比窗不显示文字。')}</p>
          </div>
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" size="sm" onClick={() => setPreviewTextOpen(false)}><X />{gt('取消')}</Button>
            <Button type="button" size="sm" onClick={() => {
              store.setPreviewText(previewDraft)
              setPreviewTextOpen(false)
            }}><Check />{gt('应用')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={fontManagerOpen} onOpenChange={setFontManagerOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{gt('导入 / 管理字体')}</DialogTitle>
            <DialogDescription>{gt('用于“字体替换”：设定被替换字体与替换字体列表。')}</DialogDescription>
          </DialogHeader>
          <div className="tool-row mt-4">
            <Button type="button" variant="outline" size="sm" onClick={() => targetFontRef.current?.click()}><FolderOpen />{gt('选择被替换字体')}</Button>
            <input ref={targetFontRef} type="file" accept=".ttf,.otf" hidden onChange={e => {
              const file = e.target.files?.[0]
              if (file) void parseFontFile(file).then(asset => { store.setReplaceTarget(asset); store.toast(gt('已设置被替换字体')) }).catch(() => store.toast(gt('字体解析失败')))
              e.target.value = ''
            }} />
            <Button type="button" variant="outline" size="sm" onClick={() => sourceFontsRef.current?.click()}><Plus />{gt('添加替换字体')}</Button>
            <input ref={sourceFontsRef} type="file" accept=".ttf,.otf" multiple hidden onChange={e => {
              void Promise.all(Array.from(e.target.files ?? []).map(parseFontFile)).then(assets => {
                assets.forEach(asset => store.addReplaceFont(asset))
                store.toast(gt('已添加 ') + assets.length + gt(' 个替换字体'))
              }).catch(() => store.toast(gt('字体解析失败')))
              e.target.value = ''
            }} />
            <Button type="button" variant="outline" size="sm" onClick={() => store.useCurrentAsTarget()}><Type />{gt('用主字体作为被替换字体')}</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => store.useCurrentAsSource()}><Type />{gt('用主字体作为替换字体')}</Button>
          </div>
          <p className="hint mt-4">{gt('替换字体：')}{state.replaceFonts.map(font => font.name).join('、') || gt('无')}<br />{gt('被替换字体：')}{state.replaceTarget ? state.replaceTarget.name : gt('主字体')}</p>
        </DialogContent>
      </Dialog>

      <Dialog open={quickOpen} onOpenChange={setQuickOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{gt('快速匹配')}</DialogTitle>
            <DialogDescription>{gt('按顺序为修符列表指定字符，用空格或换行分隔。')}</DialogDescription>
          </DialogHeader>
          <Textarea className="mt-4" rows={4} placeholder={gt('例如在预览中用的字符：甲乙丙')} value={quickText} onChange={e => setQuickText(e.target.value)} />
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" size="sm" onClick={() => setQuickOpen(false)}><X />{gt('取消')}</Button>
            <Button type="button" size="sm" onClick={applyQuickMatch}><Check />{gt('应用')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={swapQuickOpen} onOpenChange={setSwapQuickOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{gt('字符互换快速匹配')}</DialogTitle>
            <DialogDescription>{gt('上下两行一一对应，例如上行 abc、下行 bca 表示 a→b、b→c、c→a。')}</DialogDescription>
          </DialogHeader>
          <div className="mt-4 space-y-3">
            <label className="block text-xs">{gt('要修改的字符')}<Textarea className="mt-1 w-full" rows={3} value={swapFrom} onChange={e => setSwapFrom(e.target.value)} /></label>
            <label className="block text-xs">{gt('换成哪个字符的图样')}<Textarea className="mt-1 w-full" rows={3} value={swapTo} onChange={e => setSwapTo(e.target.value)} /></label>
          </div>
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" size="sm" onClick={() => setSwapQuickOpen(false)}><X />{gt('取消')}</Button>
            <Button type="button" size="sm" onClick={() => {
              const from = Array.from(swapFrom)
              const to = Array.from(swapTo)
              if (from.length !== to.length || !from.length) { store.toast(gt('两行字符数量需一致且不为空')); return }
              store.setSwaps(from.map((ch, index) => ({ from: ch, to: to[index] })))
              setSwapQuickOpen(false)
              store.toast(gt('已生成 ') + from.length + gt(' 行互换'))
            }}><Check />{gt('生成互换行')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!symbolMode} onOpenChange={open => { if (!open) setSymbolMode(null) }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{gt('新增符号')}</DialogTitle>
            <DialogDescription>{gt('输入一个字符（可以是 emoji 或字体中不存在的字）。')}</DialogDescription>
          </DialogHeader>
          <Input className="mt-4" value={symbolText} maxLength={2} placeholder={gt('例如 ❅')} onChange={e => setSymbolText(e.target.value)} />
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" size="sm" onClick={() => setSymbolMode(null)}><X />{gt('取消')}</Button>
            <Button type="button" size="sm" onClick={confirmSymbol}><Check />{gt('确定')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <GlyphEditorDialog
        repair={editorRepair}
        onClose={() => setEditorId(null)}
        onConfirm={(commands: GlyphCommands) => {
          if (!editorRepair) return
          store.updateRepair(editorRepair.id, { commands })
          if (editorRepair.cp !== null) {
            store.setOverrides({
              ...state.overrides,
              [editorRepair.cp]: {
                commands,
                advanceWidth: editorRepair.advanceWidth,
                upm: editorRepair.upm,
              },
            })
          }
          store.toast(gt('字形已更新'))
        }}
      />

      <DrawDialog open={drawOpen} onClose={() => setDrawOpen(false)} onConfirm={dataURL => { void addDrawnRepair(dataURL) }} />

      <GlyphCompareDialog open={glyphCompareOpen} onOpenChange={setGlyphCompareOpen} initialChar={glyphCompareChar} />
      {isVF && <VFEditorDialog open={vfEditorOpen} onOpenChange={setVfEditorOpen} />}
    </TooltipProvider>
  )
}

function GlyphThumb({ commands, upm }: { commands: GlyphCommands; upm: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const engine = (window as unknown as {
      engine: { drawPath: (ctx: CanvasRenderingContext2D, path: unknown, color: string) => void; toPath: (commands: GlyphCommands) => unknown }
    }).engine
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const scale = 92 / (upm || 1000)
    ctx.setTransform(scale, 0, 0, -scale, 55, 55)
    engine.drawPath(ctx, engine.toPath(commands), '#111')
  }, [commands, upm])
  return <div className="glyph-thumb"><canvas ref={ref} width={110} height={110} /></div>
}
