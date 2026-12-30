import { MotionGate, framePacket } from "./live-motion"
import { Channel, invoke } from "@tauri-apps/api/core"
import { useLockState } from "../layout/lock-state"
import { realtime, type CallUI } from "./realtime"
import type { Line, VoiceEvent } from "./transcript"

type Request = {
  type: "capture"
  wait: boolean
  id: number
  executed?: boolean
  ackOnly?: boolean
  verify?: boolean
  failure?: string
}
type Event =
  | { type: "ready" }
  | { type: "event"; event: string; data: Record<string, unknown> }
  | Request
  | { type: "signals"; flags: number }
  | { type: "observation"; text: string; id: number }
  | { type: "notice"; code: string }
  | { type: "working"; value: boolean }
  | { type: "confirmation"; value: boolean }
  | { type: "desktop"; id: string }
  | { type: "answer"; text: string; id?: string }
  | { type: "draft"; text: string }
  | { type: "ended"; error?: string }

export function changed(a: Uint8ClampedArray, b: Uint8ClampedArray) {
  let count = 0
  for (let i = 0; i < a.length; i += 4) {
    if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 55) count++
  }
  return count >= Math.ceil((a.length / 4) * 0.012)
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const notices: Record<string, [string, string]> = {
  appMissing: [
    "未找到应用，请确认应用名称或安装位置。",
    "App not found. Check its name or install location.",
  ],
  appAmbiguous: [
    "找到多个同名应用，请指定更准确的应用名称。",
    "Multiple apps matched. Specify a more precise name.",
  ],
  protocol: ["指令格式异常，已停止后续操作。", "Invalid instruction. Remaining actions stopped."],
  boundary: ["界面已变化，已停止后续操作。", "Screen changed. Remaining actions stopped."],
  limit: ["已达到操作步数上限。", "Action limit reached."],
  busy: ["请先中断当前任务", "Interrupt the current task first"],
  failed: ["操作未执行，请检查目标应用和焦点", "Check the target and focus"],
  stale: ["已切换屏幕，需重新定位", "Display changed. Inspect the new screen."],
  paused: ["已暂停操控，仍在共享", "Paused · Still sharing"],
  denied: ["已拒绝本次操作", "Action declined"],
  timeout: ["确认已超时", "Confirmation expired"],
  interrupted: ["已中断当前任务，仍在共享", "Task interrupted · Still sharing"],
  toolCancelled: [
    "Codex 在执行前取消了工具调用，未向电脑发送操作。",
    "Codex cancelled the tool before desktop execution.",
  ],
  approval: ["请求超出本次操控授权范围", "Outside the approved control scope"],
  observe: ["主动分析不可用，仍可语音操作", "Proactive analysis unavailable. Voice remains active."],
  cancel: ["未能确认任务已取消", "Could not confirm cancellation"],
  unverified: ["操作结果尚未确认", "Action result not verified"],
}
export function shareScreen(
  stop: AbortController,
  ui: CallUI,
  save: boolean,
  sharing: (value: boolean) => void,
  account: string,
  display: number,
  zh: boolean,
  proactive: boolean,
  notice: (text: string) => void,
  onMute: (muted: boolean) => void,
  onConfirmation: (pending: boolean) => void = () => {},
  onPaused: (paused: boolean) => void = () => {},
  onWorking: (working: boolean) => void = () => {},
) {
  const key = crypto.randomUUID()
  const { signal } = stop
  let call: ReturnType<typeof realtime> | undefined
  let receiver: ((event: VoiceEvent & { sessionId: string }) => void) | undefined
  let opening: Promise<void> | undefined
  let pulse: number | undefined
  const motion = new MotionGate()
  let closed = false,
    muted = false,
    paused = false,
    connected = false,
    working = false,
    observing = false,
    interrupted = false
  let output = true,
    wasMuted = false
  // Desktop turns have one source of truth, including late WebRTC corrections.
  const results = new Map<string, string>()
  let history: Line[] = [],
    desktop = ""
  function render() {
    let suppress = false
    const visible: Line[] = []
    for (const row of history) {
      if (row.role === "user") {
        suppress = results.has(row.id)
        visible.push(row)
        const text = results.get(row.id)
        if (text) visible.push({ id: "verified-" + row.id, role: "assistant", text, done: true })
      } else if (!suppress) visible.push(row)
    }
    ui.lines(visible)
  }
  let reading = false
  const stopReading = () => {
    if (reading) {
      window.speechSynthesis?.cancel()
      reading = false
    }
  }
  const readAloud = (text: string) => {
    if (!output || paused || closed || !window.speechSynthesis || !text) return
    const voice = window.speechSynthesis
      .getVoices()
      .find((v) => v.localService && v.lang.startsWith(zh ? "zh" : "en"))
    if (!voice) return
    stopReading()
    const line = new SpeechSynthesisUtterance(text)
    line.voice = voice
    line.lang = voice.lang
    line.onend = line.onerror = () => {
      reading = false
    }
    reading = true
    window.speechSynthesis.speak(line)
  }
  let captionAt = 0,
    watchId = 0
  const caption = (text: string) => {
    if (!closed) void post({ type: "caption", text: text.slice(-100) }).catch(() => {})
  }
  let generation = 0,
    movement = 0,
    turn = "",
    lastVoice = 0
  let observationTimeout = 0
  let prepared: { time: number; epoch: number; frame: ReturnType<typeof framePacket> } | undefined
  let prepTurn = ""
  const inform = (code: string) => {
    const text = notices[code]?.[zh ? 0 : 1] ?? ""
    notice(text)
    caption(text)
  }
  const message = (type: string) => void post({ type }).catch(() => finish("connection"))
  const mute = (value: boolean) => {
    if (paused && !value) return
    muted = value
    call?.mute(value)
    onMute(value)
    message(value ? "muted" : "unmuted")
  }
  const cancel = () => {
    stopReading()
    generation++
    watchId++
    prepared = undefined
    interrupted = true
    working = false
    onWorking(false)
    observing = false
    clearTimeout(observationTimeout)
    call?.silence(true)
    message("cancel")
    inform(paused ? "paused" : "interrupted")
  }
  const speech = (fromAudio = true) => {
    if (paused || muted) return
    stopReading()
    const now = performance.now()
    if (fromAudio && (working || observing)) cancel()
    desktop = ""
    lastVoice = now
    motion.speech(now)
    interrupted = false
    call?.silence(!output)
    notice("")
    message("speech")
  }
  const post = (msg: unknown) => invoke<void>("live_message", { key, msg })
  const finish = (error?: string) => {
    if (closed) return
    closed = true
    onConfirmation(false)
    stopReading()
    clearInterval(pulse)
    clearTimeout(observationTimeout)
    clearTimeout(timeout)
    unlock()
    window.removeEventListener("keydown", esc, true)
    if (opening) void opening.then(() => post({ type: "stop" })).catch(() => {})
    stop.abort()
    ui.end(error)
  }
  const unlock = useLockState.subscribe((s) => {
    if (s.locked) finish()
  })
  const esc = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault()
      e.stopImmediatePropagation() // AppKit handles single/double Esc even outside this window.
    }
  }
  window.addEventListener("keydown", esc, true)
  const timeout = setTimeout(() => finish("timeout"), 60000)
  signal.addEventListener("abort", () => finish(), { once: true })
  const events = new Channel<Event>()
  const boot = async () => {
    if (useLockState.getState().locked) return finish("display")
    const snapshot = async () => framePacket(await invoke<string>("live_frame", { key }))
    const capture = async (event: Request) => {
      const epoch = generation,
        base = movement
      if (event.failure) return { failure: event.failure, data: "" }
      if (event.ackOnly) {
        prepared = undefined
        motion.next = performance.now() + 800
        if (!event.executed || interrupted || closed) return { failure: "interrupted", data: "" }
        return { data: "ok" }
      }
      if (event.executed || event.verify) {
        prepared = undefined
        motion.next = performance.now() + 800
        await sleep(180)
      }
      if (event.wait) {
        const until = performance.now() + 21500
        while (movement === base && epoch === generation && !closed) {
          if (performance.now() > until) return { data: "" }
          await sleep(120)
        }
      }
      if (epoch !== generation || interrupted || closed) return { failure: "interrupted", data: "" }
      const cache = prepared
      prepared = undefined
      const frame =
        !event.wait &&
        !event.executed &&
        !event.verify &&
        cache &&
        cache.epoch === epoch &&
        performance.now() - cache.time < 400
          ? cache.frame
          : await snapshot()
      return epoch === generation ? frame : { failure: "interrupted", data: "" }
    }
    async function wake(count: number) {
      if (
        !proactive ||
        !connected ||
        working ||
        paused ||
        observing ||
        interrupted ||
        !motion.eligible(count, performance.now())
      )
        return
      const epoch = generation,
        id = ++watchId
      observing = true
      observationTimeout = window.setTimeout(() => {
        observing = false
        motion.result(false)
      }, 20000)
      try {
        const frame = await snapshot()
        if (id !== watchId) return
        if (!proactive || closed || epoch !== generation || paused || working || frame.failure) {
          observing = false
          return
        }
        await post({ type: "observe", id, data: frame.data, zh })
      } catch {
        if (!closed) finish("display")
      }
    }
    events.onmessage = (event) => {
      if (event.type === "ended") {
        if (closed && event.error === "cleanup") ui.end("cleanup")
        finish(event.error || undefined)
        return
      }
      if (signal.aborted) return
      if (event.type === "confirmation") {
        onConfirmation(event.value)
        return
      }
      if (event.type === "draft") {
        if (paused || working) {
          inform("busy")
          return
        }
        interrupted = false
        call?.silence(!output)
        notice(event.text)
        void post({ type: "speech" })
          .then(() => post({ type: "text", data: event.text }))
          .catch(() => inform("failed"))
      } else if (event.type === "desktop") {
        if (interrupted || paused || event.id !== turn) return
        desktop = event.id
        results.set(desktop, "")
        call?.silence(true)
        render()
      } else if (event.type === "answer") {
        if (interrupted || paused) return
        if (event.id) {
          if (event.id !== desktop) return
          results.set(event.id, event.text)
          render()
        } else notice(event.text)
        caption(event.text)
        readAloud(event.text)
      } else if (event.type === "signals") {
        const flags = event.flags
        const wasPaused = paused
        paused = !!(flags & 4)
        if (paused !== wasPaused) onPaused(paused)
        output = !(flags & 64)
        if (!output) stopReading()
        if (flags & (1 << 22)) {
          proactive = !!(flags & (1 << 23))
          if (!proactive) {
            watchId++
            observing = false
            clearTimeout(observationTimeout)
          }
        }
        if (!wasPaused && paused) {
          wasMuted = muted
          mute(true)
        }
        if (flags & 1) cancel()
        call?.silence(!!desktop || interrupted || !output)
        if (wasPaused && !paused) {
          mute(wasMuted)
          interrupted = false
          call?.silence(!output)
          notice("")
          message("speech")
        }
        if (flags & 2) mute(!muted)
        if (flags & 32) inform("observe")
        if (flags & 8) {
          movement++
          prepared = undefined
          watchId++
          observing = false
          clearTimeout(observationTimeout)
        }
        const count = (flags >> 8) & 4095
        if (count >= 28) movement++
        if (count) void wake(count)
      } else if (event.type === "notice") {
        inform(event.code)
        if (event.code === "observe") proactive = false
      } else if (event.type === "working") {
        working = event.value
        onWorking(working)
      } else if (event.type === "observation") {
        if (event.id !== watchId) return
        clearTimeout(observationTimeout)
        if (observing && !paused && !working && !interrupted) {
          motion.result(!!event.text)
          if (event.text) {
            notice(event.text)
            caption(event.text)
            readAloud(event.text)
          }
        }
        observing = false
      } else if (event.type === "ready") {
        clearTimeout(timeout)
        try {
          window.speechSynthesis?.getVoices()
          call = realtime(
            {
              onRealtime: (_, fn) => {
                receiver = fn
                return () => {
                  receiver = undefined
                }
              },
              startRealtime: async (_, params) => {
                const transport = params.transport
                if (transport?.type !== "webrtc") throw Error()
                await post({ type: "offer", sdp: transport.sdp })
                return {}
              },
              stopRealtime: async () => ({}),
            },
            key,
            signal,
            {
              ...ui,
              end: finish,
              state: (v) => {
                if (v === "listening") connected = true
                ui.state(v)
              },
              lines: (lines) => {
                const last = lines.at(-1)
                if (last?.role === "user" && last.id !== turn) {
                  turn = last.id
                  if (desktop || performance.now() - lastVoice > 900) speech(false)
                }
                if (
                  last?.role === "user" &&
                  !last.done &&
                  !paused &&
                  !interrupted &&
                  last.text.trim().length >= 3 &&
                  prepTurn !== last.id
                ) {
                  prepTurn = last.id
                  const epoch = generation,
                    time = performance.now()
                  void snapshot()
                    .then((frame) => {
                      if (!closed && generation === epoch && !frame.failure) prepared = { frame, epoch, time }
                    })
                    .catch(() => inform("unverified"))
                }
                if (
                  last?.role === "assistant" &&
                  !desktop &&
                  !interrupted &&
                  (last.done || performance.now() - captionAt > 300)
                ) {
                  captionAt = performance.now()
                  caption(last.text)
                }
                history = lines
                render()
              },
            },
            () => speech(),
          )
          if (muted) call.mute(true)
          call.silence(!output || interrupted)
        } catch {
          finish("connection")
        }
      } else if (event.type === "capture") {
        void capture(event)
          .then((frame) => {
            if (frame.failure) inform(frame.failure)
            if (!signal.aborted)
              return post({ type: "frame", id: event.id, inspect: !event.executed, ...frame })
          })
          .catch(() => {
            if (!closed) {
              inform("unverified")
              void post({ type: "frame", id: event.id, data: "", failure: "unverified" }).catch(() =>
                finish("connection"),
              )
            }
          })
      } else receiver?.({ ...event, sessionId: key })
    }
    opening = invoke<void>("live_begin", { key, account, save, events, display, zh, proactive })
    await opening
    if (!signal.aborted) sharing(true)
    if (!signal.aborted)
      pulse = window.setInterval(() => void post({ type: "pulse" }).catch(() => finish("connection")), 5000)
  }
  void boot().catch((e) => finish(["monitor", "accessibility", "busy"].includes(e) ? e : "connection"))
  return { mute, interrupt: cancel, show: () => message("show") }
}
