import { useEffect, useRef } from "react"
import { canJoin, dropZone, type Panel } from "./layout"
import { releaseComposerFocus } from "./defaults"
import { settleSurface, surface } from "./panel-motion"
import type { WorkbenchState } from "./pane"

const selector = "[data-atlas-overview-target]"
type Drag = {
  root: HTMLElement
  from: Panel
  pointer: number
  startX: number
  startY: number
  body: HTMLElement
  original: DOMRect
  scale: number
}

// Atlas rebuilds the thumbnail buttons on resize. Keep capture on their stable parent.
export function useOverviewDrag(w: WorkbenchState) {
  const latest = useRef(w)
  latest.current = w
  useEffect(() => {
    let drag: Drag | undefined
    function panel(tile: HTMLElement) {
      return latest.current.layout.panes.find((p) => p === tile.dataset.atlasOverviewTarget)
    }
    function reset(accepted = false) {
      if (!drag) return
      const { root, pointer, body } = drag
      drag = undefined
      if (!root.dataset.dragFrom) return
      const previous = body.getBoundingClientRect()
      delete root.dataset.dragFrom
      for (const tile of root.querySelectorAll<HTMLElement>(selector)) {
        delete tile.dataset.destination
        delete tile.dataset.dropHere
        delete tile.dataset.dropLabel
      }
      const pane = body.parentElement
      if (pane) delete pane.dataset.previewSource
      if (body.matches(":popover-open")) body.hidePopover()
      body.removeAttribute("popover")
      body.style.removeProperty("--preview-width")
      body.style.removeProperty("--preview-height")
      body.style.removeProperty("transform")
      if (root.hasPointerCapture(pointer)) root.releasePointerCapture(pointer)
      if (!accepted && root.isConnected) settleSurface(body, previous)
    }
    function down(e: PointerEvent) {
      if (drag || e.button !== 0 || !e.isPrimary || !(e.target instanceof Element)) return
      const tile = e.target.closest<HTMLElement>(selector)
      const root = tile?.closest<HTMLElement>("[data-atlas-overview-overlay]")
      const from = tile && panel(tile)
      const body = from && surface(from)
      if (!root || !from || !body?.offsetWidth) return
      releaseComposerFocus()
      const original = body.getBoundingClientRect()
      drag = {
        root,
        from,
        body,
        original,
        pointer: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        scale: original.width / body.offsetWidth,
      }
    }
    function destination(d: Drag, e: PointerEvent) {
      const tile = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(selector)
      if (!tile || !d.root.contains(tile)) return
      const to = panel(tile)
      if (!to) return
      const rect = tile.getBoundingClientRect()
      const { active, budget } = latest.current
      const zone = dropZone(active, d.from, to, budget, (e.clientX - rect.left) / rect.width)
      if (zone) return { tile, to, zone }
    }
    function move(e: PointerEvent) {
      if (!drag || drag.pointer !== e.pointerId) return
      const { root, from, body, original, scale, startX, startY } = drag
      const state = latest.current
      if (!root.isConnected || !body.isConnected || !state.visible(from)) return reset()
      if (!root.dataset.dragFrom) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < 5) return
        root.setPointerCapture(e.pointerId)
        root.dataset.dragFrom = from
        // Atlas scales the entire track below its hit overlay. Lift only the
        // live surface into the top layer, leaving its original DOM and state intact.
        body.parentElement!.dataset.previewSource = ""
        const { offsetWidth, offsetHeight } = body
        body.style.setProperty("--preview-width", offsetWidth + "px")
        body.style.setProperty("--preview-height", offsetHeight + "px")
        body.popover = "manual"
        body.showPopover()
      }
      // Move the live surface instead of cloning editors, terminals or their inputs.
      const size = Math.min(0.86, 240 / original.width, 180 / original.height)
      body.style.transform = `translate(${e.clientX}px,${e.clientY}px) translate(-50%,-50%) scale(${scale * size})`
      const hit = destination(drag, e)
      for (const tile of root.querySelectorAll<HTMLElement>(selector)) {
        const to = panel(tile)
        const mode =
          to === from
            ? "source"
            : !to || !state.canSwap(from, to)
              ? "disabled"
              : canJoin(state.active, from, to, state.budget)
                ? "split"
                : "swap"
        if (tile.dataset.destination !== mode) tile.dataset.destination = mode
        if (hit?.tile === tile) {
          tile.dataset.dropHere = hit.zone
          const labels = state.zh
            ? { left: "左侧分屏", right: "右侧分屏", swap: "交换位置" }
            : { left: "Split left", right: "Split right", swap: "Swap" }
          tile.dataset.dropLabel = labels[hit.zone]
        } else {
          delete tile.dataset.dropHere
          delete tile.dataset.dropLabel
        }
      }
    }
    function up(e: PointerEvent) {
      if (!drag || drag.pointer !== e.pointerId) return
      const { root, from } = drag
      const hit = root.hasPointerCapture(e.pointerId) && root.isConnected && destination(drag, e)
      if (!hit) return reset()
      // Capture the preview position before releasing it for the settling animation.
      if (hit.zone === "swap") latest.current.swap(from, hit.to)
      else latest.current.join(from, hit.zone)
      reset(true)
    }
    function cancel() {
      reset()
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape" && drag) {
        e.preventDefault()
        e.stopPropagation()
        reset()
      }
    }
    const controller = new AbortController()
    const options = { capture: true, signal: controller.signal }
    document.addEventListener("pointerdown", down, options)
    document.addEventListener("pointermove", move, options)
    document.addEventListener("pointerup", up, options)
    document.addEventListener("pointercancel", cancel, options)
    window.addEventListener("keydown", key, options)
    window.addEventListener("blur", cancel, { signal: controller.signal })
    window.addEventListener("resize", cancel, { signal: controller.signal })
    return () => {
      controller.abort()
      reset()
    }
  }, [])
}
