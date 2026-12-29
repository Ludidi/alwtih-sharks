import { useMemo, useSyncExternalStore } from "react"
import {
  sharkPreference,
  type SharkShape,
  swipePreference,
  readDistances,
  type SwipeDistances,
} from "./swipe"
import { layoutKey } from "./layout"
import {
  defaultLayoutKey,
  retainPinSlots,
  preferencesForLayout,
  readDefaults,
  readPreferences,
  startupLayout,
  type StartupPreferences,
  type DefaultLayout,
} from "./default-layout"
import { report } from "./shared"

// The rich composer exposes a read-only selectionStart. Release it before
// React moves or makes the chat pane inert, avoiding a native selection write.
export function releaseComposerFocus() {
  const active = document.activeElement
  if (active instanceof HTMLElement && active.isContentEditable && active.closest("[data-chat-content]"))
    active.blur()
}

const preferencesKey = "didi.workspace.startup.v2"
const sharkKey = "sharks.workspace.swipe-shape.v1"
const swipeKey = "sharks.workspace.swipe-mode.v1"
const distancesKey = "sharks.workspace.swipe-distances.v2"
const previousDistancesKey = "sharks.workspace.swipe-distances.v1"
const oldSwipeKey = "sharks.workspace.three-finger-swipe.v1"
const lastKey = "didi.workspace.last.v1"
const changed = "didi:layout-preferences"

function subscribe(callback: () => void) {
  function layoutChanged(event: StorageEvent) {
    if (
      event.key === null ||
      event.key === preferencesKey ||
      event.key === sharkKey ||
      event.key === swipeKey ||
      event.key === distancesKey
    )
      callback()
  }
  window.addEventListener("storage", layoutChanged)
  window.addEventListener(changed, callback)
  return () => {
    window.removeEventListener("storage", layoutChanged)
    window.removeEventListener(changed, callback)
  }
}

export function useSharkShape() {
  return useSyncExternalStore(subscribe, () => sharkPreference(localStorage.getItem(sharkKey)))
}

export function setSharkShape(shape: SharkShape) {
  try {
    localStorage.setItem(sharkKey, shape)
    window.dispatchEvent(new Event(changed))
  } catch (error) {
    report(error)
  }
}

export function useSwipeMode() {
  return useSyncExternalStore(subscribe, () =>
    swipePreference(localStorage.getItem(swipeKey), localStorage.getItem(oldSwipeKey)),
  )
}

export function setSwipeMode(mode: string) {
  try {
    localStorage.setItem(swipeKey, swipePreference(mode, null))
    window.dispatchEvent(new Event(changed))
  } catch (error) {
    report(error)
  }
}

export function useSwipeDistances() {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(distancesKey))
  return useMemo(() => {
    if (raw !== null) return readDistances(raw)
    const old = readDistances(localStorage.getItem(previousDistancesKey))
    return old.appear === 20 && old.switchAt === 56 ? readDistances(null) : old
  }, [raw])
}

export function setSwipeDistances(value: SwipeDistances) {
  try {
    localStorage.setItem(distancesKey, JSON.stringify(value))
    window.dispatchEvent(new Event(changed))
  } catch (error) {
    report(error)
  }
}

function legacyLayout() {
  return localStorage.getItem(defaultLayoutKey) ?? localStorage.getItem(layoutKey)
}

function preferencesSnapshot() {
  const raw = localStorage.getItem(preferencesKey)
  if (raw !== null || localStorage.getItem("didi.workspace.startup") !== "fixed") return raw
  return JSON.stringify(preferencesForLayout(readDefaults(legacyLayout()), true))
}

export function useDefaults() {
  const raw = useSyncExternalStore(subscribe, preferencesSnapshot)
  return useMemo(() => readPreferences(raw), [raw])
}

export function loadDefaults() {
  const legacy = localStorage.getItem(preferencesKey) === null
  const wasFixed = legacy && localStorage.getItem("didi.workspace.startup") === "fixed"
  const last = readDefaults(wasFixed ? legacyLayout() : (localStorage.getItem(lastKey) ?? legacyLayout()))
  if (legacy && !last.treeWidth) {
    const width = Number(localStorage.getItem("didi.tree-width"))
    if (Number.isFinite(width) && width >= 185) last.treeWidth = width
  }
  return startupLayout(readPreferences(preferencesSnapshot()), last)
}

export function savePreferences(prefs: StartupPreferences) {
  try {
    localStorage.setItem(preferencesKey, JSON.stringify(prefs))
    window.dispatchEvent(new Event(changed))
    return true
  } catch (error) {
    report(error)
    return false
  }
}

export function rememberLayout(layout: DefaultLayout) {
  try {
    const prefs = readPreferences(preferencesSnapshot())
    const raw = localStorage.getItem(lastKey)
    const value = JSON.stringify(raw ? retainPinSlots(layout, readDefaults(raw), prefs.pinned) : layout)
    if (raw !== value) localStorage.setItem(lastKey, value)
    if (localStorage.getItem(preferencesKey) === null) savePreferences(prefs)
  } catch (error) {
    report(error)
  }
}
