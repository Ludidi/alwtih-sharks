import { panels, type Panel, type Layout, readLayout, firstCount } from "./layout"

export const defaultLayoutKey = "didi.workspace.default.v2"
export const availablePanels: readonly Panel[] = panels
export type DefaultLayout = Layout & { solo: boolean; treeWidth?: number; closed?: Panel[] }
export type StartupPreferences = {
  remember: boolean
  pinned: Panel[]
}

export function defaultPreferences(): StartupPreferences {
  return { remember: true, pinned: [] }
}

export function readPreferences(raw: string | null, allowed = availablePanels): StartupPreferences {
  if (!raw) return defaultPreferences()
  try {
    const { remember, pinned } = JSON.parse(raw)
    if (!Array.isArray(pinned)) return defaultPreferences()
    const visible = new Set<Panel>(pinned.filter((id) => allowed.includes(id)))
    return {
      remember: remember !== false,
      pinned: [...visible],
    }
  } catch {
    return defaultPreferences()
  }
}

export function togglePin(prefs: StartupPreferences, id: Panel): StartupPreferences {
  const pinned = prefs.pinned.includes(id)
    ? prefs.pinned.filter((panel) => panel !== id)
    : [...prefs.pinned, id]
  return { ...prefs, pinned }
}

// Keep a closed pin's slot without changing the visible layout. A new split
// always takes precedence over a former neighbour that is no longer open.
export function retainPinSlots(
  current: DefaultLayout,
  previous: DefaultLayout,
  pins: Panel[],
): DefaultLayout {
  const closed = previous.panes.filter((id) => pins.includes(id) && !current.panes.includes(id))
  if (!closed.length) return current
  const panes = [...current.panes]
  const pair = previous.panes.slice(0, 2)
  const restorePair =
    current.solo && !previous.solo && pair.every((id) => id === panes[0] || closed.includes(id))
  const solo = current.solo && !restorePair
  for (const id of closed) {
    const slot = previous.panes.indexOf(id)
    const min = solo || (restorePair && slot < 2) ? 0 : 2
    panes.splice(Math.max(slot, min), 0, id)
  }
  return { ...current, panes, solo, closed }
}

export function startupLayout(prefs: StartupPreferences, last: DefaultLayout): DefaultLayout {
  const { closed, ...layout } = last
  const panes = last.panes.filter(
    (id) => id === "chat" || prefs.pinned.includes(id) || (prefs.remember && !closed?.includes(id)),
  )
  // A filtered-out split partner must not pull an unrelated page into the split.
  const solo = last.solo || !panes.includes(last.panes[0]) || !panes.includes(last.panes[1])
  if (!panes.includes("chat")) {
    if (!panes.length) panes.push("chat")
    else if (solo) panes.unshift("chat")
    else panes.push("chat")
  }
  for (const id of prefs.pinned) if (!panes.includes(id)) panes.push(id)
  return { ...layout, panes, solo }
}

export function preferencesForLayout(layout: DefaultLayout, remember: boolean): StartupPreferences {
  return { remember, pinned: [...layout.panes] }
}

// Persist only panel geometry, never session, editor or terminal contents.
export function snapshotLayout(layout: Layout, treeWidth: number): DefaultLayout {
  const { panes, ratio, solo, previousPair, chatRight } = layout
  return { panes, solo: !!solo || panes.length === 1, ratio, treeWidth, previousPair, chatRight }
}

export function factoryLayout(): DefaultLayout {
  return { panes: ["chat"], solo: true }
}

export function readDefaults(raw: string | null, allowed = availablePanels): DefaultLayout {
  if (raw !== null) {
    try {
      const { panes, solo, ratio, treeWidth, previousPair, chatRight, closed } = JSON.parse(raw)
      if (
        Array.isArray(panes) &&
        typeof solo === "boolean" &&
        panes.every((id) => typeof id === "string") &&
        new Set(panes).size === panes.length
      ) {
        // Removing a retired panel must not pull a later page into the split.
        const isAvailable = (id: string): id is Panel => allowed.some((panel) => panel === id)
        const visible = panes.filter(isAvailable)
        if (visible.length)
          return {
            panes: visible,
            ...(Array.isArray(closed) ? { closed: visible.filter((id) => closed.includes(id)) } : {}),
            ...(Number.isFinite(ratio) && ratio > 0 && ratio < 1 ? { ratio } : {}),
            ...(Number.isFinite(treeWidth) && treeWidth >= 185 ? { treeWidth } : {}),
            ...(typeof chatRight === "boolean" ? { chatRight } : {}),
            ...(Array.isArray(previousPair) &&
            previousPair.length === 2 &&
            previousPair[0] !== previousPair[1] &&
            previousPair.every((id) => allowed.includes(id))
              ? { previousPair: [previousPair[0], previousPair[1]] as [Panel, Panel] }
              : {}),
            solo: solo || !isAvailable(panes[0]) || !isAvailable(panes[1]),
          }
      }
    } catch {}
  }
  const panes = readLayout(raw)
  return { panes, solo: panes.length === 1 }
}

export function pagesOf(layout: Layout) {
  const count = firstCount(layout)
  return [layout.panes.slice(0, count), ...layout.panes.slice(count).map((id) => [id])]
}
