import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { store } from './store'
import { I18nProvider } from './i18n'

// 只加载字体引擎与工具；界面和状态全部由 React 接管。
const scripts = [
  '/js/vendor/opentype.js',
  '/js/vendor/imagetracer.js',
  '/js/vendor/fonteditor-core.js',
  '/js/vendor/clipper.js',
  '/js/state.js',
  '/js/font-engine.js',
  '/js/apple-formats.js',
]

function loadScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    const el = document.createElement('script')
    el.src = src
    el.onload = () => resolve()
    el.onerror = () => reject(new Error(`Failed to load ${src}`))
    document.head.appendChild(el)
  })
}

void (async () => {
  for (const src of scripts) {
    try {
      await loadScript(src)
    } catch (error) {
      console.error(error)
      return
    }
  }
  store.init()
  createRoot(document.getElementById('root')!).render(
    <I18nProvider><App /></I18nProvider>,
  )
})()
