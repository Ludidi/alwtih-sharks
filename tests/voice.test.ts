import { expect, test } from "bun:test"
import { RevisionDraft } from "@alwith/module-voice/chat"
import { listen, type Recognition } from "../src/voice/speech"
import { captions } from "../src/voice/transcript"
import { realtime } from "../src/voice/realtime"

function recognition(): Recognition {
  return {
    lang: "",
    continuous: false,
    interimResults: false,
    onerror: null,
    onresult: null,
    onend: null,
    start() {},
    abort() {},
    stop() {
      this.onend?.()
    },
  }
}
function say(rec: Recognition, text: string) {
  rec.onresult?.({ results: [{ 0: { transcript: text }, isFinal: false }] })
}
test("dictation replaces only the original selection, finalizes without sending and can be cancelled", () => {
  const port = new RevisionDraft("a", "前旧后", [1, 2])
  const rec = recognition()
  const abort = new AbortController()
  const result: string[] = []
  const finish = listen(
    rec,
    "zh-CN",
    abort.signal,
    () => {},
    (v) => result.push(v),
    () => {},
    port,
  )
  say(rec, "试")
  say(rec, "测试")
  expect(port.read().text).toBe("前测试后")
  expect(result).toEqual([])
  finish()
  expect(result).toEqual(["测试"])
  listen(
    rec,
    "zh-CN",
    abort.signal,
    () => {},
    () => {},
    () => {},
    port,
  )
  say(rec, "撤回")
  abort.abort()
  expect(port.read().text).toBe("前测试后")
})
test("manual edits and other sessions cannot be overwritten by a late recognition result", () => {
  const rec = recognition()
  const port = new RevisionDraft("a", "old", [0, 0])
  const errors: string[] = []
  listen(
    rec,
    "en-US",
    new AbortController().signal,
    () => {},
    () => {},
    (e) => errors.push(e),
    port,
  )
  port.edit("manual", [0, 0])
  say(rec, "late")
  expect(port.read().text).toBe("manual")
  expect(errors).toEqual(["edited"])
})
test("voice frames stream both roles and reconcile final text once", () => {
  const update = captions()
  const item = (id: string, role: string, text: string) => ({
    id,
    type: "frame",
    channels: { voice_transcript: { role, text } },
  })
  update({ event: "item/started", data: { item: item("a", "user", "") } })
  expect(update({ event: "item/transcript/delta", data: { itemId: "a", delta: "你" } })[0].text).toBe("你")
  update({ event: "item/completed", data: { item: item("a", "user", "你好") } })
  update({ event: "transcript/done", data: { role: "user", text: "你好" } })
  const lines = update({
    event: "item/completed",
    data: { item: { id: "b", type: "transcriptSegment", role: "assistant", text: "收到" } },
  })
  expect(lines.map((l) => [l.text, l.done])).toEqual([
    ["你好", true],
    ["收到", true],
  ])
})
test("flat transcript updates stay in their own call and role", () => {
  const a = captions(),
    b = captions()
  a({ event: "transcript/delta", data: { role: "user", delta: "one" } })
  a({ event: "transcript/delta", data: { role: "assistant", delta: "two" } })
  expect(a({ event: "transcript/done", data: { role: "user", text: "first" } }).map((x) => x.text)).toEqual([
    "first",
    "two",
  ])
  expect(b({ event: "started", data: {} })).toEqual([])
})
test("WebRTC routes only current session events, supports mute and closes the track on hangup", async () => {
  const started = Promise.withResolvers<void>()
  const old = Object.getOwnPropertyDescriptors(globalThis)
  const track = {
    enabled: true,
    stopped: false,
    stop() {
      this.stopped = true
    },
  }
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] }
  let closed = false,
    stops = 0,
    removed = false
  const rtc = class {
    localDescription = { sdp: "mock" }
    createDataChannel() {
      return { close() {} }
    }
    addTrack() {}
    async createOffer() {
      return this.localDescription
    }
    async setLocalDescription() {}
    close() {
      closed = true
    }
  }
  const mocks = {
    RTCPeerConnection: rtc,
    Audio: class {
      pause() {}
    },
    navigator: { mediaDevices: { getUserMedia: async () => stream } },
  }
  const signal = new AbortController()
  try {
    for (const [k, value] of Object.entries(mocks))
      Object.defineProperty(globalThis, k, { configurable: true, value })
    let receive!: Parameters<Parameters<typeof realtime>[0]["onRealtime"]>[1]
    const texts: string[] = []
    const call = realtime(
      {
        onRealtime: (_, fn) => {
          receive = fn
          return () => {
            removed = true
          }
        },
        startRealtime: async (id, p) => {
          expect(id).toBe("a")
          expect(p.transport?.type).toBe("webrtc")
          started.resolve()
          return {}
        },
        stopRealtime: async () => {
          stops++
          return {}
        },
      },
      "a",
      signal.signal,
      {
        state() {},
        lines(ls) {
          texts.push(...ls.map((x) => x.text))
        },
        end() {},
      },
    )
    await started.promise
    for (const sessionId of ["a", "b"])
      receive({ sessionId, event: "transcript/done", data: { role: "user", text: sessionId } })
    expect(texts).toEqual(["a"])
    call.mute(true)
    expect(track.enabled).toBe(false)
    signal.abort()
    expect([track.stopped, closed, removed, stops]).toEqual([true, true, true, 1])
  } finally {
    signal.abort()
    for (const k of Object.keys(mocks))
      if (old[k]) Object.defineProperty(globalThis, k, old[k])
      else Reflect.deleteProperty(globalThis, k)
  }
})

