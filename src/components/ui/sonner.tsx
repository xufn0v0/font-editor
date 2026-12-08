"use client"

import { Toaster as Sonner, toast, type ToasterProps } from "sonner"

/** 简化版 Toaster：主题跟随应用的 data-theme，不依赖 next-themes。 */
const Toaster = ({ ...props }: ToasterProps) => {
  const resolved = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark'
    ? 'dark'
    : 'light'

  return (
    <Sonner
      theme={resolved}
      className="toaster group"
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster, toast }
