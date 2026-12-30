# 字造 · 字体编辑工坊 / ZiZao Font Studio

> 在浏览器里本地编辑字体：调整字形、修符造字、字符替换，导出 TTF / WOFF / WOFF2 / VF / SFUI / TTC。字体与图片全程不上传。
> A local font editor that runs entirely in your browser: adjust glyphs, create glyphs from images, replace glyphs, and export TTF / WOFF / WOFF2 / VF / SFUI / TTC. Fonts and images are never uploaded.

**项目主页 / Repository**：https://github.com/xufn0v0/font-editor

---

## 功能 / Features

| 功能 / Feature | 说明 / Description |
| --- | --- |
| **字体调整 / Font Adjust** | 全局或按指定字符调整字号、字宽、字距、字重、斜体、偏移、颜色等；未改动的项保持原样。<br>Global or per-character control over size, width, spacing, weight, italic, offsets and color; untouched items stay unchanged. |
| **字体修符 / Glyph Repair** | 把高对比黑白图片或画板手绘转成矢量字形，指定给字符；也可新增字体中不存在的符号。<br>Convert high-contrast images or canvas drawings into vector glyphs, assign them to characters, or add new symbols. |
| **字体替换 / Font Replace** | 字体间按优先级用其他字体字形覆盖；字体内按快照同时执行循环互换。<br>Override glyphs with other fonts by priority, or perform cyclic swaps within a font from a snapshot. |
| **浮动对比窗 / Floating Preview** | 拖动中线对比原字体与修改效果；可拖动、缩放、调整大小、改透明度，并可导出对比图。<br>Drag the divider to compare before/after; movable, zoomable, resizable, adjustable opacity, exportable as PNG. |
| **导出 / Export** | TTF、WOFF / WOFF2 网页字体、VF 可变字体、SFUI、TTC 合集、锁屏 TTC（用于 iOS 系统字体替换）；名称可自定义。导出前可用「检查字体」扫描表结构、命名、字符映射与缺字。<br>TTF, WOFF / WOFF2 web fonts, variable VF, SFUI, TTC collection and Lock Screen TTC for iOS font replacement; customizable file name. Scan tables, naming, cmap and missing glyphs with **Check Font** before export. |
| **项目文件 / Project** | 「保存项目」导出 `.zizao.json`（含字体与全部编辑、偏好），「打开项目」一键完整恢复；编辑配置也可单独存为 JSON。<br>Save a `.zizao.json` project (font + all edits + preferences) and restore it in one step; editing config can also be saved as JSON separately. |
| **字体度量与批量 / Metrics & Batch** | 编辑字体度量（ascender / descender 等）；按字符或批量对多个字符同时应用调整；导入可变字体后可编辑轴向端点。<br>Edit font metrics (ascender / descender, etc.), apply adjustments to many characters at once, and edit axis endpoints when a variable font is loaded. |
| **快捷键 / Shortcuts** | 撤销 / 重做、导入 / 导出、保存配置、切换模块、打开帮助等，详见应用内「帮助」。<br>Undo / redo, import / export, save config, switch modules and open help; see the in-app **Help** dialog. |
| **配置 / Config** | 编辑配置可保存为 JSON 并再次载入；「字体调整 → 重置调整参数」一键清空该面板的参数（含全局/指定字符调整、排除、度量；不影响修符与替换，支持撤销）；主题、背景、语言等偏好本地持久化。<br>Save/load editing config as JSON; **Reset Adjust Parameters** in the Font Adjust panel clears that panel's parameters (global/per-character adjustments, exclusions, metrics; glyph repair and replacement unaffected, undoable); theme, background and language preferences persist locally. |
| **三语界面 / i18n** | 简体中文 / English / 日本語，默认跟随系统语言（中文兜底），可在顶栏切换。<br>Simplified Chinese / English / Japanese, follows system language by default (Chinese fallback), switchable in the top bar. |

## 快速上手 / Quick Start

