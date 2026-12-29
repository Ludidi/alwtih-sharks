import { completionEvent } from "./task-completion"

type Point = { x: number; y: number }
type Mode = "swim" | "follow" | "feed" | "escape" | "hide" | "rest"

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const translate = ({ x, y }: Point) => `translate(${x}px,${y}px)`

// All positions are in the SVG's 120 × 84 coordinate space, including the fish's centre.
export function aquariumMotion(svg: SVGSVGElement) {
  const residents = [...svg.querySelectorAll<SVGGElement>("[data-resident]")]
  let pending = 0
  const swimmers = residents.map((node, index) => swimmer(node, index, residents.length, serve))
  const button = svg.parentElement!
  const controller = new AbortController()
  const options = { signal: controller.signal }
  let follower: ReturnType<typeof swimmer> | undefined
  let lastClick = -Infinity

  function point(event: MouseEvent) {
    const bounds = svg.getBoundingClientRect()
    return {
      x: ((event.clientX - bounds.left) * 120) / bounds.width,
      y: ((event.clientY - bounds.top) * 84) / bounds.height,
    }
  }

  function nearest(p: Point) {
    return swimmers.reduce((best, item) =>
      distance(item.position(), p) < distance(best.position(), p) ? item : best,
    )
  }
  // Wait for the current meal (including manual feeding) to finish before dropping more.
  function serve() {
    if (!pending || residents.some((node) => node.dataset.mode === "feed")) return
    pending--
    const p = { x: 30 + Math.random() * 60, y: 14 + Math.random() * 18 }
    nearest(p).feed(p)
  }
  window.addEventListener(completionEvent, (event) => {
    pending += (event as CustomEvent<number>).detail
    serve()
  }, options)

  function track(e: PointerEvent) {
    if (e.pointerType === "touch") return
    const p = point(e)
    follower ??= nearest(p)
    follower.track(p)
  }
  function leave() {
    follower?.leave()
    follower = undefined
  }
  function click(e: MouseEvent) {
    const now = performance.now()
    const rapid = now - lastClick < 480
    lastClick = now
    const p = e.detail === 0 ? { x: 60, y: 20 } : point(e)
    if (rapid) for (const item of swimmers) item.click(p, true, false)
    else nearest(p).click(p, false, e.detail === 0)
  }
  button.addEventListener("pointerenter", track, options)
  button.addEventListener("pointermove", track, options)
  button.addEventListener("pointerleave", leave, options)
  button.addEventListener("click", click, options)
  return () => {
    pending = 0
    controller.abort()
    for (const item of swimmers) item.dispose()
  }
}

