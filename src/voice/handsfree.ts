import type { client } from "../client"
import { readAnswer } from "../chat-answer"
import { listen, recognizer } from "./speech"
import type { CallUI } from "./realtime"

// Ordinary conversation turns keep the selected provider, tools and history.
// Recognition and playback never run at the same time.
export function handsFree(
  c: Pick<typeof client, "session" | "store" | "prompt" | "cancel">,
  id: string,
  lang: string,
  signal: AbortSignal,
  ui: CallUI,
) {
  const synth = window.speechSynthesis
  if (!synth) throw Error("unsupported")
  let active: AbortController | undefined,
    muted = false,
    closed = false
  let receipt: string | undefined
  let unsubscribe: (() => void) | undefined,
    awaiting = false,
    utterance: SpeechSynthesisUtterance | undefined
  function silence() {
    if (!utterance) return
    utterance.onend = utterance.onerror = null
    utterance = undefined
    synth.cancel()
  }
  function finish(error?: string) {
    if (closed) return
    closed = true
    signal.removeEventListener("abort", stop)
    active?.abort()
    unsubscribe?.()
    silence()
    if (awaiting && receipt) {
      try {
        const session = c.session(id)
        if (session.state === "running" && session.items.findLast((item) => item.kind === "user")?.id === receipt)
          void c.cancel(id).catch(() => ui.end("stop-failed"))
      } catch {
        /* session already detached */
      }
    }
    ui.end(error)
  }
  const stop = () => finish()
  signal.addEventListener("abort", stop, { once: true })
  function hear() {
    if (closed) return
    if (muted) {
      ui.state("muted")
      return
    }
    try {
      if (c.session(id)?.state !== "idle") {
        finish("busy")
        return
      }
      active = new AbortController()
      ui.lines([])
      ui.state("listening")
      listen(
        recognizer(),
        lang,
        active.signal,
        (text) => ui.lines([{ role: "user", text, id: "listening", done: false }]),
        (text) => {
          active = undefined
          ui.lines([])
          if (!text) {
            finish("no-speech")
            return
          }
          void submit(text).catch(() => finish("turn"))
        },
        finish,
      )
    } catch {
      finish("unsupported")
    }
  }
  function speak(text: string) {
    ui.state("speaking")
    const u = new SpeechSynthesisUtterance(text)
    utterance = u
    u.lang = /[\u4e00-\u9fff]/u.test(text) ? "zh-CN" : "en-US"
    u.onend = () => {
      utterance = undefined
      hear()
    }
    u.onerror = () => finish("playback")
    synth.speak(u)
  }
  async function submit(text: string) {
    if (closed || muted) return
    if (c.session(id)?.state !== "idle") {
      finish("busy")
      return
    }
    ui.state("thinking")
    awaiting = true
    receipt = undefined
    const current = await c.prompt(id, [{ type: "text", text }])
    receipt = current
    if (closed) return
    const check = () => {
      if (closed || !awaiting) return
      try {
        const session = c.session(id)
        if (session.state === "requires_action") {
          awaiting = false
          finish("action")
          return
        }
        const answer = readAnswer(session, current)
        if (answer) {
          awaiting = false
          unsubscribe?.()
          speak(answer)
        }
      } catch {
        awaiting = false
        finish("turn")
      }
    }
    unsubscribe = c.store.subscribe(check)
    check()
  }
  hear()
  return {
    mute(value: boolean) {
      muted = value
      if (value) {
        active?.abort()
        active = undefined
        ui.lines([])
        ui.state("muted")
      } else if (!awaiting && !utterance) hear()
      else ui.state(awaiting ? "thinking" : "speaking")
    },
    interrupt() {
      if (utterance) {
        silence()
        hear()
      }
    },
  }
}
