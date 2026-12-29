import { useEffect, useRef } from "react"
import { useDesktopCanvas } from "@alwith/module-desktop-shell/react"
import { useSwipeMode, useSwipeDistances } from "./defaults"
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow"
import { platform } from "@tauri-apps/plugin-os"
import { sharkMotion } from "./swipe-shark"
import { levelMotion, currentLevel } from "./level-motion"
import { verticalSwipe, type Level, swipeGesture, swipeTarget, swipeIdle, type SwipePhase } from "./swipe"
import type { WorkbenchState } from "./pane"

function ownsHorizontalScroll(target: Element, root: Element) {
  if (target.closest(".monaco-editor, [role=slider]")) return true
  for (let el: Element | null = target; el && el !== root; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && /^(auto|scroll|overlay)$/.test(getComputedStyle(el).overflowX))
      return true
  }
  return false
}

export function useSwipe(workbench: WorkbenchState) {
  const mode = useSwipeMode()
  const limits = useSwipeDistances()
  const floor = useRef<HTMLDialogElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  const canvas = useDesktopCanvas()
  const latest = useRef({ canvas, workbench })
  const focusBeforeTerminal = useRef<Element | null>(null)
  latest.current = { canvas, workbench }
  useEffect(() => {
    const previous = focusBeforeTerminal.current
    if (!previous || !canvas || canvas.moving || !canvas.visibleRegions.includes("terminal")) return
    focusBeforeTerminal.current = null
    // Don't steal focus from a control selected during the animation.
    if (document.activeElement !== previous && document.activeElement !== document.body) return
    const terminals = document.querySelectorAll<HTMLElement>(
      '[data-atlas-region="terminal"] .xterm-helper-textarea',
    )
    for (const input of terminals) {
      if (!input.getClientRects().length || input.closest("[inert]")) continue
      input.focus({ preventScroll: true })
      break
    }
  }, [canvas?.visibleRegions, canvas?.moving])
  useEffect(() => {
    if (!preview.current || !floor.current) return
    const secondFloor = floor.current
    const motion = sharkMotion(preview.current)
    const gesture = swipeGesture(mode, limits)
    const vertical = swipeGesture("alt", limits)
    let origin: Level | undefined
    let axis: "x" | "y" | undefined
    let timer: number
    let native = false,
      momentum = false,
      claimed = false,
      active = true
    let startRegion: string | undefined
    let lastWheel = -Infinity
    let lastNavigation: string | undefined
    const root = document.querySelector<HTMLElement>(".main-canvas-viewport")
    if (!root) return
    const levels = levelMotion(root, secondFloor)
    const blocked = () =>
      !!document.querySelector(
        'dialog[open]:not([data-second-floor]),[data-atlas-overview-overlay][data-drag-from],[role="dialog"],[role="menu"],[role="listbox"],[data-drag="divider"]',
      )
    function destination(direction: number) {
      const { canvas, workbench } = latest.current
      if (!root || !canvas || canvas.region !== startRegion) return
      return swipeTarget(
        workbench.layout.panes,
        workbench.count,
        canvas.region,
        root.dir === "rtl" ? -direction : direction,
        !!root.querySelector('[data-atlas-trailing][data-atlas-collapsed="false"]'),
      )
    }
    function finish(cancel = false) {
      clearTimeout(timer)
      const dy = vertical.release()
      const from = origin
      origin = undefined
      axis = undefined
      if (from) levels.release(from, cancel || blocked() ? 0 : dy)
      const step = gesture.release()
      const next = step && !cancel && !blocked() ? destination(step) : undefined
      startRegion = undefined
      motion.finish(!!next)
      const { canvas, workbench } = latest.current
      if (!canvas || !next) return
      const focused = document.activeElement
      if (focused instanceof HTMLElement && focused.closest("[data-terminal-panel]")) focused.blur()
      focusBeforeTerminal.current =
        next === "terminal" && (workbench.count === 1 || workbench.later("terminal"))
          ? document.activeElement
          : null
      lastNavigation = next
      canvas.navigate(next)
    }
    function cancel() {
      finish(true)
      native = momentum = claimed = false
    }
    function phase(value: SwipePhase) {
      if (!active) return
      if (value === "begin") {
        // WebKit may dispatch the first wheel sample just before the IPC signal.
        if (native || momentum || performance.now() - lastWheel > 50) cancel()
        clearTimeout(timer)
        native = true
        momentum = false
        timer = window.setTimeout(cancel, 10000)
      } else if (value === "idle") {
        momentum = false
        claimed = false
      } else if (!momentum) {
        native = false
        momentum = true
        finish(value === "cancel")
        timer = window.setTimeout(() => {
          momentum = false
          claimed = false
        }, 1500)
      }
    }
    function wheel(event: WheelEvent) {
      const { canvas } = latest.current
      const target = event.target
      if (!canvas || !root || !(target instanceof Element) || event.defaultPrevented) return
      if (momentum) {
        if (claimed) {
          event.preventDefault()
          event.stopPropagation()
        }
        return
      }
      // Leave the dashboard's native scrolling and inertia to the webview.
      if (!axis && secondFloor.contains(target) && !verticalSwipe(event)) return
      const now = performance.now()
      if (!native && now - lastWheel > swipeIdle) {
        finish()
        claimed = false
      }
      lastWheel = now
      clearTimeout(timer)
      // Native end is authoritative, even if fingers rest on the glass. The
      // watchdog only cancels interrupted sequences; it never navigates.
      timer = native ? window.setTimeout(cancel, 10000) : window.setTimeout(() => finish(), swipeIdle)
      // Atlas reports "moving" through the long tail of its spring. A fresh
      // gesture may interrupt our own transition from its selected destination.
      if (!canvas.moving) lastNavigation = undefined
      if (!axis && (event.deltaX || event.deltaY)) {
        levels.begin()
        axis = verticalSwipe(event) ? "y" : "x"
        origin = currentLevel(root, secondFloor)
      }
      if (axis === "y") {
        if (blocked() || !origin) {
          vertical.reject()
          return
        }
        const sample = vertical.move(
          {
            deltaX: event.deltaY,
            deltaY: event.deltaX,
            deltaMode: event.deltaMode,
            altKey: event.altKey,
            ctrlKey: event.ctrlKey,
            metaKey: event.metaKey,
            shiftKey: event.shiftKey,
          },
          () => false,
        )
        if (sample) {
          levels.move(origin, sample.direction, sample.travel / limits.switchAt)
          claimed = true
          event.preventDefault()
          event.stopPropagation()
        }
        return
      }
      if (
        origin !== "workspace" ||
        !root.contains(target) ||
        (canvas.moving && canvas.region !== lastNavigation)
      ) {
        gesture.reject()
        motion.finish(false)
        return
      }
      startRegion ??= canvas.region
      const sample = gesture.move(event, () => ownsHorizontalScroll(target, root))
      if (!sample) {
        motion.finish(false)
        return
      }
      if (blocked()) {
        gesture.reject()
        motion.finish(false)
        return
      }
      claimed = true
      event.preventDefault()
      event.stopPropagation()
      if (!destination(sample.direction) || sample.travel < limits.appear) {
        motion.finish(false)
        return
      }
      motion.move(sample.direction, sample.progress)
    }
    const listeners = []
    if (platform() === "macos") {
      const main = getCurrentWebviewWindow()
      listeners.push(main.listen<SwipePhase>("sharks-swipe-phase", (e) => phase(e.payload)))
      listeners.push(
        main.listen<[number, number]>("sharks-vertical-delta", ({ payload: [deltaX, deltaY] }) => {
          if (!active || !native || momentum) return
          // NSEvent owns these samples, including when the embedded browser is on top.
          root.dispatchEvent(
            new WheelEvent("wheel", { deltaX, deltaY, altKey: true, bubbles: true, cancelable: true }),
          )
        }),
      )
    }
    const subscriptions = listeners.map((ready) =>
      ready.catch(() => {
        console.warn("Native swipe events unavailable; using wheel events.")
      }),
    )
    window.addEventListener("wheel", wheel, { passive: false, capture: true })
    window.addEventListener("blur", cancel)
    window.addEventListener("pointerdown", cancel, true)
    window.addEventListener("resize", cancel)
    return () => {
      active = false
      clearTimeout(timer)
      motion.hide()
      levels.dispose()
      for (const ready of subscriptions) void ready.then((stop) => stop?.())
      window.removeEventListener("wheel", wheel, true)
      window.removeEventListener("blur", cancel)
      window.removeEventListener("pointerdown", cancel, true)
      window.removeEventListener("resize", cancel)
    }
  }, [mode, limits, workbench.sessionId])
  return { preview, floor }
}
