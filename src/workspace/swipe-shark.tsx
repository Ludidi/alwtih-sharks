import { useId, type RefObject } from "react"
import { createPortal } from "react-dom"
import { useSharkShape } from "./defaults"
import type { SharkShape } from "./swipe"

// One cell per pixel. Keep the moving tail separate, with its hinge at the waist.
const body = [
  "                            ",
  "           ###              ",
  "            #b##            ",
  "            #bbb#           ",
  "           ##bbb######      ",
  "         ##bbbhhhbbbbb##    ",
  "        #bbbhbbbbbb#h#bb##  ",
  "      ##bbbbbbbbbbb###bbb## ",
  "      bbbbbb#b#bbbbbbbb#bb# ",
  "      #bbbbb#b#bbbwwwwwwww# ",
  "       ##bbbbbbbww#w#w#w##  ",
  "         ##wwbbbwww#rr##    ",
  "           ##bb#wwww##      ",
  "           #bb######        ",
  "          #b##              ",
  "          ##                ",
]
const fin = ["##    ", "#b##  ", " #bb# ", "  #bb#", "   #bb", "  #bb#", " #bb# ", "#b##  ", "##    "]

// Batch same-colour cells into one path so the gesture updates just the gradient and tail.
function pixels(rows: string[]) {
  const paths = new Map<string, string>()
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ink = row[x]
      if (ink !== " ") paths.set(ink, (paths.get(ink) ?? "") + `M${x} ${y}h.84v.84h-.84Z`)
    }
  })
  return [...paths]
}

const bodyPixels = {
  white: pixels(body),
  hammerhead: pixels([
    "                     ####",
    "                    #bwh##",
    "            ##      #bb###",
    "             #b#     #bhb#",
    "             #bb#    #bhb#",
    "           ###bbb#####bhb#",
    "        ###bbbhhhhbbbbbhbb#",
    "      ##bbbhhbbbbbbbbbbbbbs#",
    "      bbbbbb#b#bbbbbbbbbbbs#",
    "      #bbbbb#b#bbbbwwwwwbb#",
    "       ###bbbbbbwwww###bb#",
    "          ##wbbbww## #bhb#",
    "            #bb###   #bhb#",
    "           #bb#     #bb###",
    "          #b##      #bwh##",
    "          ##         ####",
  ]),
  whale: pixels([
    "             ##",
    "             #b##",
    "             #bbb#####",
    "           ###hbbbhbbb###",
    "         ##bhbbbhbbbhbbbb#",
    "        #hbbbbhbbbhbbbhbhb#",
    "       #bbhbhbbbhbbb#h#bbb#",
    "      #bhbbbbbhbbbhb###bbw#",
    "      bbbbb#b#bbhbbbbbbw###",
    "      #bbhb#b#bbbbbbw##rrr#",
    "       #sbbbbbbwwwwwwww###",
    "        ##wbbbswwwwwwwwww#",
    "          #bbs#wwwwwwww##",
    "         #bbs# ########",
    "         #bb#",
    "          ##",
  ]),
}
const tailPixels = pixels(fin)
const width = 84

export function SharkPixels({ shape, preview = false }: { shape: SharkShape; preview?: boolean }) {
  const id = useId()
  const ink: Record<string, string> = {
    "#": "#112c52",
    b: `url(#${id})`,
    s: "#45678e",
    h: "#a7e4ff",
    w: "#edfaff",
    r: "#ff8298",
  }
  const paint = ([color, d]: [string, string]) => <path key={color} fill={ink[color]} d={d} />
  return (
    <svg
      aria-hidden="true"
      data-shark-shape={shape}
      width={width}
      height="48"
      viewBox="0 0 28 16"
      className="drop-shadow-[0_2px_3px_rgba(10,38,85,0.22)]"
    >
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2="27">
          <stop offset="0" stopColor="#1855df" />
          <stop offset={preview ? 0.73 : 0} stopColor="#207aff" />
          <stop offset={preview ? 1 : 0} stopColor="#45c3ff" />
          <stop offset={preview ? 1 : 0} stopColor="#a9b9cc" />
        </linearGradient>
      </defs>
      <g transform="translate(0 4)">
        <g data-tail="">{tailPixels.map(paint)}</g>
      </g>
      {bodyPixels[shape].map(paint)}
    </svg>
  )
}

