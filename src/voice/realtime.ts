import type { client } from "../client"
import { captions, type Line } from "./transcript"

type Realtime = Pick<typeof client, "onRealtime" | "startRealtime" | "stopRealtime">
export type CallUI = {
  state: (value: "connecting" | "listening" | "speaking" | "thinking" | "muted") => void
  lines: (lines: Line[]) => void
  end: (error?: string) => void
}

export function realtime(c: Realtime, id: string, signal: AbortSignal, ui: CallUI) {
  const pc = new RTCPeerConnection()
  const audio = new Audio()
  audio.autoplay = true
  const channel = pc.createDataChannel("oai-events")
  let stream: MediaStream | undefined,
    requested = false,
    closed = false,
    muted = false
  const update = captions()
  const timeout = setTimeout(() => finish("timeout"), 30000)
  function finish(error?: string, remote = false) {
    if (closed) return
    closed = true
    clearTimeout(timeout)
    signal.removeEventListener("abort", stop)
    unsubscribe()
    stream?.getTracks().forEach((track) => track.stop())
    channel.close()
    pc.close()
    audio.pause()
    audio.srcObject = null
    if (requested && !remote) void c.stopRealtime(id).catch(() => ui.end("stop-failed"))
    ui.end(error)
  }
  const stop = () => finish()
  const unsubscribe = c.onRealtime(id, (e) => {
    if (closed || e.sessionId !== id) return
    if (e.event === "sdp" && typeof e.data.sdp === "string") {
      void pc.setRemoteDescription({ type: "answer", sdp: e.data.sdp }).catch(() => finish("connection"))
    } else if (e.event === "error" || e.event === "disconnected") finish("connection", e.event === "disconnected")
    else if (e.event === "closed") finish(undefined, true)
    else ui.lines(update(e))
  })
  signal.addEventListener("abort", stop, { once: true })
  pc.ontrack = (e) => {
    if (closed) return
    audio.srcObject = e.streams[0] ?? new MediaStream([e.track])
    void audio.play().catch(() => {
      if (!closed) finish("playback")
    })
  }
  pc.onconnectionstatechange = () => {
    if (closed) return
    if (pc.connectionState === "connected") {
      clearTimeout(timeout)
      ui.state(muted ? "muted" : "listening")
    }
    if (pc.connectionState === "failed" || pc.connectionState === "closed") finish("connection")
  }
  async function connect() {
    const input = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    })
    if (closed) {
      input.getTracks().forEach((t) => t.stop())
      return
    }
    stream = input
    for (const track of input.getAudioTracks()) {
      track.onended = () => finish("audio-capture")
      track.enabled = !muted
      pc.addTrack(track, input)
    }
    const offer = await pc.createOffer()
    if (closed) return
    await pc.setLocalDescription(offer)
    if (closed) return
    const sdp = pc.localDescription?.sdp
    if (!sdp) throw Error()
    requested = true
    await c.startRealtime(id, { version: "v3", outputModality: "audio", transport: { type: "webrtc", sdp } })
  }
  void connect().catch((e) =>
    finish(e?.name === "NotAllowedError" ? "not-allowed" : !stream ? "audio-capture" : "connection"),
  )
  return {
    mute(value: boolean) {
      muted = value
      stream?.getAudioTracks().forEach((t) => {
        t.enabled = !value
      })
      ui.state(value ? "muted" : pc.connectionState === "connected" ? "listening" : "connecting")
    },
    interrupt() {
      if (channel.readyState === "open") channel.send(JSON.stringify({ type: "response.cancel" }))
    },
  }
}
