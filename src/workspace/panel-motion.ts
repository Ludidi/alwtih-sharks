import { useLayoutEffect, useRef } from "react"
import type { Panel } from "./layout"

const motions = new WeakMap<HTMLElement, Animation>()
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

export function surface(panel: Panel) {
  return document.querySelector<HTMLElement>(
    `.main-screen-pane[data-screen-panel="${panel}"] > .main-screen-pane-body`,
  )
}

function measure() {
  const positions = new Map<HTMLElement, DOMRect>()
  for (const body of document.querySelectorAll<HTMLElement>(".main-screen-pane > .main-screen-pane-body")) {
    const rect = body.getBoundingClientRect()
    if (rect.width > 1 && rect.height > 1) positions.set(body, rect)
  }
  return positions
}

// Animate the inner surfaces, leaving Atlas's snap geometry and hit targets untouched.
export function settleSurface(body: HTMLElement, from: DOMRect) {
  motions.get(body)?.cancel()
  if (!body.isConnected || !body.offsetWidth || reduced()) return
  const to = body.getBoundingClientRect()
  if (to.width < 1 || to.height < 1) return
  const scale = to.width / body.offsetWidth
  const dx = (from.left + from.width / 2 - to.left - to.width / 2) / scale
  const dy = (from.top + from.height / 2 - to.top - to.height / 2) / scale
  if (Math.abs(dx) + Math.abs(dy) + Math.abs(from.width - to.width) < 1) return
  const transform = `translate(${dx}px,${dy}px) scale(${from.width / to.width},${from.height / to.height})`
  const animation = body.animate([{ transform }, { transform: "none" }], {
    duration: 240,
    easing: "cubic-bezier(.2,.75,.25,1)",
  })
  motions.set(body, animation)
  animation.onfinish = () => motions.delete(body)
}

export function usePanelMotion(sequence: number) {
  const pending = useRef<ReturnType<typeof measure> | null>(null)
  useLayoutEffect(() => {
    const before = pending.current
    pending.current = null
    if (!before) return
    const play = () => before.forEach((rect, body) => settleSurface(body, rect))
    if (!document.querySelector("[data-atlas-overview-overlay]")) return play()
    // Overview recalculates the track scale after a page is merged or split.
    const frame = requestAnimationFrame(play)
    return () => cancelAnimationFrame(frame)
  }, [sequence])
  return () => {
    pending.current = reduced() ? null : measure()
  }
}
