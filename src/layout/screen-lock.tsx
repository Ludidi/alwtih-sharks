import { useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"
import { LockKeyhole, LockKeyholeOpen } from "lucide-react"
import { useSessionNavigationState } from "@alwith/module-chat/session-list"
import { useClient } from "../client"
import { setLocked, taskSharks, useLockState } from "./lock-state"
import { report } from "../workspace/shared"
import "./screen-lock.css"

export function screenLocked() {
  return !!document.querySelector("dialog[data-screen-lock][open]")
}

function Ocean() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const order = useSessionNavigationState((state) => state.activityOrder)
  const runs = useClient((state) => state.runStates)
  const terminal = useLockState((state) => state.terminal)
  const extras = useMemo(() => taskSharks(order, runs, terminal), [order, runs, terminal])
  const current = useRef(extras)
  const ocean = useRef<import("../vendor/ascii-sharks/engine").OceanEngine | null>(null)
  useEffect(() => {
    current.current = extras
    ocean.current?.setExtras(extras)
  }, [extras])
  useEffect(() => {
    let disposed = false
    void import("../vendor/ascii-sharks/engine")
      .then(({ OceanEngine }) => {
        if (disposed || !canvas.current) return
        ocean.current = new OceanEngine(
          canvas.current,
          [
            { kind: "hammerhead", size: 1 },
            { kind: "classic", size: 0.82 },
            { kind: "mako", size: 0.7 },
          ],
          { fish: 64, pointer: false, contain: true },
        )
        ocean.current.setExtras(current.current)
      })
      .catch(report)
    return () => {
      disposed = true
      ocean.current?.destroy()
      ocean.current = null
    }
  }, [])
  return (
    <canvas
      data-task-sharks={extras.length}
      ref={canvas}
      aria-hidden="true"
      className="absolute inset-0 size-full font-mono"
    />
  )
}

function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <time className="text-6xl font-light tracking-tight tabular-nums">
      {now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
    </time>
  )
}

export function ScreenLock() {
  const { i18n } = useTranslation()
  const zh = i18n.language.startsWith("zh")
  const label = zh ? "锁屏" : "Lock screen"
  const dialog = useRef<HTMLDialogElement>(null)
  const locked = useLockState((state) => state.locked)
  useEffect(() => () => setLocked(false), [])

  return (
    <>
      <button
        type="button"
        data-lock-trigger=""
        aria-label={label}
        title={label}
        className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:text-foreground"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          dialog.current?.showModal()
          setLocked(true)
        }}
      >
        <LockKeyhole className="size-4" />
      </button>
      {createPortal(
        <dialog
          ref={dialog}
          data-screen-lock=""
          aria-label={zh ? "界面已锁定" : "Screen locked"}
          onCancel={(event) => event.preventDefault()}
          onClose={() => setLocked(false)}
          onContextMenu={(event) => event.preventDefault()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => event.preventDefault()}
        >
          {locked && <Ocean />}
          <div
            data-tauri-drag-region=""
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-10 select-none"
          />
          <div className="relative flex flex-col items-center gap-5">
            {locked && <Clock />}
            <button
              type="button"
              className="flex h-9 items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 text-sm text-white backdrop-blur-md hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
              onClick={() => dialog.current?.close()}
            >
              <LockKeyholeOpen className="size-4" />
              {zh ? "解锁" : "Unlock"}
            </button>
          </div>
        </dialog>,
        document.body,
      )}
    </>
  )
}