1. **导入字体 / Import**：点顶栏「导入字体」载入 TTF / OTF。<br>Click **Import Font** in the top bar to load a TTF / OTF file.
2. **预览 / Preview**：在浮动对比窗拖动中间分隔线查看修改前后；状态栏「预览窗口」开关可隐藏/显示，标题栏可拖动、右下角可调整大小。<br>Drag the divider in the floating window; use the **Preview Window** switch in the status bar to show/hide it, drag the title bar to move, resize from the bottom-right corner.
3. **调整 / Adjust**：在「字体调整」改全局参数，或切到「指定字符」只改某几个字。<br>Change global parameters in **Font Adjust**, or switch to **Specific Characters** for individual glyphs.
4. **修符 / Repair**：需要新图样时，在「字体修符」导入图片或用画板绘制，再指定字符。<br>For new shapes, import an image or draw on the canvas in **Glyph Repair**, then assign a character.
5. **替换 / Replace**：按需在「字体替换」中覆盖或互换字形。<br>Override or swap glyphs in **Font Replace** as needed.
6. **检查与导出 / Check & Export**（可选）：导出前点「检查字体」查看健康报告；再点顶栏「导出字体」，选好格式（TTF / WOFF / WOFF2 / VF / SFUI / TTC）与文件名后保存。<br>Optionally run **Check Font** for a health report, then click **Export Font**, choose a format (TTF / WOFF / WOFF2 / VF / SFUI / TTC) and file name, then save.
7. **归档 / Archive**：用「保存项目」把字体与编辑一起存成 `.zizao.json`，下次用「打开项目」继续。<br>Use **Save Project** to archive the font and edits into `.zizao.json`, then **Open Project** to resume.

## 技术栈 / Tech Stack

- **界面 / UI**：React 19 + TypeScript + Vite + Tailwind CSS 4 + shadcn/ui（Radix）+ lucide-react + Sonner。
- **字体引擎 / Font engine**：`fonteditor-core`、`opentype.js`、`imagetracer.js`、`clipper.js`、Paper.js —— 字形读写、图片矢量化、轮廓 offset（字重加粗/减细）。
- **Apple 格式 / Apple formats**：离线 Pyodide + fontTools（内置本地 payload）构建 VF / SFUI / TTC；名册仅含结构信息，不含原版字形。<br>Offline Pyodide + fontTools (bundled payload) build VF / SFUI / TTC; rosters contain structure only, no original glyphs.
- **状态 / State**：单一 React 状态源（`store.ts`），localStorage 持久化。

## 开发 / Development

```bash
npm install       # 安装依赖 / install dependencies
npm run dev       # 开发服务器 / dev server
npm run build     # 类型检查 + 生产构建 / typecheck + production build
npm run preview   # 预览构建产物 / preview the build
npm run lint      # 代码检查 / lint
```

## 隐私 / Privacy

所有编辑、字体解析与导出都在浏览器本地完成，不依赖任何服务端；字体、图片与配置不会上传到任何服务器。Apple 格式编译使用随项目分发的离线运行时，首次使用需启动引擎，可能耗时数秒。

All editing, font parsing and export happen locally in the browser with no backend; fonts, images and config are never uploaded. Apple format compilation uses a bundled offline runtime; the engine starts on first use and may take a few seconds.

## 开源致谢与许可 / Credits & License

本项目为开源项目，源码与构建说明见 https://github.com/xufn0v0/font-editor。应用内「更多 → 开源许可与来源」列出了完整依赖清单。<br>This project is open source; source and build instructions are at https://github.com/xufn0v0/font-editor. The full dependency list is available in-app under **More → Open Source Licenses & Credits**.

主要依赖：opentype.js、fonteditor-core、imagetracer.js、Paper.js、Clipper（MIT / Boost-1.0）；Pyodide、fontTools、Brotli（MPL-2.0 / MIT）；React、Radix UI、Tailwind CSS、Lucide、Sonner、Vite、TypeScript。<br>Key dependencies: opentype.js, fonteditor-core, imagetracer.js, Paper.js, Clipper (MIT / Boost-1.0); Pyodide, fontTools, Brotli (MPL-2.0 / MIT); React, Radix UI, Tailwind CSS, Lucide, Sonner, Vite, TypeScript.

**加粗 / 剪细算法**移植自「字体工坊 V6」（作者无异，PolyForm Noncommercial 1.0.0，个人免费、禁止倒卖），来源：https://github.com/satakeaya63-source/font-editor。原作者要求保留的声明如下（按原样保留，不随界面语言翻译）：<br>The **bold / thin algorithm** is adapted from 字体工坊 V6 by 无异 (PolyForm Noncommercial 1.0.0; free for personal use, resale prohibited), at https://github.com/satakeaya63-source/font-editor. The original author's required notice is preserved verbatim:

> Required Notice: Copyright 无异（小红书号 49686051226）

项目仅供个人学习与本地使用。字体文件与系统字体结构版权归各自权利人所有，请遵守相应字体授权。<br>For personal study and local use only. Font files and system font structures remain the property of their respective rights holders; please comply with the respective font licenses.
