// Keep the scrollable element intact. Only the active native scroller gets floating thumbs.
const controller = new AbortController()
const options = { capture: true, signal: controller.signal }
const root = document.createElement("div")
root.className = "app-scroll-overlay"
root.setAttribute("aria-hidden", "true")
document.body.append(root)
document.documentElement.classList.add("app-overlay-enabled")

let active: HTMLElement | null = null
let drag: { pointerId: number; move: (event: PointerEvent) => void } | null = null
let timer = 0
let frame = 0

// The overlay lives outside the sliding canvas. Discard the old thumb and
// ignore hover events from panels passing under a stationary pointer.
let moving = false
const canvasMotion = new MutationObserver((records) => {
  const canvas = records.at(-1)?.target
  moving = canvas instanceof HTMLElement && canvas.dataset.canvasMoving === "true"
  cancelAnimationFrame(frame)
  clearTimeout(timer)
  frame = 0
  active = null
  drag = null
  root.hidden = moving
  root.removeAttribute("data-visible")
})
canvasMotion.observe(document.body, { subtree: true, attributeFilter: ["data-canvas-moving"] })

function fade() {
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    if (!drag && !root.matches(":hover")) root.removeAttribute("data-visible")
  }, 950)
}

// The overlay is attached to document.body, so the chat pane cannot clip it.
// Narrow layouts place the side chat over the main pane without resizing it.
function trackBounds(el: HTMLElement, rect: DOMRect) {
  const left = rect.left + el.clientLeft
  const right = left + el.clientWidth
  const panel = el.closest<HTMLElement>(".didi-conversation > *")
  if (!panel) return { left, right }
  const bounds = panel.getBoundingClientRect()
  const side = panel.nextElementSibling
  const edge = side?.matches(".didi-side-panel") ? side.getBoundingClientRect().left : bounds.right
  return { left: Math.max(left, bounds.left), right: Math.min(right, bounds.right, edge) }
}

function thumb(vertical: boolean) {
  const bar = document.createElement("div")
  bar.className = vertical ? "app-thumb-y" : "app-thumb-x"
  root.append(bar)
  let ratio = 0
  bar.onpointerdown = (e) => {
    if (e.button !== 0 || !active) return
    e.preventDefault()
    const target = active
    const offset = vertical ? target.scrollTop : target.scrollLeft
    const start = vertical ? e.clientY : e.clientX
    drag = {
      pointerId: e.pointerId,
      move: (event) => {
        const amount = ((vertical ? event.clientY : event.clientX) - start) * ratio
        if (vertical) target.scrollTop = offset + amount
        else target.scrollLeft = offset + amount
      },
    }
  }
  bar.onpointerleave = fade
  bar.onwheel = (e) => {
    if (active && !e.ctrlKey) {
      e.preventDefault()
      active.scrollBy(e.deltaX, e.deltaY)
    }
  }
  return (el: HTMLElement, rect: DOMRect, style: CSSStyleDeclaration, bounds: ReturnType<typeof trackBounds>) => {
    const size = vertical ? el.clientHeight : el.clientWidth
    const extent = vertical ? el.scrollHeight : el.scrollWidth
    const overflow = vertical ? style.overflowY : style.overflowX
    const width = bounds.right - bounds.left
    bar.hidden =
      width < (vertical ? 10 : 36) ||
      size < 36 ||
      extent <= size + 1 ||
      (!/auto|scroll|overlay/.test(overflow) && el !== document.scrollingElement)
    if (bar.hidden) return
    // Compress only the track. The content and the actual scroll range stay intact.
    const track = (vertical ? size : width) - 6
    const length = Math.max(24, (track * size) / extent)
    ratio = (extent - size) / (track - length)
    const offset = Math.max(0, Math.min(track - length, (vertical ? el.scrollTop : el.scrollLeft) / ratio))
    const x = vertical ? bounds.right - 10 : bounds.left + 3 + offset
    const y = rect.top + el.clientTop + (vertical ? 3 + offset : el.clientHeight - 10)
    bar.style.transform = "translate3d(" + x + "px," + y + "px,0)"
    bar.style.width = (vertical ? 10 : length) + "px"
    bar.style.height = (vertical ? length : 10) + "px"
  }
}
const vertical = thumb(true)
const horizontal = thumb(false)
let observedPane: Element | null = null
function updateTrack() {
  if (root.hasAttribute("data-visible") && !frame) frame = requestAnimationFrame(draw)
}
const paneResize = new ResizeObserver(updateTrack)
const paneChange = new MutationObserver(updateTrack)
function draw() {
  frame = 0
  if (!active?.isConnected || !active.getClientRects().length) {
    root.removeAttribute("data-visible")
    return
  }
  const rect =
    active === document.scrollingElement
      ? new DOMRect(0, 0, innerWidth, innerHeight)
      : active.getBoundingClientRect()
  if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= innerWidth || rect.top >= innerHeight) {
    root.removeAttribute("data-visible")
    return
  }
  const style = getComputedStyle(active)
  const pane = active.closest(".didi-conversation")
  if (pane !== observedPane) {
    paneResize.disconnect()
    paneChange.disconnect()
    observedPane = pane
    if (pane) {
      paneResize.observe(pane)
      paneChange.observe(pane, { childList: true })
    }
  }
  const bounds = trackBounds(active, rect)
  vertical(active, rect, style, bounds)
  horizontal(active, rect, style, bounds)
  root.setAttribute("data-visible", "")
}
function show(target: EventTarget | null, scroll: boolean) {
  if (moving || (drag && !scroll)) return
  const el = target === document ? document.scrollingElement : target
  if (!(el instanceof Element) || root.contains(el)) return
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (!(node instanceof HTMLElement)) continue
    if (node.matches('[data-slot="scroll-area-viewport"],[data-base-ui-scroll-area-viewport]')) break
    const y = node.scrollHeight > node.clientHeight + 1
    const x = node.scrollWidth > node.clientWidth + 1
    if (!x && !y) continue
    const style = getComputedStyle(node)
    if (
      node === document.scrollingElement ||
      (y && /auto|scroll|overlay/.test(style.overflowY)) ||
      (x && /auto|scroll|overlay/.test(style.overflowX))
    ) {
      active = node
      if (!frame) frame = requestAnimationFrame(draw)
      fade()
      return
    }
  }
  root.removeAttribute("data-visible")
}
function endDrag(e: PointerEvent | FocusEvent) {
  if (!drag || ("pointerId" in e && e.pointerId !== drag.pointerId)) return
  drag = null
  fade()
}
window.addEventListener("pointermove", e => {
  if (drag?.pointerId === e.pointerId) drag.move(e)
}, options)
window.addEventListener("pointerup", endDrag, options)
window.addEventListener("pointercancel", endDrag, options)
window.addEventListener("blur", endDrag, {signal: controller.signal})
document.addEventListener("scroll", (e) => show(e.target, true), options)
document.addEventListener("pointerover", (e) => show(e.target, false), options)
window.addEventListener("resize", () => root.removeAttribute("data-visible"), options)
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    controller.abort()
    canvasMotion.disconnect()
    paneResize.disconnect()
    paneChange.disconnect()
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    root.remove()
    document.documentElement.classList.remove("app-overlay-enabled")
  })
