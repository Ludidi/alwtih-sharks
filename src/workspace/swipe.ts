export const sharkShapes = ["white", "hammerhead", "whale"] as const
export type SharkShape = (typeof sharkShapes)[number]
export function sharkPreference(value: string | null): SharkShape {
  return sharkShapes.find((shape) => shape === value) ?? "white"
}

export type SwipeMode = "two" | "alt" | "off"

export function swipePreference(value: string | null, legacy: string | null): SwipeMode {
  if (value === "two" || value === "alt" || value === "off") return value
  return legacy === "false" ? "off" : "alt"
}

export function swipeTarget(
  panes: readonly string[],
  count: number,
  region: string,
  direction: number,
  trailing: boolean,
) {
  const pages = ["leading", panes[0], ...panes.slice(count)]
  if (trailing) pages.push("trailing")
  const index = panes.slice(0, count).includes(region) ? 1 : pages.indexOf(region)
  return index < 0 ? undefined : pages[index + direction]
}

export const defaultDistances = { appear: 16, switchAt: 120 }
export type SwipeDistances = typeof defaultDistances
export const minBuffer = 16
export const maxAppear = 80
export const maxSwitch = 200

export function readDistances(raw: string | null): SwipeDistances {
  if (!raw) return defaultDistances
  try {
    const { appear, switchAt } = JSON.parse(raw)
    if (
      Number.isInteger(appear) &&
      appear >= 4 &&
      appear <= maxAppear &&
      Number.isInteger(switchAt) &&
      switchAt >= appear + minBuffer &&
      switchAt <= maxSwitch
    )
      return { appear, switchAt }
  } catch {}
  return defaultDistances
}

export function swipeProgress(distance: number, { appear, switchAt }: SwipeDistances) {
  return Math.max(0, Math.min(1, (Math.abs(distance) - appear) / (switchAt - appear)))
}

// WebView2 and devices without native phases expose only a stream of wheel events.
export const swipeIdle = 140
export type SwipePhase = "begin" | "end" | "cancel" | "idle"
type Sample = Pick<
  WheelEvent,
  "deltaX" | "deltaY" | "deltaMode" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey"
>

export function swipeGesture(mode: SwipeMode, limits = defaultDistances) {
  let owner: "pending" | "content" | "canvas" = "pending"
  let distance = 0
  let vertical = 0
  let direction = 0
  function reset() {
    owner = "pending"
    distance = vertical = direction = 0
  }
  function reject() {
    owner = "content"
    return null
  }
  function move(e: Sample, contentScrolls: () => boolean) {
    if (owner === "content") return null
    if (
      mode === "off" ||
      e.deltaMode !== 0 ||
      e.shiftKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey !== (mode === "alt")
    )
      return reject()
    if (owner === "pending" && mode === "two" && contentScrolls()) return reject()
    distance += e.deltaX
    vertical += Math.abs(e.deltaY)
    const horizontal = Math.abs(distance)
    // Accumulate small first samples before locking the axis. Keep a vertical
    // gesture in its original scrollable even if its momentum drifts sideways.
    if (owner === "pending") {
      if (horizontal < 3 && vertical < 3) return null
      if (horizontal < 2.5 * vertical) return reject()
      direction = Math.sign(distance)
      owner = "canvas"
    }
    if (vertical > Math.max(8, horizontal / 2)) return reject()
    // Reversing retreats the current preview, never starts a second navigation.
    const travel = Math.max(0, direction * distance)
    return { direction, travel, progress: swipeProgress(travel, limits), armed: travel >= limits.switchAt }
  }
  function release() {
    const step = owner === "canvas" && distance * direction >= limits.switchAt ? direction : 0
    reset()
    return step
  }
  return { move, release, reset, reject }
}

export type Level = "floor" | "workspace" | "overview"

// Vertical navigation follows wheel direction: negative up, positive down.
export function verticalTarget(level: Level, direction: number): Level | undefined {
  if (direction < 0) return level === "overview" ? "workspace" : level === "workspace" ? "floor" : undefined
  if (direction > 0) return level === "floor" ? "workspace" : level === "workspace" ? "overview" : undefined
}

export function verticalSwipe(e: Sample) {
  return (
    e.altKey &&
    !e.ctrlKey &&
    !e.shiftKey &&
    !e.metaKey &&
    e.deltaMode === 0 &&
    Math.abs(e.deltaY) > 2.5 * Math.abs(e.deltaX)
  )
}
