import { type Level, verticalTarget } from "./swipe"

export function currentLevel(root: HTMLElement, floor: HTMLDialogElement): Level {
  if (floor.open) return "floor"
  return root.hasAttribute("data-atlas-overview") ? "overview" : "workspace"
}

function toggleOverview(root: HTMLElement) {
  root
    .querySelector("[data-atlas-footer]")
    ?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }))
}

// Interpolate the live Atlas track. Leave the native overlay in charge of hit
// testing at rest so its thumbnail positions are measured at the final scale.
function zoom(root: HTMLElement, entering: boolean) {
  const track = root.querySelector<HTMLElement>("[data-atlas-track]")!
  const rtl = root.dir === "rtl"
  let overview: string
  if (entering) {
    // Match Atlas' 16px side margins and 88px top/bottom clearance.
    const width = Math.max(track.scrollWidth, 1)
    const scale = Math.min(
      Math.max(0, root.clientWidth - 32) / width,
      Math.max(0, root.clientHeight - 176) / Math.max(track.clientHeight, 1),
      1,
    )
    const offset = Math.max((root.clientWidth - width * scale) / 2, 16)
    overview = `translate3d(${rtl ? -offset : offset}px,0,0) scale(${scale})`
  } else {
    overview = track.style.transform
    toggleOverview(root)
  }
  const workspace = track.style.transform || "none"
  const origin = rtl ? "right center" : "left center"
  const transforms = entering ? [workspace, overview] : [overview, workspace]
  const frames = transforms.map((transform) => ({ transform, transformOrigin: origin }))
  return [track.animate(frames, { duration: 1000, fill: "both" })]
}

function slide(root: HTMLElement, floor: HTMLDialogElement, entering: boolean) {
  if (!floor.open) floor.showModal()
  const move = (el: HTMLElement, offset: number) => {
    const frames = [
      { transform: `translate3d(0,${offset}%,0)` },
      { transform: `translate3d(0,${offset + 100}%,0)` },
    ]
    return el.animate(entering ? frames : frames.reverse(), { duration: 1000, fill: "both" })
  }
  return [move(root, 0), move(floor, -100)]
}

export function levelMotion(root: HTMLElement, floor: HTMLDialogElement) {
  let transition: { from: Level; to: Level; animations: Animation[] } | undefined
  let frame = 0,
    progress = 0,
    target = 0,
    last = 0
  let settling: boolean | undefined
  const reduced = matchMedia("(prefers-reduced-motion: reduce)")
  function complete(commit: boolean) {
    cancelAnimationFrame(frame)
    frame = 0
    if (!transition) return
    const { from, to, animations } = transition
    const level = commit ? to : from
    transition = undefined
    settling = undefined
    progress = target = last = 0
    for (const animation of animations) animation.cancel()
    if (level !== "floor" && floor.open) floor.close()
    if (level === "floor" && !floor.open) floor.showModal()
    if ((level === "overview") !== root.hasAttribute("data-atlas-overview")) toggleOverview(root)
    delete root.dataset.levelMotion
  }
  function draw(now: number) {
    frame = 0
    if (!transition) return
    const dt = last ? Math.max(1, Math.min(48, now - last)) : 16
    last = now
    progress += (target - progress) * (1 - Math.exp(-dt / (settling === undefined ? 29 : 48)))
    if (Math.abs(progress - target) < 0.004) progress = target
    for (const animation of transition.animations) animation.currentTime = progress * 1000
    if (progress !== target) frame = requestAnimationFrame(draw)
    else if (settling !== undefined) complete(settling)
  }
  function move(from: Level, direction: number, fraction: number) {
    const to = verticalTarget(from, direction)
    if (!to || reduced.matches) return
    if (settling !== undefined) complete(settling)
    if (!transition) {
      if (currentLevel(root, floor) !== from) return
      root.dataset.levelMotion = to
      const entering = from === "workspace"
      const animations =
        from === "floor" || to === "floor" ? slide(root, floor, entering) : zoom(root, entering)
      transition = { from, to, animations }
      for (const a of animations) {
        a.pause()
        a.currentTime = 0
      }
    }
    // Keep a little travel in reserve for the release animation.
    target = Math.min(1, fraction) * 0.88
    if (!frame) frame = requestAnimationFrame(draw)
  }
  function finish(commit: boolean) {
    if (!transition || settling !== undefined) return
    settling = commit
    target = commit ? 1 : 0
    if (!frame) frame = requestAnimationFrame(draw)
  }
  function leaveFloor() {
    if (!floor.open) return
    if (transition) {
      finish(transition.to === "workspace")
      return
    }
    if (reduced.matches) {
      floor.close()
      return
    }
    move("floor", 1, 0)
    finish(true)
  }
  function release(from: Level, direction: number) {
    const to = verticalTarget(from, direction)
    if (transition) {
      finish(!!to && transition.from === from && transition.to === to)
      return
    }
    if (!to || currentLevel(root, floor) !== from) return
    if (from === "floor") floor.close()
    else if (to === "floor") floor.showModal()
    else toggleOverview(root)
  }
  function escape(event: KeyboardEvent) {
    if (
      event.key !== "Escape" ||
      event.defaultPrevented ||
      reduced.matches ||
      root.querySelector("[data-drag-from]") ||
      document.querySelector('dialog[open]:not([data-second-floor]),[role="menu"],[role="listbox"]')
    )
      return
    if (transition) {
      event.preventDefault()
      event.stopPropagation()
      finish(transition.to === "workspace")
    } else if (currentLevel(root, floor) === "overview") {
      event.preventDefault()
      event.stopPropagation()
      move("overview", -1, 0)
      finish(true)
    }
  }
  window.addEventListener("keydown", escape, true)
  floor.addEventListener("return-workspace", leaveFloor)
  return {
    move,
    release,
    begin() {
      if (settling !== undefined) complete(settling)
    },
    dispose() {
      window.removeEventListener("keydown", escape, true)
      floor.removeEventListener("return-workspace", leaveFloor)
      complete(settling ?? false)
    },
  }
}
