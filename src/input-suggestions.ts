import { useSyncExternalStore } from "react"

const key = "didi.chat.input-suggestions.v1"
const enabled = () => localStorage.getItem(key) !== "false"

function subscribe(notify: () => void) {
  function changed(event: StorageEvent) {
    if (event.key === key || event.key === null) notify()
  }
  window.addEventListener("storage", changed)
  window.addEventListener(key, notify)
  return () => {
    window.removeEventListener("storage", changed)
    window.removeEventListener(key, notify)
  }
}

export function useInputSuggestions() {
  return useSyncExternalStore(subscribe, enabled)
}

export function setInputSuggestions(value: boolean) {
  localStorage.setItem(key, String(value))
  window.dispatchEvent(new Event(key))
}