import { handsFree } from "../src/voice/handsfree"
test("voice Q&A uses the attached chat once, reads the public answer, and resumes listening", async () => {
  const old = Object.getOwnPropertyDescriptors(globalThis)
  const rec = recognition()
  let starts = 0
  rec.start = () => {
    starts++
  }
  const spoken: SpeechSynthesisUtterance[] = []
  const sent: string[] = []
  const synth = { speak: (u: SpeechSynthesisUtterance) => spoken.push(u), cancel() {} }
  const fakeWindow = {
    speechSynthesis: synth,
    SpeechRecognition: function () {
      return rec
    },
  }
  const mocks = {
    window: fakeWindow,
    SpeechSynthesisUtterance: class {
      text: string
      constructor(t: string) {
        this.text = t
      }
    },
  }
  const c = new AbortController()
  try {
    for (const [k, value] of Object.entries(mocks))
      Object.defineProperty(globalThis, k, { configurable: true, value })
    const mock = {
      session: () => ({
        state: "idle",
        attached: true,
        turnEndedAt: { r: 1 },
        items: [
          { kind: "user", id: "r" },
          { kind: "thought", content: [{ type: "text", text: "secret" }] },
          { kind: "assistant", content: [{ type: "text", text: "答复" }] },
        ],
      }),
      prompt: async (id: string, parts: { text: string }[]) => {
        sent.push(id + "-" + parts[0].text)
        return "r"
      },
      store: { subscribe: () => () => {} },
    }
    const call = handsFree(mock as unknown as Parameters<typeof handsFree>[0], "chat-A", "zh-CN", c.signal, {
      state() {},
      lines() {},
      end() {},
    })
    say(rec, "临时")
    expect(sent).toHaveLength(0)
    rec.onresult?.({ results: [{ 0: { transcript: "问题" }, isFinal: true }] })
    rec.onend?.()
    await Promise.resolve()
    expect(sent).toEqual(["chat-A-问题"])
    expect(spoken.map((u) => u.text)).toEqual(["答复"])
    call.interrupt()
    expect(starts).toBe(2)
    call.mute(true)
    expect(rec.onresult).toBeNull()
    call.mute(false)
    expect(starts).toBe(3)
    c.abort()
    expect(rec.onresult).toBeNull()
  } finally {
    c.abort()
    for (const k of Object.keys(mocks))
      if (old[k]) Object.defineProperty(globalThis, k, old[k])
      else Reflect.deleteProperty(globalThis, k)
  }
})
