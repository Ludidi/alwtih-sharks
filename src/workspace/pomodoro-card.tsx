import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react"
import { Pause, Play, RotateCcw } from "lucide-react"
import { toast } from "sonner"
import {
  advance,
  clockText,
  countToday,
  duration,
  minutes,
  readTimer,
  remaining,
  type Phase,
  type Timer,
} from "./pomodoro"
import { report } from "./shared"

type Action = Parameters<typeof advance>[1]
const Clock = createContext<{ timer: Timer; notice: string; send: (action: Action) => void } | null>(null)

// Keep the deadline mounted when the dashboard closes. Only a visible card ticks each second.
export function PomodoroProvider({
  storageKey,
  zh,
  children,
}: {
  storageKey: string
  zh: boolean
  children: ReactNode
}) {
  const [timer, setTimer] = useState(() => readTimer(localStorage.getItem(storageKey)))
  const [notice, announce] = useState("")
  const current = useRef(timer)
  function send(action: Action) {
    const before = current.current
    const next = advance(before, action, Date.now())
    if (next === before) return
    current.current = next
    setTimer(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
    } catch (error) {
      report(error)
    }
    if (before.end !== null && next.phase !== before.phase && before.end <= Date.now()) {
      const message =
        next.phase === "focus"
          ? zh
            ? "休息结束，可以开始下一轮专注了"
            : "Break over. Ready to focus?"
          : zh
            ? "专注完成，休息 " + minutes[next.phase] + " 分钟吧"
            : "Focus complete. Take a " + minutes[next.phase] + " minute break."
      announce(message)
      toast.success(message)
    } else announce("")
  }
  useEffect(() => {
    if (timer.end === null) return
    let timeout: number
    const check = () => {
      clearTimeout(timeout)
      if (current.current.end !== timer.end || timer.end === null) return
      const delta = timer.end - Date.now()
      if (delta <= 0) send("check")
      else timeout = window.setTimeout(check, Math.min(delta, duration(timer.phase)))
    }
    check()
    window.addEventListener("focus", check)
    document.addEventListener("visibilitychange", check)
    return () => {
      clearTimeout(timeout)
      window.removeEventListener("focus", check)
      document.removeEventListener("visibilitychange", check)
    }
  }, [timer, zh, storageKey])
  return <Clock.Provider value={{ timer, send, notice }}>{children}</Clock.Provider>
}

export function PomodoroCard({ zh }: { zh: boolean }) {
  const { timer, send, notice } = useContext(Clock)!
  const running = timer.end !== null
  const paused = !running && timer.remaining < duration(timer.phase)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => tick((t) => t + 1), 1000)
    return () => clearInterval(id)
  }, [timer.end])
  const now = Date.now()
  const left = remaining(timer, now)
  const completed = countToday(timer, now)
  const labels = zh
    ? { focus: "专注", short: "短休息", long: "长休息" }
    : { focus: "Focus", short: "Short break", long: "Long break" }
  const reset = zh ? "重置计时" : "Reset timer"
  const button = running
    ? zh
      ? "暂停"
      : "Pause"
    : paused
      ? zh
        ? "继续"
        : "Resume"
      : timer.phase === "focus"
        ? zh
          ? "开始专注"
          : "Start focus"
        : zh
          ? "开始休息"
          : "Start break"
  const Icon = running ? Pause : Play
  const progress = 1 - left / duration(timer.phase)
  return (
    <div className="flex flex-1 flex-col justify-evenly gap-3" data-pomodoro="">
      <div className="grid grid-cols-3 rounded-lg bg-muted/70 p-0.5">
        {(Object.keys(labels) as Phase[]).map((phase) => (
          <button
            key={phase}
            data-phase={phase}
            type="button"
            className="cursor-pointer rounded-md py-1.5 text-xs text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs disabled:cursor-default disabled:opacity-50"
            aria-pressed={phase === timer.phase}
            disabled={running && phase !== timer.phase}
            onClick={() => send(phase)}
          >
            {labels[phase]}
          </button>
        ))}
      </div>
      <div className="text-center">
        {notice && (
          <div role="status" className="text-xs text-muted-foreground">
            {notice}
          </div>
        )}
        <div
          role="timer"
          aria-label={labels[timer.phase]}
          className="text-[44px] leading-tight font-medium tracking-tight tabular-nums"
        >
          {clockText(left)}
        </div>
        <div className="mx-auto mt-2 h-1 max-w-48 overflow-hidden rounded-full bg-muted">
          <div
            className={"h-full rounded-full " + (timer.phase === "focus" ? "bg-blue-500" : "bg-emerald-500")}
            style={{ width: progress * 100 + "%" }}
          />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className="me-auto text-xs text-muted-foreground tabular-nums">
          {zh ? "今日专注 " + completed + " 轮" : completed + " today"}
        </span>
        <button
          type="button"
          title={reset}
          aria-label={reset}
          disabled={!running && !paused}
          onClick={() => send("reset")}
          className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-muted disabled:cursor-default disabled:opacity-40"
        >
          <RotateCcw size={15} />
        </button>
        <button
          data-timer-toggle=""
          type="button"
          onClick={() => send("toggle")}
          className="inline-flex h-8 min-w-24 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-foreground px-3 text-xs font-medium text-background hover:opacity-85"
        >
          <Icon size={13} fill="currentColor" />
          {button}
        </button>
      </div>
    </div>
  )
}
