import { useMemo, useSyncExternalStore } from "react"
import { layoutKey } from "./layout"
import {
  defaultLayoutKey,
  factoryLayout,
  readDefaults,
  requireChat,
  startupLayout,
  type StartupMode,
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

const modeKey = "didi.workspace.startup"
const lastKey = "didi.workspace.last.v1"
const changed = "didi:layout-preferences"
const keys = [layoutKey, defaultLayoutKey, lastKey, modeKey]

function subscribe(callback: () => void) {
  function layoutChanged(event: StorageEvent) {
    if (event.key === null || keys.includes(event.key)) callback()
  }
  window.addEventListener("storage", layoutChanged)
  window.addEventListener(changed, callback)
  return () => {
    window.removeEventListener("storage", layoutChanged)
    window.removeEventListener(changed, callback)
  }
}

const fixed = () => localStorage.getItem(defaultLayoutKey) ?? localStorage.getItem(layoutKey)
const last = () => localStorage.getItem(lastKey)
const mode = (): StartupMode => (localStorage.getItem(modeKey) === "fixed" ? "fixed" : "last")

export function useDefaults() {
  const startup = useSyncExternalStore(subscribe, mode)
  const pinned = useSyncExternalStore(subscribe, fixed)
  const recent = useSyncExternalStore(subscribe, last)
  return useMemo(
    () => ({
      mode: startup,
      fixed: readDefaults(pinned),
      last: startupLayout("last", recent, pinned),
      hasCurrent: recent !== null,
    }),
    [startup, pinned, recent],
  )
}

export function loadDefaults() {
  return startupLayout(mode(), last(), fixed())
}

function write(key: string, value: string) {
  try {
    if (localStorage.getItem(key) !== value) {
      localStorage.setItem(key, value)
      window.dispatchEvent(new Event(changed))
    }
    return true
  } catch (error) {
    report(error)
    return false
  }
}

export const setStartupMode = (value: StartupMode) => write(modeKey, value)
export const rememberLayout = (layout: DefaultLayout) => write(lastKey, JSON.stringify(layout))
export function saveDefaults(layout: DefaultLayout) {
  return write(defaultLayoutKey, JSON.stringify(requireChat(layout)))
}
export const resetDefaults = () => saveDefaults(factoryLayout())
export const pinLayout = (layout: DefaultLayout) => saveDefaults(layout) && setStartupMode("fixed")
