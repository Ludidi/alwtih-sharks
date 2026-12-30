import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Mic, MicOff, PhoneOff, ChevronDown, ArrowDown, ShieldCheck, ShieldAlert } from "lucide-react"
import { LiveIcon } from "./live-icon"
import { invoke } from "@tauri-apps/api/core"
import { livePreferences, quickStart } from "./live-preferences"
import { toast } from "sonner"
import { LiveConsent } from "./live-consent"
import { shareScreen } from "./live-screen"
import { claimVoice, releaseVoice, errors } from "./voice-state"
import type { CallUI } from "./realtime"
import type { Line } from "./transcript"

export function useSidebarLive(account: string, zh: boolean) {
  const l = (cn: string, en: string) => (zh ? cn : en)
  const [paused, setPaused] = useState(false)
  const [working, setWorking] = useState(false)
  const [detached, setDetached] = useState(false)
  const opening = useRef(0)
  const [consent, setConsent] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState("")
  const [active, setActive] = useState(false)
  const [expanded, setExpanded] = useState(true)
  const [saving, setSaving] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [muted, setMuted] = useState(false)
  const [state, setState] = useState<Parameters<CallUI["state"]>[0]>("connecting")
  const [lines, setLines] = useState<Line[]>([])
  const op = useRef<{ controller: AbortController; call?: ReturnType<typeof shareScreen> } | null>(null)
  const view = useRef<HTMLDivElement>(null)
  const stop = () => op.current?.controller.abort()
  useEffect(() => {
    setConsent(false)
    window.addEventListener("pagehide", stop)
    return () => {
      opening.current++
      window.removeEventListener("pagehide", stop)
      stop()
    }
  }, [account])
  useEffect(() => {
    if (!detached && view.current) view.current.scrollTop = view.current.scrollHeight
  }, [lines, expanded, detached, notice, confirming])
  async function openLive() {
    if (active) {
      setExpanded(true)
      op.current?.call?.show()
      return
    }
    const id = ++opening.current
    try {
      const flags = await livePreferences(account)
      if (id !== opening.current) return
      if (flags & 1) {
        const permissions = await invoke<Parameters<typeof quickStart>[1]>("live_permissions", {
          request: "check",
        })
        if (id !== opening.current) return
        const start = quickStart(flags, permissions)
        if (start) {
          begin(start.save, start.display, start.proactive)
          return
        }
      }
    } catch {
      /* Fall back to the full consent dialog if native preferences are inaccessible. */
    }
    if (id === opening.current) setConsent(true)
  }
  function begin(save: boolean, display: number, proactive: boolean) {
    setDetached(false)
    setPaused(false)
    setWorking(false)
    setNotice("")
    const controller = new AbortController()
    if (!claimVoice(controller)) {
      toast.error(l("请先结束当前语音通话或听写", "End the current call or dictation first"))
      return
    }
    setConsent(false)
    setMuted(false)
    setSharing(false)
    setSaving(save)
    setState("connecting")
    setActive(true)
    setExpanded(true)
    function end(error?: string) {
      if (op.current?.controller === controller) {
        op.current = null
        releaseVoice(controller)
        setActive(false)
        setLines([])
      }
      if (error) toast.error(l(...(errors[error] ?? errors.connection)))
    }
    const current: NonNullable<typeof op.current> = { controller }
    op.current = current
    try {
      current.call = shareScreen(
        controller,
        { lines: setLines, state: setState, end },
        save,
        setSharing,
        account,
        display,
        zh,
        proactive,
        setNotice,
        setMuted,
        setConfirming,
        setPaused,
        setWorking,
      )
    } catch {
      controller.abort()
      end("display")
    }
  }
  const status = {
    connecting: l("正在连接…", "Connecting…"),
    listening: l("正在聆听", "Listening"),
    speaking: l("正在朗读", "Speaking"),
    thinking: l("正在回答", "Responding"),
    muted: l("已静音", "Muted"),
  }
  const action = {
    key: "sharks-live",
    icon: <LiveIcon className={active ? "text-blue-500" : undefined} />,
    label: active ? l("Sharks Live · 通话中", "Sharks Live · Active") : "Sharks Live",
    onClick: () => void openLive(),
  }
  const phase = confirming
    ? l("待确认", "Approval")
    : paused
      ? l("已暂停", "Paused")
      : working
        ? l("执行中", "Working")
        : sharing
          ? status[state]
          : l("正在准备…", "Preparing…")
  const history = lines.filter((line) => line.text.trim())
  return {
    action,
    overlay: consent ? (
      <LiveConsent account={account} zh={zh} cancel={() => setConsent(false)} begin={begin} />
    ) : active ? (
      createPortal(
        <aside className="fixed bottom-10 left-3 z-50 flex max-h-[calc(100vh-4rem)] w-[min(360px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border bg-popover text-xs text-popover-foreground shadow-lg">
          <div className="flex shrink-0 items-center gap-1 px-3 py-2">
            <button
              type="button"
              className="flex min-w-0 items-center gap-1.5 font-semibold"
              aria-expanded={expanded}
              onClick={() => {
                setExpanded(!expanded)
                setDetached(false)
              }}
            >
              <LiveIcon size={16} className="text-blue-500" />
              Sharks Live
              <ChevronDown size={13} className={expanded ? "" : "rotate-180"} />
            </button>
            <span
              role="status"
              className={
                "ms-auto flex items-center gap-1 rounded-full px-2 py-1 text-[11px] " +
                (confirming
                  ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"
                  : paused || muted
                    ? "bg-muted text-muted-foreground"
                    : working
                      ? "bg-blue-500/10 text-blue-600"
                      : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400")
              }
            >
              <span className="size-1.5 rounded-full bg-current" />
              {phase}
            </span>
            <button
              type="button"
              className="rounded-lg p-2 hover:bg-muted disabled:opacity-40"
              disabled={state === "connecting" || paused}
              aria-label={muted ? l("取消静音", "Unmute") : l("静音", "Mute")}
              onClick={() => op.current?.call?.mute(!muted)}
            >
              {muted ? <MicOff size={15} /> : <Mic size={15} />}
            </button>
            <button
              type="button"
              className="rounded-lg bg-red-500/10 p-2 text-red-500 hover:bg-red-500/20"
              aria-label={l("停止共享", "Stop sharing")}
              onClick={stop}
            >
              <PhoneOff size={15} />
            </button>
          </div>
          {confirming && (
            <button
              type="button"
              className="mx-3 mb-2 rounded-lg bg-amber-500/10 p-2 text-amber-700 dark:text-amber-400"
              onClick={() => op.current?.call?.show()}
            >
              {l("有操作等待确认 · 显示悬浮条 ↗", "Approval pending · Show bar ↗")}
            </button>
          )}
          {expanded && (
            <>
              {(history.length > 0 || notice) && (
                <div
                  ref={view}
                  role="log"
                  onScroll={(e) => {
                    const v = e.currentTarget
                    setDetached(v.scrollHeight - v.scrollTop - v.clientHeight > 24)
                  }}
                  className="max-h-[min(34vh,300px)] min-h-0 space-y-3 overflow-y-auto overscroll-contain border-t px-3.5 py-3 text-[13px] leading-relaxed"
                >
                  {history.map((line) => (
                    <div
                      key={line.id}
                      aria-label={line.role === "user" ? l("你", "You") : "AI"}
                      className={
                        "whitespace-pre-wrap wrap-anywhere " +
                        (line.role === "user"
                          ? "ms-auto w-fit max-w-[86%] rounded-xl rounded-br-sm bg-blue-500/10 px-3 py-1.5"
                          : "me-3")
                      }
                    >
                      {line.text}
                      {!line.done && (
                        <span className="ms-1 inline-block h-3 w-0.5 animate-pulse bg-blue-500" />
                      )}
                    </div>
                  ))}
                  {notice && !confirming && (
                    <div
                      role="status"
                      className="whitespace-pre-wrap wrap-anywhere border-s-2 border-blue-500/50 ps-2.5 text-xs text-muted-foreground"
                    >
                      {notice}
                    </div>
                  )}
                </div>
              )}
              {detached && (
                <button
                  type="button"
                  onClick={() => setDetached(false)}
                  className="mx-auto flex items-center gap-1 py-1 text-blue-500"
                >
                  <ArrowDown size={13} />
                  {l("回到最新", "Jump to latest")}
                </button>
              )}
              <div className="flex shrink-0 items-center gap-1.5 border-t px-3.5 py-2 text-[11px] text-muted-foreground">
                {saving ? <ShieldAlert className="text-amber-500" size={13} /> : <ShieldCheck size={13} />}
                {saving ? l("正在保存画面", "Saving images") : l("不保存画面", "No saved images")}
                <span className="ms-auto">{l("Esc 中断 · 双按停止", "Esc interrupts · Twice stops")}</span>
              </div>
            </>
          )}
        </aside>,
        document.body,
      )
    ) : null,
  }
}
