import { useSyncExternalStore } from 'react'
import { store, type EditorState, type ThemeInfo } from './store'

export function useEditorState(): EditorState {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState)
}

/** 只订阅主题切片：切换配色时不重渲染整个工作区。 */
export function useTheme(): ThemeInfo {
  return useSyncExternalStore(store.subscribeTheme, store.getThemeSnapshot, store.getThemeSnapshot)
}
