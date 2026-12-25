import { panels, testPanels, type Panel, type Layout, readLayout, firstCount, exchange } from "./layout"

export const defaultLayoutKey = "didi.workspace.default.v2"
export const availablePanels: readonly Panel[] = [...panels, ...testPanels]
export type DefaultLayout = Layout & { solo: boolean; treeWidth?: number }
export type StartupMode = "last" | "fixed"

export function startupLayout(mode: StartupMode, last: string | null, fixed: string | null) {
  return readDefaults(mode === "last" ? (last ?? fixed) : fixed)
}

// Persist only panel geometry, never session, editor or terminal contents.
export function snapshotLayout(layout: Layout, treeWidth: number): DefaultLayout {
  const { panes, ratio, solo, previousPair, chatRight } = layout
  return requireChat({ panes, solo: !!solo || panes.length === 1, ratio, treeWidth, previousPair, chatRight })
}

export function positionPanel(layout: DefaultLayout, panel: Panel, position: number): DefaultLayout {
  if (position === -1) return removeDefault(layout, panel)
  const panes = [...layout.panes]
  const from = panes.indexOf(panel)
  if (position < 0 || position > panes.length || !Number.isInteger(position)) return layout
  if (from === -1) panes.splice(position, 0, panel)
  else if (from !== position && position < panes.length) {
    panes[from] = panes[position]
    panes[position] = panel
  } else return layout
  return { panes, solo: layout.solo, ratio: layout.ratio, treeWidth: layout.treeWidth }
}

export function factoryLayout(): DefaultLayout {
  return { panes: ["chat"], solo: true }
}

export function requireChat(layout: DefaultLayout): DefaultLayout {
  if (layout.panes.includes("chat")) return layout
  return { ...layout, panes: [...layout.panes, "chat"] }
}

export function readDefaults(raw: string | null, allowed = availablePanels): DefaultLayout {
  if (raw !== null) {
    try {
      const { panes, solo, ratio, treeWidth, previousPair, chatRight } = JSON.parse(raw)
      if (
        Array.isArray(panes) &&
        typeof solo === "boolean" &&
        panes.every((id) => [...panels, "testA", "testB"].includes(id)) &&
        new Set(panes).size === panes.length
      ) {
        // Removing a development-only slot must not pull a later page into the split.
        const visible = panes.filter((id) => allowed.includes(id))
        if (visible.length)
          return requireChat({
            panes: visible,
            ...(Number.isFinite(ratio) && ratio > 0 && ratio < 1 ? { ratio } : {}),
            ...(Number.isFinite(treeWidth) && treeWidth >= 185 ? { treeWidth } : {}),
            ...(typeof chatRight === "boolean" ? { chatRight } : {}),
            ...(Array.isArray(previousPair) &&
            previousPair.length === 2 &&
            previousPair[0] !== previousPair[1] &&
            previousPair.every((id) => allowed.includes(id))
              ? { previousPair: [previousPair[0], previousPair[1]] as [Panel, Panel] }
              : {}),
            solo: solo || !allowed.includes(panes[0]) || !allowed.includes(panes[1]),
          })
      }
    } catch {}
  }
  const panes = readLayout(raw)
  return requireChat({ panes, solo: panes.length === 1 })
}

export function setFirstSplit(
  layout: DefaultLayout,
  split: boolean,
  allowed = availablePanels,
): DefaultLayout {
  if (!split) return { ...layout, solo: true }
  if (layout.panes.length > 1) return { ...layout, solo: false }
  const second = allowed.find((id) => !layout.panes.includes(id))
  return second ? { ...layout, panes: [...layout.panes, second], solo: false } : layout
}

export function assignPanel(layout: DefaultLayout, at: Panel, next: Panel): DefaultLayout {
  if (!layout.panes.includes(at) || at === next) return layout
  if (at === "chat" && !layout.panes.includes(next)) return layout
  const panes = layout.panes.includes(next)
    ? exchange(layout, at, next).panes
    : layout.panes.map((id) => (id === at ? next : id))
  return { ...layout, panes }
}

export function removeDefault(layout: DefaultLayout, id: Panel): DefaultLayout {
  if (id === "chat" || layout.panes.length < 2 || !layout.panes.includes(id)) return layout
  const next = { ...layout, panes: layout.panes.filter((p) => p !== id) }
  if (layout.panes.indexOf(id) < 2) {
    next.solo = true
    delete next.previousPair
    delete next.ratio
  }
  return next
}

export function pagesOf(layout: Layout) {
  const count = firstCount(layout)
  return [layout.panes.slice(0, count), ...layout.panes.slice(count).map((id) => [id])]
}
