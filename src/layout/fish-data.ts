import { useMemo, useSyncExternalStore } from "react"

const legacyWidth = 15
const legacyHeight = 8
export const pixelScale = 3
export const columns = legacyWidth * pixelScale
export const rows = legacyHeight * pixelScale

export function fitFish(pixels: string) {
  if (pixels.length !== legacyWidth * legacyHeight) return pixels
  let result = ""
  for (let i = 0; i < pixels.length; i += legacyWidth) {
    const row = pixels.slice(i, i + legacyWidth)
    result += Array.from(row, (cell) => cell.repeat(pixelScale))
      .join("")
      .repeat(pixelScale)
  }
  return result
}

export const blankFish = " ".repeat(columns * rows)
export const templateFish = fitFish(
  [
    "       #####",
    "##   ##     ##",
    "# # #         #",
    "#  #       #  #",
    "#  #          #",
    "# # #         #",
    "##   ##     ##",
    "       #####",
  ]
    .map((line) => line.padEnd(legacyWidth))
    .join(""),
)

export function pixelPath(lines: string[]) {
  let d = ""
  lines.forEach((row, y) => {
    for (let x = 0; x < row.length;) {
      if (row[x] !== "#") {
        x++
        continue
      }
      const start = x++
      while (row[x] === "#") x++
      d += "M" + start + " " + y + "h" + (x - start) + "v1H" + start + "Z"
    }
  })
  return d
}
export const fishPath = (pixels: string) =>
  pixelPath(Array.from({ length: rows }, (_, y) => pixels.slice(y * columns, (y + 1) * columns)))

// Interpolate samples so a fast pointer cannot leave holes in the stroke.
export function paint(pixels: string, start: number, end: number, ink: string) {
  const cells = pixels.split("")
  const x = start % columns,
    y = Math.floor(start / columns)
  const dx = (end % columns) - x,
    dy = Math.floor(end / columns) - y
  const steps = Math.max(1, Math.abs(dx), Math.abs(dy))
  for (let i = 0; i <= steps; i++) {
    cells[Math.round(y + (dy * i) / steps) * columns + Math.round(x + (dx * i) / steps)] = ink
  }
  return cells.join("")
}

export type CustomFish = { id: string; pixels: string }
const key = "sharks.aquarium.fish.v1"
export function readFish(raw: string | null): CustomFish[] {
  if (!raw) return []
  try {
    const data = JSON.parse(raw)
    if (!Array.isArray(data)) return []
    const seen = new Set<string>()
    return data.filter((item) => {
      if (
        typeof item?.id !== "string" ||
        !item.id ||
        seen.has(item.id) ||
        typeof item.pixels !== "string" ||
        (item.pixels.length !== blankFish.length && item.pixels.length !== legacyWidth * legacyHeight) ||
        !item.pixels.includes("#") ||
        /[^ #]/.test(item.pixels)
      )
        return false
      item.pixels = fitFish(item.pixels)
      seen.add(item.id)
      return true
    })
  } catch {
    return []
  }
}
function subscribe(key: string, notify: () => void) {
  const changed = (event: StorageEvent) => {
    if (!event.key || event.key === key) notify()
  }
  window.addEventListener("storage", changed)
  window.addEventListener(key, notify)
  return () => {
    window.removeEventListener("storage", changed)
    window.removeEventListener(key, notify)
  }
}
const visibilityKey = "sharks.aquarium.visible.v1"
const watchVisibility = (notify: () => void) => subscribe(visibilityKey, notify)
const visible = () => localStorage.getItem(visibilityKey) !== "false"
export function useAquariumVisible() {
  return useSyncExternalStore(watchVisibility, visible)
}
export function setAquariumVisible(enabled: boolean) {
  if (enabled) localStorage.removeItem(visibilityKey)
  else localStorage.setItem(visibilityKey, "false")
  window.dispatchEvent(new Event(visibilityKey))
}

const watchFish = (notify: () => void) => subscribe(key, notify)
const snapshot = () => localStorage.getItem(key)
export function useFish() {
  const raw = useSyncExternalStore(watchFish, snapshot)
  return useMemo(() => readFish(raw), [raw])
}
export function saveFish(list: CustomFish[]) {
  if (list.length) localStorage.setItem(key, JSON.stringify(list))
  else localStorage.removeItem(key)
  window.dispatchEvent(new Event(key))
}
