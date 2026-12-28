import { useOverviewDrag } from "./overview-drag"
import { useDesktopCanvas } from "@alwith/module-desktop-shell/react"
import { ArrowRight, Pin } from "lucide-react"
import { useEffect, useRef, useState, type PointerEvent } from "react"
import { createPortal } from "react-dom"
import { dividerCursor, dividerPosition, minimum, paneWidth, type Panel } from "./layout"
import { togglePin } from "./default-layout"
import { releaseComposerFocus, useDefaults, savePreferences } from "./defaults"
import type { WorkbenchState } from "./pane"
import "./screens.css"

type Props = { w: WorkbenchState }
function Divider({ w }: Props) {
  const [pull, setPull] = useState<number | null>(null)
  const budget = useDesktopCanvas()?.budget
  const cursor = budget ? dividerCursor(w.layout, budget) : "ew-resize"
  const start = useRef<{ left: number; budget: number; ratio: number; pointer: number } | null>(null)
  function position(e: PointerEvent) {
    const origin = start.current
    if (!origin || origin.pointer !== e.pointerId) return
    return dividerPosition(w.layout, origin.budget, e.clientX - origin.left)
  }
  const dragging = pull !== null
  const handle = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!dragging) return
    const cancel = () => {
      const id = start.current?.pointer
      if (id !== undefined && handle.current?.hasPointerCapture(id)) handle.current.releasePointerCapture(id)
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel()
    }
    window.addEventListener("keydown", key)
    window.addEventListener("blur", cancel)
    return () => {
      window.removeEventListener("keydown", key)
      window.removeEventListener("blur", cancel)
    }
  }, [dragging])
  return (
    <>
      <div
        ref={handle}
        className="didi-divider"
        style={{ cursor }}
        data-no-drag=""
        role="separator"
        aria-orientation="vertical"
        title={w.zh ? "双击等宽分屏" : "Double-click to equalize widths"}
        onDoubleClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          w.resize(0.5)
        }}
        aria-label={w.zh ? "调整分屏" : "Resize split"}
        tabIndex={0}
        aria-valuenow={Math.round((w.layout.ratio ?? 0.5) * 100)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
          e.preventDefault()
          const ratio = (w.layout.ratio ?? 0.5) + (e.key === "ArrowLeft" ? -0.05 : 0.05)
          const budget =
            e.currentTarget.parentElement!.offsetWidth +
            e.currentTarget.parentElement!.previousElementSibling!.getBoundingClientRect().width
          w.resize(dividerPosition(w.layout, budget, budget * ratio).ratio)
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return
          e.preventDefault()
          releaseComposerFocus()
          const pane = e.currentTarget.parentElement!
          const a = pane.previousElementSibling!.getBoundingClientRect()
          const b = pane.getBoundingClientRect()
          start.current = {
            pointer: e.pointerId,
            left: a.left + e.clientX - b.left,
            budget: b.right - a.left,
            ratio: a.width / (b.right - a.left),
          }
          e.currentTarget.setPointerCapture(e.pointerId)
          setPull(0)
        }}
        onPointerMove={(e) => {
          const p = position(e)
          if (!p) return
          if (p.ratio !== w.layout.ratio) w.resize(p.ratio)
          setPull(p.progress)
        }}
        onPointerUp={(e) => {
          const p = position(e)
          if (!p) return
          const priorRatio = start.current?.ratio
          start.current = null
          setPull(null)
          if (p.commit && priorRatio !== undefined) w.collapseRight(priorRatio)
          else w.resize(p.ratio)
        }}
        onLostPointerCapture={() => {
          if (start.current) w.resize(start.current.ratio)
          start.current = null
          setPull(null)
        }}
      />
      {dragging &&
        createPortal(
          <div
            className="desktop-shell-drag-shield"
            data-drag="divider"
            aria-hidden="true"
            style={{ cursor }}
          />,
          document.body,
        )}
      {pull !== null && pull > 0 && (
        <div
          className="didi-transfer"
          data-active={pull === 1}
          style={{
            backgroundColor: `color-mix(in srgb, var(--color-blue-500) ${6 + pull * 14}%, transparent)`,
          }}
        >
          <span>
            <ArrowRight size={15} />
            {pull === 1
              ? w.zh
                ? "松开移至下一屏"
                : "Release to move to next screen"
              : w.zh
                ? "继续右拖移至下一屏"
                : "Drag further to move to next screen"}
          </span>
        </div>
      )}
    </>
  )
}

