import { memo, useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import { aquariumMotion } from "./aquarium-motion"
import { fishPath, pixelPath, pixelScale, templateFish, useFish } from "./fish-data"
import "./aquarium.css"

const sprite = (lines: string[]) => <path d={pixelPath(lines)} />

const kelp = sprite([
  "    #",
  "   ##",
  "   ##",
  "   ##",
  "    ##   #",
  "    ##  ##",
  "#   ##  ##",
  "##  ## ##",
  " ## #  #",
  "  ### ##",
  "   ####",
  "    ##  ##",
  "   ##  ##",
  "  ### ##",
  "  #####",
  "   ##",
  "   ##",
])

const coral = sprite([
  "     #",
  " #   ##   #",
  " ##  ##  ##",
  " ##  ##  ##",
  "  ########",
  "    ##",
  " #  ##   #",
  " ## ##  ##",
  "  #######",
  "   ###",
  "    ##",
  "   ###",
])

const rock = sprite(["    #####", "  ##    ##", " #   #   ##", " #  #  # ##", "# # # ######", "############"])

const star = sprite(["   #", "   #", "#######", " ## ##", "  ###", " ## ##"])

export const Aquarium = memo(function Aquarium() {
  const ref = useRef<SVGSVGElement>(null)
  const { i18n } = useTranslation()
  const custom = useFish()
  useEffect(() => aquariumMotion(ref.current!), [custom])
  return (
    <button
      type="button"
      className="sidebar-aquarium"
      aria-label={i18n.language.startsWith("zh") ? "给小鱼喂食" : "Feed the fish"}
    >
      <svg
        ref={ref}
        aria-hidden="true"
        viewBox="0 0 120 84"
        preserveAspectRatio="none"
        shapeRendering="crispEdges"
        fill="currentColor"
        width="100%"
        height="100%"
      >
        <g fill="none" stroke="currentColor" strokeWidth=".8">
          <g className="tank-bubbles">
            <rect x="21" y="40" width="2" height="2" />
            <rect x="24" y="33" width="3" height="3" />
            <rect x="22" y="28" width="1" height="1" />
          </g>
          <g className="tank-bubbles" style={{ animationDelay: "-3s" }}>
            <rect x="94" y="46" width="3" height="3" />
            <rect x="99" y="40" width="1" height="1" />
            <rect x="95" y="35" width="2" height="2" />
          </g>
        </g>
        {[{ id: "builtin", pixels: templateFish }, ...custom].map(({ id, pixels }) => (
          <g key={id} data-resident="">
            <g className="tank-food">
              {[0, 1, 2].map((i) => (
                <rect key={i} x="-0.8" y="-0.8" width="1.6" height="1.6" />
              ))}
            </g>
            <g className="tank-burst" stroke="currentColor" strokeWidth=".8" fill="none">
              <rect x="-4" y="-3" width="2" height="2" />
              <rect x="1" y="-7" width="3" height="3" />
              <rect x="6" y="-2" width="1" height="1" />
            </g>
            <g className="tank-fish">
              <g transform="translate(-7.5 -4)">
                <path transform={`scale(${1 / pixelScale})`} d={fishPath(pixels)} />
                <rect x="-1" y="-1" width="17" height="10" fill="transparent" />
              </g>
              <path
                className="tank-sleep"
                d="M6 -11h4v1H9v1H8v1h2v1H6v-1h1v-1h1v-1H6Z M12 -18h5v1h-1v1h-1v1h-1v1h3v1h-5v-1h1v-1h1v-1h1v-1h-3Z"
              />
            </g>
          </g>
        ))}
        <g transform="translate(8 35) scale(1.7)">{kelp}</g>
        <g transform="translate(117 32) scale(-2 2)">{kelp}</g>
        <g transform="translate(98 46) scale(-1.3 1.3)">{kelp}</g>
        <g transform="translate(17 50)">{coral}</g>
        <path d="M22 63h9v1h-9ZM31 64h13v1H31ZM44 65h25v1H44ZM69 64h12v1H69ZM81 63h17v1H81Z" />
        <g transform="translate(1 56) scale(1.6)">{rock}</g>
        <g transform="translate(18 60)">{rock}</g>
        <g transform="translate(97 55) scale(2)">{rock}</g>
        <g transform="translate(90 49) scale(1.5)">{coral}</g>
        <g transform="translate(78 62)">{rock}</g>
        <g transform="translate(33 56) scale(.65)">{kelp}</g>
        <g transform="translate(60 66)">{star}</g>
        <path d="M9 72h4v1H9ZM24 69h2v1h-2ZM46 72h3v1h-3ZM74 70h2v1h-2ZM96 74h3v1h-3ZM109 70h2v1h-2ZM37 75h2v1h-2ZM82 75h2v1h-2Z" />
        <path d="M16 68h3v1h-3ZM39 69h2v1h-2ZM53 71h3v1h-3ZM89 69h3v1h-3ZM104 68h3v1h-3Z" />
      </svg>
    </button>
  )
})
