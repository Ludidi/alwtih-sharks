import { useMemo, useSyncExternalStore } from "react"
import type { FileIconThemeId } from "@alwith/module-file-tree"

const key = "didi.editor.v1"
export const iconThemes: FileIconThemeId[] = [
  "vscode-icons",
  "catppuccin-latte",
  "catppuccin-mocha",
  "material-icon-theme",
]
const defaults = {
  fontSize: 13,
  fontLigatures: false,
  wordWrap: false,
  minimap: true,
  lineNumbers: true,
  whitespace: false,
  iconTheme: iconThemes[0],
}
export const clampSize = (size: number) => Math.min(48, Math.max(8, Math.round(size)))
export function readEditorPreferences(raw: string | null) {
  const next = { ...defaults }
  try {
    const data = JSON.parse(raw ?? "null")
    if (!data) return next
    if (Number.isFinite(data.fontSize)) next.fontSize = clampSize(data.fontSize)
    if (iconThemes.includes(data.iconTheme)) next.iconTheme = data.iconTheme
    for (const k of ["fontLigatures", "wordWrap", "minimap", "lineNumbers", "whitespace"] as const) {
      if (typeof data[k] === "boolean") next[k] = data[k]
    }
  } catch {
    return next
  }
  return next
}
export type EditorPreferences = typeof defaults
function subscribe(fn: () => void) {
  window.addEventListener("storage", fn)
  window.addEventListener(key, fn)
  return () => {
    window.removeEventListener("storage", fn)
    window.removeEventListener(key, fn)
  }
}
const snapshot = () => localStorage.getItem(key)
export function useEditorPreferences() {
  const raw = useSyncExternalStore(subscribe, snapshot)
  return useMemo(() => readEditorPreferences(raw), [raw])
}
export function saveEditorPreferences(update: Partial<EditorPreferences>) {
  localStorage.setItem(key, JSON.stringify({ ...readEditorPreferences(snapshot()), ...update }))
  window.dispatchEvent(new Event(key))
}
