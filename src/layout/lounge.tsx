import { VibemonLounge } from "@alwith/module-auth/vibemon/react"
import {
  isStationFullyVisible,
  readVisibleStation,
  stationDefaults,
  StationDragGeneration,
} from "@nyssance/atlas/station"
import { platform } from "@tauri-apps/plugin-os"
import { listen } from "@tauri-apps/api/event"
import { getCurrentWindow, Window } from "@tauri-apps/api/window"
import { useEffect, useRef, useState, type ComponentProps } from "react"
import { toast } from "sonner"

import { requestVibemon } from "../auth/vibemon"
import { droppedInLounge } from "./lounge-drop"

export function Lounge(props: Pick<ComponentProps<typeof VibemonLounge>, "active" | "onOpenCenter" | "onSend">) {
  const pane = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const generation = new StationDragGeneration()
    let disposed = false
    let drag: number | undefined
    const report = (error: unknown) => {
      if (!disposed) toast.error(error instanceof Error ? error.message : String(error))
    }
    async function finish(id: number) {
      const element = pane.current
      if (!element || !isStationFullyVisible(element)) return
      const pet = await Window.getByLabel("vibemon")
      if (!pet || !(await pet.isVisible())) return
      const main = getCurrentWindow()
      const [position, size, station, scaleRatio] = await Promise.all([
        pet.outerPosition(),
        pet.outerSize(),
        readVisibleStation(
          main,
          element,
          window.devicePixelRatio,
          stationDefaults,
          getComputedStyle(element).direction === "rtl" ? "rtl" : "ltr",
        ),
        platform() === "macos"
          ? Promise.all([main.scaleFactor(), pet.scaleFactor()]).then(([a, b]) => a / b)
          : 1,
      ])
      if (!generation.isCurrent(id) || !station || !isStationFullyVisible(element)) return
      const bounds = { x: position.x, y: position.y, width: size.width, height: size.height }
      if (droppedInLounge(bounds, station, scaleRatio)) await requestVibemon("close-vibemon")
    }
    const subscriptions = [
      listen("vibemon:drag-start", () => {
        if (disposed) return
        drag = generation.begin()
        setDragging(true)
      }),
      listen("vibemon:drag-end", () => {
        if (disposed || drag === undefined) return
        const id = drag
        drag = undefined
        setDragging(false)
        void finish(id).catch(report)
      }),
    ]
    for (const subscription of subscriptions) void subscription.catch(report)
    return () => {
      disposed = true
      generation.invalidate()
      for (const subscription of subscriptions) void subscription.then((stop) => stop(), report)
    }
  }, [])

  return (
    <div ref={pane} className="relative min-h-0 flex-1">
      <VibemonLounge {...props} dropTarget={dragging} />
    </div>
  )
}
