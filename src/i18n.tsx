import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { dictionaries, type Locale } from '@/locales'

const STORAGE_KEY = 'zizao_locale_v1'

/** 跟随系统语言：中文/日文命中对应语言，其余（含英文）统一用英文；读取失败回退中文。 */
function detectSystemLocale(): Locale {
  try {
    const raw = (navigator.language || '').toLowerCase()
    if (raw.startsWith('zh')) return 'zh'
    if (raw.startsWith('ja')) return 'ja'
    return 'en'
  } catch {
    return 'zh'
  }
}

function readStoredLocale(): Locale | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === 'zh' || raw === 'en' || raw === 'ja') return raw
  } catch { /* 忽略存储异常 */ }
  return null
}

/**
 * 翻译函数。中文即 key，直接返回；en/ja 查字典；缺失回退中文 key。
 * vars 支持 {name} 占位替换，用于带变量的句子。
 */
function translate(locale: Locale, key: string, vars?: Record<string, string | number>): string {
  let text = locale === 'zh' ? key : (dictionaries[locale][key] ?? key)
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.replaceAll(`{${name}}`, String(value))
    }
  }
  return text
}

type I18nValue = {
  locale: Locale
  setLocale: (locale: Locale) => void
  t: (key: string, vars?: Record<string, string | number>) => string
}

const I18nContext = createContext<I18nValue | null>(null)

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => readStoredLocale() ?? detectSystemLocale())

  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : locale === 'ja' ? 'ja' : 'en'
  }, [locale])

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next)
    setGlobalLocale(next)
    try { localStorage.setItem(STORAGE_KEY, next) } catch { /* 忽略存储异常 */ }
  }, [])

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars),
    [locale],
  )

  const value = useMemo<I18nValue>(() => ({ locale, setLocale, t }), [locale, setLocale, t])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

/** 组件内取翻译函数。语言切换会触发重渲染，所有 t() 调用即时更新。 */
export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error('useI18n must be used within I18nProvider')
  return ctx
}

/** 非 React 上下文（如 store/toast 回调）也可读取当前语言与翻译。 */
let currentLocale: Locale = readStoredLocale() ?? detectSystemLocale()
export function setGlobalLocale(locale: Locale) { currentLocale = locale }
export function gt(key: string, vars?: Record<string, string | number>): string {
  return translate(currentLocale, key, vars)
}
