import { vibemonHost } from "@alwith/module-auth/vibemon/core"
import { listen, TauriEvent } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"

// Native panels move together, but an offset clamped at a display edge can survive the drag.
// Let the auth module recalculate the anchor using the bubble's current logical size.
export async function followVibemon() {
  const bubble = getCurrentWindow()
  let timer: number | undefined
  let generation = 0
  async function align(id: number) {
    if (!(await bubble.isVisible())) return
    const [size, scale] = await Promise.all([bubble.innerSize(), bubble.scaleFactor()])
    if (id !== generation) return
    const { width, height } = size.toLogical(scale)
    await vibemonHost().windows.call("bubble-size", { width: Math.round(width), height: Math.round(height) })
  }
  const stop = await listen(
    TauriEvent.WINDOW_MOVED,
    () => {
      clearTimeout(timer)
      const id = ++generation
      timer = window.setTimeout(() => void align(id).catch(vibemonHost().onError), 60)
    },
    { target: { kind: "Window", label: "vibemon" } },
  )
  window.addEventListener(
    "pagehide",
    () => {
      generation++
      clearTimeout(timer)
      stop()
    },
    { once: true },
  )
}
