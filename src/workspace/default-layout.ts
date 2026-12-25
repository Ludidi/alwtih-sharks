import { panels, type Panel, type Layout, readLayout, firstCount } from "./layout"

export const defaultLayoutKey = "didi.workspace.default.v2"
export const availablePanels: readonly Panel[] = panels
export type DefaultLayout = Layout & { solo: boolean; treeWidth?: number }
export type StartupPreferences = {
  remember: boolean
  pinned: Panel[]
  first: "last" | "single" | "split"
}

export function defaultPreferences(): StartupPreferences {
  return { remember: true, pinned: ["chat"], first: "last" }
}

export function readPreferences(raw: string | null, allowed = availablePanels): StartupPreferences {
  if (!raw) return defaultPreferences()
  try {
    const { remember, pinned, first } = JSON.parse(raw)
    if (!Array.isArray(pinned)) return defaultPreferences()
    const visible = new Set<Panel>(pinned.filter((id) => allowed.includes(id)))
    return {
      remember: remember !== false,
      pinned: [...visible],
      first: first === "single" || first === "split" ? first : "last",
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

export function startupLayout(prefs: StartupPreferences, last: DefaultLayout): DefaultLayout {
  const base = prefs.remember ? last : factoryLayout()
  // Pinned tools lead in pin order. Other tools retain their relative order.
  const panes = [...new Set<Panel>([...prefs.pinned, ...(prefs.remember ? base.panes : [])])]
  if (!panes.length) return factoryLayout()
  const solo = panes.length < 2 || (prefs.first === "last" ? base.solo : prefs.first === "single")
  return { ...base, panes, solo }
}

export function preferencesForLayout(layout: DefaultLayout, remember: boolean): StartupPreferences {
  return { remember, pinned: layout.panes, first: layout.solo ? "single" : "split" }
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
      const { panes, solo, ratio, treeWidth, previousPair, chatRight } = JSON.parse(raw)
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
