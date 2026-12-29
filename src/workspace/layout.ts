export const panels = ["chat", "files", "terminal", "browser", "device"] as const
export type Panel = (typeof panels)[number]
export type Layout = {
  panes: Panel[]
  solo?: boolean
  ratio?: number
  // The last split belongs to the session, including while its panels are apart.
  previousPair?: [Panel, Panel]
  chatRight?: boolean
}
export const layoutKey = "didi.workspace.default.v1"

export function readLayout(value: string | null): Panel[] {
  try {
    const rows = JSON.parse(value ?? "null")
    if (
      Array.isArray(rows) &&
      rows.length > 0 &&
      rows.length <= 2 &&
      new Set(rows).size === rows.length &&
      rows.every((x) => panels.includes(x))
    )
      return rows
  } catch {}
  return ["chat"]
}
// The first one or two entries share page one. Every remaining entry owns a page.
export const minimum = (p: Panel) => (p === "files" ? 400 : 320)

export function firstCount({ panes, solo }: Layout, budget = Infinity) {
  return !solo && panes.length > 1 && budget >= minimum(panes[0]) + minimum(panes[1]) ? 2 : 1
}

export function paneWidth(layout: Layout, panel: Panel, budget: number, viewport: number) {
  const i = layout.panes.indexOf(panel)
  if (i !== 0) return viewport
  if (firstCount(layout, budget) === 1) return budget
  return Math.max(
    minimum(panel),
    Math.min(budget - minimum(layout.panes[1]), Math.round(budget * (layout.ratio ?? 0.5))),
  )
}

export function chatOnRight(layout: Layout) {
  if (firstCount(layout) === 2 && layout.panes.slice(0, 2).includes("chat")) return layout.panes[1] === "chat"
  return layout.chatRight ?? false
}

function rememberPair(layout: Layout): Layout {
  if (firstCount(layout) !== 2) return layout
  const [left, right] = layout.panes
  return { ...layout, previousPair: [left, right], chatRight: chatOnRight(layout) }
}

export function openPanel(
  layout: Layout,
  id: Panel,
  chatRight = chatOnRight(layout),
  budget = Infinity,
): Layout {
  if (layout.panes.includes(id)) return layout
  // A split that is temporarily too wide still owns both slots.
  if (firstCount(layout) === 2) return { ...layout, panes: [...layout.panes, id] }
  if (budget < minimum(layout.panes[0]) + minimum(id))
    return { ...layout, panes: [...layout.panes, id], solo: true }
  const [first, ...tail] = layout.panes
  const last = layout.previousPair
  const samePair = last?.includes(first) && last.includes(id)
  const before = samePair
    ? last?.[0] === id
    : (first === "chat" && chatRight) || (id === "chat" && !chatRight)
  return {
    panes: [...(before ? [id, first] : [first, id]), ...tail],
    chatRight,
    ratio: samePair ? layout.ratio : undefined,
  }
}

export function closePanel(layout: Layout, id: Panel): Layout {
  if (!layout.panes.includes(id)) return layout
  const panes = layout.panes.filter((p) => p !== id)
  if (!panes.length) return { panes: ["chat"] }
  if (layout.panes.indexOf(id) >= firstCount(layout)) return { ...layout, panes }
  return { ...rememberPair(layout), panes, solo: true }
}

// Keep the page number if a successor exists, otherwise return to the previous page.
export function closeDestination(layout: Layout, panel: Panel, next: Layout): Panel {
  const index = layout.panes.indexOf(panel)
  if (index < firstCount(layout)) return next.panes[0]
  return next.panes[Math.min(index, next.panes.length - 1)]
}

export function exchange(layout: Layout, a: Panel, b: Panel): Layout {
  if (a === b || !layout.panes.includes(a) || !layout.panes.includes(b)) return layout
  return { ...rememberPair(layout), panes: layout.panes.map((p) => (p === a ? b : p === b ? a : p)) }
}

export function expand(layout: Layout, panel: Panel): Layout {
  if (firstCount(layout) !== 2 || !layout.panes.slice(0, 2).includes(panel)) return layout
  const [left, right, ...rest] = layout.panes
  return { ...rememberPair(layout), panes: [panel === left ? right : left, panel, ...rest], solo: true }
}

export function restore(layout: Layout, panel: Panel, chatRight: boolean, target?: Panel): Layout {
  const count = firstCount(layout)
  if (layout.panes.indexOf(panel) < count) return layout
  if (count === 2)
    return target && layout.panes.slice(0, 2).includes(target) ? exchange(layout, panel, target) : layout
  return openPanel(closePanel(layout, panel), panel, chatRight)
}

export function dividerCursor(layout: Layout, budget: number) {
  const [left, right] = layout.panes
  const width = paneWidth(layout, left, budget, budget)
  // At an exact fit the rightward transfer gesture is still available.
  if (budget <= minimum(left) + minimum(right)) return "e-resize"
  if (width <= minimum(left)) return "e-resize"
  if (budget - width <= minimum(right)) return "w-resize"
  return "ew-resize"
}

export function dividerPosition(layout: Layout, budget: number, x: number) {
  const rightMin = minimum(layout.panes[1])
  const limit = budget - rightMin
  const threshold = 100
  const buffer = 8
  const past = Math.max(0, x - limit)
  return {
    ratio: Math.max(minimum(layout.panes[0]), Math.min(limit, x)) / budget,
    progress: Math.min(1, Math.max(0, (past - buffer) / (threshold - buffer))),
    commit: past >= threshold,
  }
}

export type DropZone = "left" | "right" | "swap"

export function canExchange(layout: Layout, from: Panel, to: Panel, budget: number) {
  const next = exchange(layout, from, to)
  return next !== layout && firstCount(next, budget) === firstCount(layout, budget)
}

export function canJoin(layout: Layout, from: Panel, to: Panel, budget: number) {
  return (
    firstCount(layout, budget) === 1 &&
    layout.panes[0] === to &&
    layout.panes.indexOf(from) > 0 &&
    minimum(from) + minimum(to) <= budget
  )
}

// Keep the middle of a full page available for swapping whole pages.
export function dropZone(layout: Layout, from: Panel, to: Panel, budget: number, x: number): DropZone | null {
  if (canJoin(layout, from, to, budget)) {
    if (x < 1 / 3) return "left"
    if (x > 2 / 3) return "right"
  }
  return canExchange(layout, from, to, budget) ? "swap" : null
}

export function joinFirst(layout: Layout, from: Panel, side: "left" | "right", budget: number): Layout {
  const [first, ...rest] = layout.panes
  if (!canJoin(layout, from, first, budget)) return layout
  const pair = side === "left" ? [from, first] : [first, from]
  return { panes: [...pair, ...rest.filter((p) => p !== from)], chatRight: chatOnRight(layout) }
}

export type OpenIntent = "new" | "startup" | "project" | "history" | "chat"

export function sessionNavigation(
  intent: OpenIntent,
  current: { cwd: string; layout: Layout; region: string } | null,
  nextCwd?: string,
) {
  const carry =
    current !== null &&
    (intent === "new" ||
      intent === "project" ||
      (intent === "history" && nextCwd !== undefined && current.cwd !== nextCwd))
  const target =
    intent === "startup"
      ? null
      : intent === "project"
        ? (current?.layout.panes.find((p) => p === current.region) ?? current?.layout.panes[0] ?? null)
        : "chat"
  return { layout: carry ? current.layout : undefined, target }
}
