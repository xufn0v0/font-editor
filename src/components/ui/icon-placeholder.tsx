import * as React from 'react'
import * as Icons from 'lucide-react'

type IconProps = {
  lucide?: string
  tabler?: string
  hugeicons?: string
  phosphor?: string
  remixicon?: string
} & Omit<React.ComponentProps<typeof Icons.CheckIcon>, 'lucide' | 'tabler' | 'hugeicons' | 'phosphor' | 'remixicon'>

/** 官方 registry 组件里的图标占位符：这里统一用 lucide 图标实现。 */
export function IconPlaceholder({ lucide, className, ...props }: IconProps) {
  const Glyph = (lucide && (Icons as unknown as Record<string, React.ElementType>)[lucide]) || Icons.CircleIcon
  return <Glyph className={className} aria-hidden="true" {...props} />
}
