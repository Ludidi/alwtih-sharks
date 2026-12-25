import { useMemo, useSyncExternalStore } from "react"
import { layoutKey } from "./layout"
import {
  defaultLayoutKey,
  defaultPreferences,
  factoryLayout,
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
const lastKey = "didi.workspace.last.v1"
const changed = "didi:layout-preferences"

function subscribe(callback: () => void) {
  function layoutChanged(event: StorageEvent) {
    if (event.key === null || event.key === preferencesKey) callback()
  }
  window.addEventListener("storage", layoutChanged)
  window.addEventListener(changed, callback)
  return () => {
    window.removeEventListener("storage", layoutChanged)
    window.removeEventListener(changed, callback)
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
    if (!prefs.remember) return
    const value = JSON.stringify(layout)
    if (localStorage.getItem(lastKey) !== value) localStorage.setItem(lastKey, value)
    if (localStorage.getItem(preferencesKey) === null) savePreferences(prefs)
  } catch (error) {
    report(error)
  }
}

export function resetDefaults() {
  try {
    localStorage.setItem(lastKey, JSON.stringify(factoryLayout()))
    savePreferences(defaultPreferences())
  } catch (error) {
    report(error)
  }
}

export function pinLayout(layout: DefaultLayout) {
  const { remember } = readPreferences(preferencesSnapshot())
  if (remember) rememberLayout(layout)
  return savePreferences(preferencesForLayout(layout, remember))
}
