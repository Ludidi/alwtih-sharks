import { useSyncExternalStore } from "react"
import { useTheme } from "../theme"
import { report } from "./shared"

export const palettes = {
  light: {
    name: "明亮",
    title: "Light",
    bg: "#ffffff",
    fg: "#24292f",
    muted: "#626d79",
    accent: "#0969da",
    dark: false,
    ansi: ["#24292f", "#cf222e", "#116329", "#875700", "#0550ae", "#8250df", "#1b707c", "#656d76"],
  },
  dark: {
    name: "深色",
    title: "Dark",
    bg: "#17181b",
    fg: "#e5e7eb",
    muted: "#adb4bf",
    accent: "#92c5ff",
    dark: true,
    ansi: ["#69717e", "#ff8587", "#80d992", "#ffcf73", "#92c5ff", "#d5abff", "#62d6ed", "#f1f1f1"],
  },
  midnight: {
    name: "午夜蓝",
    title: "Midnight",
    bg: "#101b30",
    fg: "#d4e2ff",
    muted: "#95abcd",
    accent: "#86c4ff",
    dark: true,
    ansi: ["#768bad", "#ff8d9e", "#87e5ba", "#ffd58a", "#86c4ff", "#cdabff", "#77dde3", "#d4e2ff"],
  },
  forest: {
    name: "松林",
    title: "Forest",
    bg: "#10241f",
    fg: "#d9efe2",
    muted: "#95b8a9",
    accent: "#87e1b9",
    dark: true,
    ansi: ["#82958d", "#ff968a", "#87e1b9", "#e7c886", "#90cdee", "#daa6ed", "#78dace", "#e3f2ea"],
  },
  plum: {
    name: "暮紫",
    title: "Plum",
    bg: "#241c33",
    fg: "#f2e7fc",
    muted: "#b6a4ca",
    accent: "#cfacff",
    dark: true,
    ansi: ["#9282ae", "#ff87ac", "#99deaf", "#f8d992", "#b3b7ff", "#dfadff", "#96e4ec", "#efe6ff"],
  },
  paper: {
    name: "暖纸",
    title: "Paper",
    bg: "#faf3e3",
    fg: "#423b32",
    muted: "#76644b",
    accent: "#a24511",
    dark: false,
    ansi: ["#423b32", "#a32c26", "#367034", "#845800", "#21588c", "#884176", "#076569", "#736855"],
  },
} as const
export type ThemeId = "auto" | keyof typeof palettes
export const themeIds: ThemeId[] = ["auto", "light", "dark", "midnight", "forest", "plum", "paper"]
const storageKey = "didi.terminal.theme.v1"
const changeEvent = "didi-terminal-theme"
function current(): ThemeId {
  const saved = localStorage.getItem(storageKey)
  return themeIds.find((id) => id === saved) ?? "auto"
}
function subscribe(callback: () => void) {
  window.addEventListener("storage", callback)
  window.addEventListener(changeEvent, callback)
  return () => {
    window.removeEventListener("storage", callback)
    window.removeEventListener(changeEvent, callback)
  }
}
export function setTerminalTheme(id: ThemeId) {
  try {
    localStorage.setItem(storageKey, id)
    window.dispatchEvent(new Event(changeEvent))
  } catch (e) {
    report(e)
  }
}
export function useTerminalTheme() {
  const active = useSyncExternalStore(subscribe, current)
  const app = useTheme()
  const resolved = active === "auto" ? app : active
  return { active, app, resolved, palette: palettes[resolved] }
}