// Keep the original Atlas regions mounted while changing their order and width.
export function screenProps(w: WorkbenchState, panel: Panel) {
  const inPair = w.count === 2 && !w.later(panel) && w.visible(panel)
  return {
    min: minimum(panel),
    workspaceWidth: (budget: number, viewport: number) => paneWidth(w.layout, panel, budget, viewport),
    workspaceControls: inPair ? <SplitControls w={w} panel={panel} /> : null,
  }
}

function SplitControls({ w, panel }: Props & { panel: Panel }) {
  const canvas = useDesktopCanvas()
  const other = w.layout.panes[0] === panel ? w.layout.panes[1] : w.layout.panes[0]
  const [over, setOver] = useState(false)
  // The grip reserves space for the whole split, including while Atlas slides.
  const enabled = !!canvas?.visibleRegions.includes(panel) && !canvas.moving
  const title = w.zh ? "拖动交换左右位置" : "Drag to swap sides"
  function onOther(e: PointerEvent) {
    return (
      document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-screen-panel]")?.dataset
        .screenPanel === other
    )
  }
  return (
    <>
      {enabled && w.layout.panes[1] === panel && <Divider w={w} />}
      <button
        className="desktop-shell-pane-grip"
        disabled={!enabled}
        aria-hidden={!enabled}
        data-no-drag=""
        title={title}
        aria-label={title}
        data-over={over || undefined}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.preventDefault()
          releaseComposerFocus()
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) setOver(onOther(e))
        }}
        onPointerUp={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId) && onOther(e)) w.swap(panel, other)
          setOver(false)
        }}
        onLostPointerCapture={() => setOver(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            w.swap(panel, other)
          }
        }}
      />
    </>
  )
}

// Atlas replaces its thumbnail buttons on resize. Give each pin a sibling
// mount so clicking it never triggers the thumbnail's navigation or drag.
function usePinMounts(panes: Panel[]) {
  const [mounts, setMounts] = useState<{ id: Panel; host: HTMLElement; label: string }[]>([])
  useEffect(() => {
    const root = document.querySelector("[data-atlas]")
    if (!root) return
    let hosts: HTMLElement[] = []
    const clear = () => {
      for (const host of hosts) host.remove()
      hosts = []
    }
    const tiles = new MutationObserver(sync)
    function sync() {
      tiles.disconnect()
      clear()
      const overlay = root?.querySelector("[data-atlas-overview-overlay]")
      if (!overlay) {
        setMounts([])
        return
      }
      const next = []
      for (const tile of overlay.querySelectorAll<HTMLElement>("[data-atlas-overview-target]")) {
        const id = panes.find((p) => p === tile.dataset.atlasOverviewTarget)
        if (!id) continue
        const host = document.createElement("span")
        host.className = "overview-pin"
        host.style.left = Math.max(tile.offsetLeft, tile.offsetLeft + tile.offsetWidth - 32) + "px"
        host.style.top = tile.offsetTop + 6 + "px"
        tile.after(host)
        hosts.push(host)
        next.push({ id, host, label: tile.getAttribute("aria-label") || id })
      }
      setMounts(next)
      tiles.observe(overlay, { childList: true })
    }
    const observer = new MutationObserver(sync)
    observer.observe(root, { attributes: true, attributeFilter: ["data-atlas-overview"] })
    sync()
    return () => {
      observer.disconnect()
      tiles.disconnect()
      clear()
    }
  }, [panes])
  return mounts
}

export function WorkspaceOverlays({ w }: Props) {
  useOverviewDrag(w)
  const prefs = useDefaults()
  const mounts = usePinMounts(w.layout.panes)
  return (
    <>
      {mounts.map(({ id, host, label }) => {
        const pinned = prefs.pinned.includes(id)
        const title = (pinned ? (w.zh ? "取消固定" : "Unpin ") : w.zh ? "固定" : "Pin ") + label
        return createPortal(
          <button
            type="button"
            title={title}
            aria-label={title}
            aria-pressed={pinned}
            className="grid size-6 cursor-pointer place-items-center rounded-full bg-background text-muted-foreground shadow-sm hover:text-blue-500 aria-pressed:text-blue-500"
            onClick={() => savePreferences(togglePin(prefs, id))}
          >
            <Pin size={14} fill={pinned ? "currentColor" : "none"} />
          </button>,
          host,
          id,
        )
      })}
    </>
  )
}
