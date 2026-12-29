import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react"
import { widgets, type Widget } from "./tank-data"

function widgetAt(element: Element, track: HTMLElement) {
  const card = element.closest<HTMLElement>("[data-widget]")
  if (card?.parentElement !== track) return
  const id = widgets.find((w) => w === card.dataset.widget)
  if (id) return { card, id }
}

export function useTankDrag(editing: boolean, move: (from: Widget, to: Widget) => void) {
  const cancel = useRef<(() => void) | null>(null)
  const latest = useRef(move)
  latest.current = move
  useEffect(() => () => cancel.current?.(), [editing])

  return (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!editing || cancel.current || event.button !== 0 || !event.isPrimary) return
    if (!(event.target instanceof Element) || event.target.closest("button,input,a")) return
    const track = event.currentTarget
    const source = widgetAt(event.target, track)
    if (!source) return
    event.preventDefault()
    const { card, id } = source
    const { pointerId, clientX: startX, clientY: startY } = event
    const initialScroll = track.scrollLeft
    const maxScroll = track.scrollWidth - track.clientWidth
    const controller = new AbortController()
    const options = { capture: true, signal: controller.signal }
    let x = startX,
      y = startY,
      frame = 0
    let dragging = false
    let target: ReturnType<typeof widgetAt>

    function render() {
      const bounds = track.getBoundingClientRect()
      const edge =
        Math.max(-1, Math.min(0, (x - bounds.left - 48) / 48)) +
        Math.min(1, Math.max(0, (x - bounds.right + 48) / 48))
      const before = track.scrollLeft
      if (edge) track.scrollLeft = Math.max(0, Math.min(maxScroll, before + edge * 15))
      card.style.transform = `translate3d(${x - startX + track.scrollLeft - initialScroll}px,${y - startY}px,0)`
      const hit = document.elementFromPoint(x, y)
      const next = hit ? widgetAt(hit, track) : undefined
      if (target?.card !== next?.card) {
        target?.card.removeAttribute("data-drop-target")
        target = next
        target?.card.setAttribute("data-drop-target", "")
      }
      frame = edge && before !== track.scrollLeft ? requestAnimationFrame(render) : 0
    }

    function update(e: PointerEvent) {
      if (e.pointerId !== pointerId) return
      x = e.clientX
      y = e.clientY
      if (!dragging) {
        if (Math.hypot(x - startX, y - startY) < 5) return
        dragging = true
        track.dataset.dragging = id
        card.dataset.lifted = ""
      }
      if (!frame) frame = requestAnimationFrame(render)
    }

    function reset() {
      controller.abort()
      cancelAnimationFrame(frame)
      cancel.current = null
      delete track.dataset.dragging
      delete card.dataset.lifted
      card.style.removeProperty("transform")
      target?.card.removeAttribute("data-drop-target")
      if (track.hasPointerCapture(pointerId)) track.releasePointerCapture(pointerId)
    }

    function finish(e: PointerEvent) {
      if (e.pointerId !== pointerId) return
      update(e)
      cancelAnimationFrame(frame)
      if (dragging) render()
      reset()
      if (target && target.id !== id) latest.current(id, target.id)
    }

    cancel.current = reset
    if (event.isTrusted) track.setPointerCapture(pointerId)
    window.addEventListener("pointermove", update, options)
    window.addEventListener("pointerup", finish, options)
    window.addEventListener("pointercancel", reset, options)
    track.addEventListener("lostpointercapture", reset, options)
    window.addEventListener("blur", reset, { signal: controller.signal })
    window.addEventListener("resize", reset, options)
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key !== "Escape") return
        e.preventDefault()
        e.stopPropagation()
        reset()
      },
      options,
    )
  }
}