function swimmer(node: SVGGElement, index: number, count: number, serve: () => void) {
  const lane = count === 1 ? 0.5 : (index + 0.5) / count
  const fish = node.querySelector<SVGGElement>(".tank-fish")!
  const facing = fish.querySelector<SVGGElement>("g")!
  const food = [...node.querySelectorAll<SVGRectElement>(".tank-food rect")]
  const burst = node.querySelector<SVGGElement>(".tank-burst")!
  const reduce = matchMedia("(prefers-reduced-motion: reduce)")
  const controller = new AbortController()
  const options = { signal: controller.signal }
  let mode: Mode = "swim"
  let direction = 1
  let target: Point | undefined
  let timer: number, idle: number, followTimer: number
  let lastMotion = -Infinity
  let trip: Animation | undefined

  function position() {
    const m = new DOMMatrix(getComputedStyle(fish).transform)
    return { x: m.e, y: m.f }
  }

  function enter(next: Mode) {
    clearTimeout(timer)
    clearTimeout(followTimer)
    if (mode === "feed" && next !== "feed") queueMicrotask(serve)
    mode = next
    node.dataset.mode = next
    if (next !== "feed") for (const pellet of food) pellet.style.visibility = "hidden"
  }

  function move(to: Point, speed: number, minimum: number, easing = "ease-in-out", face?: number) {
    const from = position()
    const dx = to.x - from.x
    direction = face ?? (Math.abs(dx) > 1 ? Math.sign(dx) : direction)
    facing.setAttribute("transform", `scale(${direction} 1) translate(-7.5 -4)`)
    const duration = reduce.matches ? 0 : Math.max(minimum, (1000 * distance(from, to)) / speed)
    trip?.cancel()
    fish.style.transform = translate(to)
    if (duration)
      trip = fish.animate([{ transform: translate(from) }, { transform: translate(to) }], {
        duration,
        easing,
      })
    return duration
  }

  function resume() {
    if (target) {
      follow()
      return
    }
    enter("swim")
    if (reduce.matches) return
    const right = position().x < 60
    const duration = move(
      { x: right ? 96 : 24, y: 10 + lane * 32 + Math.random() * 8 },
      9 + lane * 2,
      1500,
      "cubic-bezier(.32,.18,.68,.82)",
    )
    timer = window.setTimeout(resume, duration)
  }

  function wake() {
    clearTimeout(idle)
    idle = window.setTimeout(() => {
      target = undefined
      enter("rest")
      move({ x: 30 + lane * 60, y: 59 }, 18, 900)
    }, 60000)
  }

  function follow() {
    if (!target) return
    enter("follow")
    lastMotion = performance.now()
    const from = position()
    const dx = target.x - from.x
    // Leave a gap for feeding. Stop when the pointer is over the fish so it can be clicked.
    if (Math.abs(dx) <= 8.5 && Math.abs(target.y - from.y) <= 5) {
      move(from, 40, 0)
      return
    }
    const side = target.x < 20 ? -1 : target.x > 100 ? 1 : Math.abs(dx) < 5 ? direction : Math.sign(dx)
    const x = clamp(target.x - side * 12, 9, 111)
    const y = clamp(target.y, 7, x < 27 || x > 92 ? 29 : 54)
    move({ x, y }, 40, 240, "ease-out", side)
  }

  function track(p: Point) {
    wake()
    target = p
    if (mode === "feed" || mode === "escape" || mode === "hide") return
    if (mode !== "follow") {
      follow()
      return
    }
    // Coalesce trackpad samples without restarting the same long trip every frame.
    clearTimeout(followTimer)
    followTimer = window.setTimeout(follow, Math.max(0, 120 - (performance.now() - lastMotion)))
  }

  function leave() {
    target = undefined
    if (mode === "follow") resume()
  }

  function startle(hide: boolean) {
    wake()
    enter(hide ? "hide" : "escape")
    const from = position()
    const right = from.x < 60
    burst.setAttribute("transform", `translate(${from.x} ${from.y})`)
    burst.getAnimations().forEach((a) => a.cancel())
    burst.animate(
      [
        { opacity: 1, translate: "0 0" },
        { opacity: 0, translate: reduce.matches ? "0 0" : "0 -18px" },
      ],
      { duration: 750 },
    )
    const to = hide ? { x: right ? 105 : 17, y: 51 } : { x: right ? 91 : 29, y: from.y > 30 ? 17 : 41 }
    const duration = move(to, 125, 300, "ease-out")
    timer = window.setTimeout(resume, duration + (hide ? 3000 : 650))
  }

  function feed(p: Point) {
    wake()
    enter("feed")
    const x = clamp(p.x, 22, 98)
    const y = clamp(p.y + 8, 16, x < 31 || x > 84 ? 30 : 51)
    const side = position().x < x ? 1 : -1
    const bites = food.map((pellet, i) => {
      const spot = { x: x + (i - 1) * side * 4, y: y + (i === 1 ? 2 : 0) }
      pellet.getAnimations().forEach((a) => a.cancel())
      pellet.style.visibility = "visible"
      pellet.style.transform = translate(spot)
      if (!reduce.matches)
        pellet.animate([{ transform: translate({ x, y: 2 }) }, { transform: translate(spot) }], {
          duration: 640 + i * 100,
          easing: "ease-out",
        })
      return { x: spot.x - 7.5 * side, y: spot.y }
    })
    function eat(i: number) {
      const duration = Math.max(180, move(bites[i], 65, i === 0 ? 700 : 220, "ease-in-out", side))
      timer = window.setTimeout(() => {
        food[i].style.visibility = "hidden"
        if (i + 1 < bites.length) eat(i + 1)
        else timer = window.setTimeout(resume, 350)
      }, duration)
    }
    eat(0)
  }

  function click(p: Point, rapid: boolean, keyboard: boolean) {
    const current = position()
    if (rapid) startle(true)
    else if (!keyboard && Math.abs(p.x - current.x) <= 8.5 && Math.abs(p.y - current.y) <= 5) startle(false)
    else feed(p)
  }

  reduce.addEventListener(
    "change",
    () => {
      trip?.finish()
      resume()
    },
    options,
  )
  fish.style.transform = translate({ x: count === 1 ? 60 : 26 + ((index * 41 + 17) % 68), y: 10 + lane * 42 })
  wake()
  resume()
  return {
    position,
    track,
    leave,
    click,
    feed,
    dispose: () => {
      controller.abort()
      clearTimeout(timer)
      clearTimeout(idle)
      clearTimeout(followTimer)
      trip?.cancel()
    },
  }
}
