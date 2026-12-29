import { panels, type Panel, type Layout, readLayout, firstCount } from "./layout"

export const defaultLayoutKey = "didi.workspace.default.v2"
export const availablePanels: readonly Panel[] = panels
type Split = { pair: [Panel, Panel]; ratio?: number }
export type DefaultLayout = Layout & {
  solo: boolean
  treeWidth?: number
  closed?: Panel[]
  reservedSplit?: Split
}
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

// Preserve a closed pin's last split separately while a temporary tool occupies it.
// Only use this reservation at startup, never to change the live workspace.
export function retainPinSlots(
  current: DefaultLayout,
  previous: DefaultLayout,
  pins: Panel[],
): DefaultLayout {
  const closed = previous.panes.filter((id) => pins.includes(id) && !current.panes.includes(id))
  if (!closed.length) return current
  const panes = [...current.panes]
  const first = panes.slice(0, current.solo ? 1 : 2)
  const [left, right] = previous.panes
  const prior: Split | undefined =
    previous.reservedSplit ??
    (!previous.solo && right ? { pair: [left, right], ratio: previous.ratio } : undefined)
  const reservedSplit =
    prior &&
    prior.pair.some((id) => closed.includes(id)) &&
    prior.pair.every((id) => closed.includes(id) || first.includes(id))
      ? prior
      : undefined
  let min = current.solo ? 0 : 2
  for (const id of closed) {
    const slot = Math.max(previous.panes.indexOf(id), min)
    panes.splice(slot, 0, id)
    min = slot + 1
  }
  const saved = { ...current, panes, closed }
  if (current.solo && reservedSplit) return restoreSplit(saved, reservedSplit)
  return reservedSplit ? { ...saved, reservedSplit } : saved
}

function restoreSplit(layout: DefaultLayout, { pair, ratio }: Split): DefaultLayout {
  const panes = [...pair, ...layout.panes.filter((id) => !pair.includes(id))]
  return { ...layout, panes, solo: false, ratio }
}

export function startupLayout(prefs: StartupPreferences, last: DefaultLayout): DefaultLayout {
  const { closed, reservedSplit, ...layout } = last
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
  const next = { ...layout, panes, solo }
  if (!last.solo && solo && reservedSplit && reservedSplit.pair.every((id) => panes.includes(id)))
    return restoreSplit(next, reservedSplit)
  return next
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
      const { panes, solo, ratio, treeWidth, previousPair, chatRight, closed, reservedSplit } =
        JSON.parse(raw)
      if (
        Array.isArray(panes) &&
        typeof solo === "boolean" &&
        panes.every((id) => typeof id === "string") &&
        new Set(panes).size === panes.length
      ) {
        // Removing a retired panel must not pull a later page into the split.
        const isAvailable = (id: string): id is Panel => allowed.some((panel) => panel === id)
        const visible = panes.filter(isAvailable)
        const validPair = (pair: unknown): pair is [Panel, Panel] =>
          Array.isArray(pair) &&
          pair.length === 2 &&
          pair[0] !== pair[1] &&
          pair.every((id) => allowed.includes(id))
        const validRatio = (r: unknown): r is number => typeof r === "number" && r > 0 && r < 1
        if (visible.length)
          return {
            panes: visible,
            ...(Array.isArray(closed) ? { closed: visible.filter((id) => closed.includes(id)) } : {}),
            ...(validRatio(ratio) ? { ratio } : {}),
            ...(validPair(reservedSplit?.pair) &&
            reservedSplit.pair.every((id: Panel) => visible.includes(id)) &&
            reservedSplit.pair.some((id: Panel) => Array.isArray(closed) && closed.includes(id))
              ? {
                  reservedSplit: {
                    pair: reservedSplit.pair,
                    ratio: validRatio(reservedSplit.ratio) ? reservedSplit.ratio : undefined,
                  },
                }
              : {}),
            ...(Number.isFinite(treeWidth) && treeWidth >= 185 ? { treeWidth } : {}),
            ...(typeof chatRight === "boolean" ? { chatRight } : {}),
            ...(validPair(previousPair) ? { previousPair } : {}),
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
