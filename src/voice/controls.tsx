import { useComposer } from "@alwith/module-chat/conversation"
import { AudioLinesIcon, MicIcon, MicOffIcon, PhoneOffIcon, CheckIcon, XIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { client, useClient } from "../client"
import { listen, recognizer } from "./speech"
import { handsFree } from "./handsfree"
import { realtime, type CallUI } from "./realtime"
import type { Line } from "./transcript"

type Mode = "dictate" | "chat" | "live"
type Status = Parameters<CallUI["state"]>[0]
type Operation = { controller: AbortController; finish?: () => void; call?: ReturnType<typeof realtime> }
const errors: Record<string, [string, string]> = {
  "not-allowed": [
    "请在系统设置中允许麦克风和语音识别。",
    "Allow microphone and speech recognition in system settings.",
  ],
  "service-not-allowed": ["系统听写未启用或不可用。", "System dictation is disabled or unavailable."],
  "audio-capture": ["无法访问麦克风，请检查设备与权限。", "Check your microphone and permissions."],
  "no-speech": ["没有听到语音。", "No speech detected."],
  network: ["语音识别网络连接失败。", "Speech recognition network error."],
  edited: ["草稿已更改，已停止听写。", "Draft changed. Dictation stopped."],
  unsupported: ["当前系统不支持此语音功能。", "Voice mode unavailable on this system."],
  connection: [
    "实时通话失败，请检查连接及账号的语音权限。",
    "Check your connection and account access to realtime voice.",
  ],
  timeout: ["实时通话连接超时。", "Realtime connection timed out."],
  turn: ["语音问答已中断，请检查当前会话。", "Voice chat interrupted. Check the conversation."],
  action: ["会话需要你确认，语音问答已结束。", "Voice chat ended for a pending action."],
  busy: ["当前会话忙，请等待回复完成。", "Wait for the current response."],
  playback: ["无法播放回答，请检查音频输出。", "Audio playback failed."],
  "stop-failed": ["已关闭麦克风，未能确认服务端停止。", "Microphone closed. Server stop not confirmed."],
}
export function VoiceActions({
  host,
  visible,
  setCalling,
}: {
  host: HTMLDivElement | null
  visible: boolean
  setCalling: (v: boolean) => void
}) {
  const { i18n } = useTranslation()
  const zh = i18n.language.startsWith("zh")
  const l = (cn: string, en: string) => (zh ? cn : en)
  const ctx = useComposer()
  const { session, interruptRef } = ctx
  const connected = useClient((s) => s.connection === "ready")
  const [menu, setMenu] = useState(false)
  const [mode, setMode] = useState<Mode | null>(null)
  const [lines, setLines] = useState<Line[]>([])
  const [status, setStatus] = useState<Status>("connecting")
  const [muted, setMuted] = useState(false)
  const [expanded, setExpanded] = useState(true)
  const op = useRef<Operation | null>(null)
  const view = useRef<HTMLDivElement>(null)
  const bottom = useRef(true)
  const ready = visible && connected && ctx.inputReady && !ctx.sending && !ctx.shellMode
  const canTalk = ready && session.state === "idle" && ctx.ready
  const state = {
    connecting: l("正在连接…", "Connecting…"),
    listening: l("正在聆听", "Listening"),
    speaking: l("正在朗读", "Speaking"),
    thinking: l("正在回答", "Responding"),
    muted: l("已静音", "Muted"),
  }
  const stop = () => op.current?.controller.abort()
  useEffect(() => {
    if (!visible || !connected || !session.attached) {
      stop()
      setMenu(false)
    }
    return stop
  }, [visible, connected, session.attached, session.id])
  useEffect(() => {
    const close = () => {
      if (document.hidden) stop()
    }
    window.addEventListener("pagehide", stop)
    document.addEventListener("visibilitychange", close)
    return () => {
      window.removeEventListener("pagehide", stop)
      document.removeEventListener("visibilitychange", close)
    }
  }, [])
  useEffect(() => {
    if (mode !== "dictate") return
    interruptRef.current = stop
    return () => {
      if (interruptRef.current === stop) interruptRef.current = null
    }
  }, [mode, interruptRef])
  useEffect(() => {
    if (view.current && bottom.current) view.current.scrollTop = view.current.scrollHeight
  }, [lines, expanded])
  function start(kind: Mode) {
    if (op.current || !ready || (kind !== "dictate" && !canTalk)) return
    const controller = new AbortController()
    const current: Operation = { controller }
    op.current = current
    setMode(kind)
    setMenu(false)
    setMuted(false)
    setStatus("connecting")
    setCalling(kind !== "dictate")
    if (kind !== "dictate") {
      setLines([])
      setExpanded(true)
      bottom.current = true
    }
    const lang = zh ? "zh-CN" : "en-US"
    function end(error?: string) {
      if (op.current !== current) {
        if (error === "stop-failed") toast.error(l(...errors[error]))
        return
      }
      op.current = null
      setMode(null)
      setCalling(false)
      if (kind === "live") setLines((prev) => prev.map((line) => ({ ...line, done: true })))
      if (kind === "chat") setLines([])
      if (error) toast.error(l(...(errors[error] ?? errors.unsupported)))
    }
    const ui = { lines: setLines, state: setStatus, end }
    try {
      if (kind === "dictate") {
        setStatus("listening")
        current.finish = listen(
          recognizer(),
          lang,
          controller.signal,
          () => {},
          (text) => end(text ? undefined : "no-speech"),
          end,
          ctx.draft,
        )
        controller.signal.addEventListener("abort", () => end(), { once: true })
      } else {
        current.call =
          kind === "chat"
            ? handsFree(client, session.id, lang, controller.signal, ui)
            : realtime(client, session.id, controller.signal, ui)
      }
    } catch {
      end(kind === "live" ? "connection" : "unsupported")
      controller.abort()
    }
  }
  const dictating = mode === "dictate"
  const title = l("语音输入", "Dictate")
  const talk = l("语音聊天", "Voice chat")
  return (
    <>
      {!mode && (
        <>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 rounded-full"
            title={title}
            aria-label={title}
            disabled={!ready}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => start("dictate")}
          >
            <MicIcon />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 rounded-full"
            aria-label={talk}
            title={talk}
            aria-expanded={menu}
            disabled={!canTalk}
            onClick={() => setMenu(!menu)}
          >
            <AudioLinesIcon />
          </Button>
        </>
      )}
      {dictating && (
        <>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7"
            aria-label={l("取消听写", "Cancel dictation")}
            onClick={stop}
          >
            <XIcon />
          </Button>
          <Button
            type="button"
            size="icon"
            className="size-7 rounded-full"
            aria-label={l("完成听写", "Finish dictation")}
            onClick={() => op.current?.finish?.()}
          >
            <CheckIcon />
          </Button>
        </>
      )}
      {host &&
        createPortal(
          <>
            {menu && (
              <div className="mb-2 rounded-2xl border bg-background p-2 shadow-sm">
                <button
                  type="button"
                  className="block w-full rounded-xl p-2 text-start hover:bg-muted"
                  onClick={() => start("chat")}
                >
                  <strong>{l("当前模型 · 语音问答", "Voice chat · current model")}</strong>
                  <span className="block text-xs text-muted-foreground">
                    {l(
                      "系统听写会自动发送到本会话，沿用当前权限，回答完成后朗读。",
                      "Auto-send system dictation here with current permissions and read replies aloud.",
                    )}
                  </span>
                </button>
                <button
                  type="button"
                  className="block w-full rounded-xl p-2 text-start hover:bg-muted"
                  onClick={() => start("live")}
                >
                  <strong>{l("实时通话 · Codex", "Realtime call · Codex")}</strong>
                  <span className="block text-xs text-muted-foreground">
                    {l(
                      "向 Codex 实时语音服务发送麦克风音频，双方字幕显示在这里。需要账号支持。",
                      "Send microphone audio to Codex Realtime with live captions. Requires account access.",
                    )}
                  </span>
                </button>
              </div>
            )}
            {mode && (
              <div className="mb-1 flex min-h-9 items-center gap-2 text-xs">
                <AudioLinesIcon className="size-4 text-emerald-600" />
                <span role="status">
                  {dictating ? l("听写中 · 完成后可编辑", "Dictating · edit before sending") : state[status]}
                </span>
                <span className="flex-1" />
                {dictating ? (
                  <Button type="button" size="sm" variant="ghost" onClick={() => op.current?.finish?.()}>
                    {l("完成听写", "Finish dictation")}
                  </Button>
                ) : (
                  <>
                    {(mode === "live" || status === "speaking") && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => op.current?.call?.interrupt()}
                      >
                        {l("打断", "Interrupt")}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-pressed={muted}
                      onClick={() => {
                        op.current?.call?.mute(!muted)
                        setMuted(!muted)
                      }}
                    >
                      {muted ? <MicOffIcon /> : <MicIcon />}
                      {muted ? l("取消静音", "Unmute") : l("静音", "Mute")}
                    </Button>
                    <Button type="button" size="sm" variant="destructive" onClick={stop}>
                      <PhoneOffIcon />
                      {l("结束", "End")}
                    </Button>
                  </>
                )}
              </div>
            )}
            {!!lines.length && (
              <>
                {!mode && (
                  <button
                    className="text-xs text-muted-foreground"
                    type="button"
                    onClick={() => setExpanded(!expanded)}
                  >
                    {expanded ? l("收起通话字幕", "Hide captions") : l("查看通话字幕", "Show captions")}
                  </button>
                )}
                {expanded && (
                  <div
                    ref={view}
                    role="log"
                    aria-label={l("实时字幕", "Live captions")}
                    onScroll={(e) => {
                      const t = e.currentTarget
                      bottom.current = t.scrollHeight - t.clientHeight - t.scrollTop < 40
                    }}
                    className="mb-2 max-h-[28vh] space-y-2 overflow-y-auto py-2"
                  >
                    {lines.map((line) => (
                      <div
                        key={line.id}
                        className={
                          line.role === "user"
                            ? "ms-auto w-fit max-w-[85%] rounded-2xl bg-muted px-3 py-2"
                            : "me-auto max-w-[95%] py-1"
                        }
                      >
                        <span className="block text-xs text-muted-foreground">
                          {line.role === "user" ? l("你", "You") : "AI"}
                        </span>
                        <span className="whitespace-pre-wrap wrap-anywhere">
                          {line.text}
                          {!line.done && " …"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </>,
          host,
        )}
    </>
  )
}
