import { expect, test } from "bun:test"
import { shareScreen } from "../src/voice/live-screen"

test("synthetic full duplex call, proactive vision, pause, barge-in, captions and cleanup", async () => {
  const saved = new Map<string, PropertyDescriptor | undefined>()
  function provide(key: string, value: unknown) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  }
  const controller = new AbortController()
  const outbound: Record<string, unknown>[] = []
  const notices: string[] = []
  let receive: (event: unknown) => void = () => {}
  let speech: () => void = () => {}
  let connect: () => void = () => {}
  let stopped = false,
    ended = false,
    index = 0
  let visible: string[] = []
  let captures = 0
  const track = {
    enabled: true,
    stop() {
      stopped = true
    },
  }
  try {
    provide("window", {
      addEventListener() {},
      removeEventListener() {},
      setInterval,
      setTimeout,
      __TAURI_INTERNALS__: {
        transformCallback(cb: (e: unknown) => void) {
          receive = (message) => cb({ index: index++, message })
          return 1
        },
        async invoke(cmd: string, args: { msg: Record<string, unknown> }) {
          if (cmd === "live_message") outbound.push(args.msg)
          if (cmd === "live_frame") {
            captures++
            return "1:/9j/synthetic"
          }
        },
      },
    })
    provide(
      "Audio",
      class {
        pause() {}
      },
    )
    provide("navigator", {
      mediaDevices: {
        async getUserMedia() {
          return { getAudioTracks: () => [track], getTracks: () => [track] }
        },
      },
    })
    provide(
      "RTCPeerConnection",
      class {
        connectionState = "connected"
        onconnectionstatechange = () => {}
        localDescription = { sdp: "synthetic" }
        constructor() {
          connect = () => this.onconnectionstatechange()
        }
        createDataChannel() {
          const channel = { close() {}, onmessage: (_: unknown) => {} }
          speech = () =>
            channel.onmessage({ data: JSON.stringify({ type: "input_audio_buffer.speech_started" }) })
          return channel
        }
        close() {}
        addTrack() {}
        async createOffer() {
          return {}
        }
        async setLocalDescription() {}
      },
    )
    const confirming: boolean[] = []
    const call = shareScreen(
      controller,
      {
        state() {},
        lines(rows) {
          visible = rows.map((r) => r.text)
        },
        end() {
          ended = true
        },
      },
      false,
      () => {},
      "mock",
      0,
      true,
      true,
      (t) => notices.push(t),
      () => {},
      (value) => confirming.push(value),
    )
    receive({ type: "ready" })
    await Bun.sleep(5)
    connect()
    expect(outbound.some((m) => m.type === "offer")).toBe(true)
    receive({ type: "signals", flags: 16 + (82 << 8) })
    await Bun.sleep(5)
    const observe = outbound.find((m) => m.type === "observe")
    expect(observe?.data).toBe("/9j/synthetic")
    expect(confirming).toEqual([])
    receive({ type: "confirmation", value: true })
    receive({ type: "confirmation", value: false })
    expect(confirming).toEqual([true, false])
    receive({ type: "working", value: true })
    receive({ type: "capture", id: 1, executed: true })
    speech()
    receive({ type: "observation", id: observe!.id, text: "obsolete" })
    await Bun.sleep(210)
    expect(notices).not.toContain("obsolete")
    expect(outbound.find((m) => m.type === "frame")?.failure).toBe("interrupted")
    expect(captures).toBe(1)
    expect(outbound.some((m) => m.type === "cancel")).toBe(true)
    receive({ type: "signals", flags: 16 + 4 + 1 })
    expect(track.enabled).toBe(false)
    call.mute(false)
    expect(track.enabled).toBe(false)
    receive({ type: "signals", flags: 16 })
    expect(track.enabled).toBe(true)
    receive({ type: "draft", text: "test" })
    await Bun.sleep(5)
    expect(outbound.some((m) => m.type === "text" && m.data === "test")).toBe(true)
    receive({ type: "answer", text: "ok" })
    expect(outbound.some((m) => m.type === "caption" && m.text === "ok")).toBe(true)
    const transcript = (role: string, text: string) =>
      receive({ type: "event", event: "transcript/done", data: { role, text } })
    const before = outbound.filter((m) => m.type === "cancel").length
    receive({ type: "working", value: true })
    transcript("user", "打开浏览器")
    receive({ type: "desktop", id: "flat-0" })
    for (const id of [2, 3, 4]) receive({ type: "capture", id, executed: true, ackOnly: true })
    await Bun.sleep(5)
    expect(outbound.filter((m) => m.data === "ok")).toHaveLength(3)
    expect(captures).toBe(1)
    receive({ type: "capture", id: 5, verify: true })
    await Bun.sleep(210)
    expect(captures).toBe(2)
    expect(outbound.filter((m) => m.type === "cancel")).toHaveLength(before)
    transcript("assistant", "没有编号")
    receive({ type: "answer", id: "flat-0", text: "784219" })
    transcript("assistant", "错误的补报")
    expect(visible).toEqual(["打开浏览器", "784219"])
    receive({ type: "working", value: false })
    speech()
    transcript("user", "你好")
    transcript("assistant", "你好呀")
    expect(visible).toEqual(["打开浏览器", "784219", "你好", "你好呀"])
    controller.abort()
    await Bun.sleep(5)
    expect(stopped && ended).toBe(true)
    expect(outbound.filter((m) => m.type === "stop")).toHaveLength(1)
  } finally {
    controller.abort()
    for (const [key, desc] of saved)
      if (desc) Object.defineProperty(globalThis, key, desc)
      else Reflect.deleteProperty(globalThis, key)
  }
})
