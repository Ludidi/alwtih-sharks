import { DraftTransaction, type DraftPort } from "@alwith/module-voice/chat"

export interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition
  webkitSpeechRecognition?: new () => Recognition
}
export function recognizer() {
  const w = window as SpeechWindow
  const Constructor = w.SpeechRecognition ?? w.webkitSpeechRecognition
  if (!Constructor) throw Error("unsupported")
  return new Constructor()
}

// The editor transaction owns only the revision it last wrote.
export function listen(
  rec: Recognition,
  lang: string,
  signal: AbortSignal,
  onText: (text: string) => void,
  onEnd: (text: string) => void,
  onError: (error: string) => void,
  port?: DraftPort,
) {
  signal.throwIfAborted()
  const draft = port && new DraftTransaction(port)
  let last = "",
    confirmed = "",
    closed = false
  function close() {
    closed = true
    signal.removeEventListener("abort", cancel)
    rec.onend = null
    rec.onresult = null
    rec.onerror = null
  }
  function cancel() {
    if (closed) return
    close()
    draft?.cancel()
    rec.abort()
  }
  function fail(code: string) {
    if (closed) return
    cancel()
    onError(code)
  }
  rec.lang = lang
  rec.continuous = !!draft
  rec.interimResults = true
  rec.onresult = (e) => {
    if (closed) return
    last = Array.from(e.results, (result) => result[0].transcript).join("")
    confirmed = Array.from(e.results)
      .filter((r) => r.isFinal)
      .map((r) => r[0].transcript)
      .join("")
    if (draft && !draft.preview(last)) {
      fail("edited")
      return
    }
    onText(last)
  }
  rec.onerror = (e) => fail(e.error)
  rec.onend = () => {
    if (closed) return
    close()
    if (draft && !draft.finish(last)) {
      onError("edited")
      return
    }
    // Only committed speech may submit a hands-free turn.
    onEnd((draft ? last : confirmed).trim())
  }
  signal.addEventListener("abort", cancel, { once: true })
  try {
    rec.start()
  } catch (e) {
    cancel()
    throw e
  }
  return () => {
    if (!closed) rec.stop()
  }
}