export function SwipeShark({ element }: { element: RefObject<HTMLDivElement | null> }) {
  const shape = useSharkShape()
  return createPortal(
    <div
      aria-hidden="true"
      ref={element}
      hidden
      className="pointer-events-none fixed top-1/2 z-50 select-none"
    >
      <SharkPixels shape={shape} />
    </div>,
    document.body,
  )
}

// Keep high-frequency updates outside React. Only schedule frames while the
// shark is moving, catching up to the finger, or finishing its exit.
export function sharkMotion(node: HTMLDivElement) {
  const stops = node.querySelectorAll("stop")
  const tail = node.querySelector("[data-tail]")!
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")
  let frame = 0,
    last = 0,
    lastInput = 0,
    phase = 0,
    speed = 0
  let side = 1,
    target = 0,
    progress = 0,
    reveal = 0,
    scale = 1
  let exit: { start: number; commit: boolean } | null = null

  function hide() {
    cancelAnimationFrame(frame)
    frame = 0
    node.hidden = true
    delete node.dataset.swipePreview
    delete node.dataset.swipeState
    exit = null
    phase = speed = target = progress = reveal = last = lastInput = 0
    scale = 1
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw)
  }
  function draw(now: number) {
    frame = 0
    const dt = last ? Math.min(40, Math.max(1, now - last)) : 16
    last = now
    const ease = reduced.matches ? 1 : 1 - Math.exp(-dt / 30)
    const ready = target >= 1
    const size = ready && !reduced.matches ? 1.12 : 1
    const duration = exit?.commit ? 180 : 220
    const t = exit ? Math.max(0, (now - exit.start) / duration) : 0
    if (t >= 1) return hide()
    const retreat = exit && !exit.commit ? Math.pow(1 - t, 3) : 1
    const fill = target * retreat
    progress += (fill - progress) * ease
    reveal += (1 - reveal) * ease
    scale += (size - scale) * ease
    if (Math.abs(progress - fill) < 0.001) progress = fill
    const swimming = !reduced.matches && (exit?.commit || (!exit && now - lastInput < 48))
    if (swimming) phase += dt * (exit ? 0.04 : 0.016 + 0.016 * speed)
    tail.setAttribute("transform", `rotate(${Math.sin(phase) * 19} 6 4.5)`)
    const front = progress * 1.15
    stops[1].setAttribute("offset", String(Math.max(0, front - 0.28)))
    stops[2].setAttribute("offset", String(Math.max(0, front - 0.15)))
    stops[3].setAttribute("offset", String(Math.min(1, front)))
    const enter = 1 - Math.pow(1 - Math.min(1, progress / 0.25), 2)
    const inset = reduced.matches
      ? 12
      : -width + (width + 16 + 16 * progress) * reveal * (0.32 + 0.68 * enter)
    const out = exit ? (exit.commit ? t * t : 1 - retreat) : 0
    const x = side * ((reduced.matches ? 0 : (width + 38) * out) - inset)
    node.style.transform = `translate3d(${x}px,-50%,0) scale(${side * scale},${scale})`
    node.style.opacity = String((0.58 + 0.42 * enter) * reveal * (1 - out))
    if (exit || swimming || progress !== fill || reveal < 0.999 || Math.abs(size - scale) > 0.001) schedule()
  }
  function move(direction: number, amount: number) {
    if (exit || side !== direction) hide()
    if (node.hidden) {
      side = direction
      node.style.left = side < 0 ? "0" : "auto"
      node.style.right = side > 0 ? "0" : "auto"
      node.style.opacity = "0"
      node.dataset.swipePreview = side < 0 ? "left" : "right"
      node.hidden = false
    }
    const now = performance.now()
    speed = Math.min(1, (Math.abs(amount - target) * 220) / Math.max(8, now - lastInput))
    lastInput = now
    target = amount
    node.dataset.swipeState = amount >= 1 ? "armed" : "tracking"
    schedule()
  }
  function finish(commit: boolean) {
    if (node.hidden || exit) return
    if (reduced.matches) return hide()
    exit = { start: performance.now(), commit }
    node.dataset.swipeState = commit ? "complete" : "return"
    schedule()
  }
  return { move, finish, hide }
}
