// The sensor compares a 64 × 36 grid. Back off after uninformative turns.
export class MotionGate {
  quiet = 0
  next = 0
  eligible(tiles: number, now: number) {
    if (now < this.next || tiles < 2304 * (this.quiet >= 6 ? 0.18 : this.quiet >= 3 ? 0.15 : 0.03))
      return false
    this.next = now + (this.quiet >= 6 ? 30000 : this.quiet >= 3 ? 6000 : 600)
    return true
  }
  speech(now: number) {
    this.quiet = 0
    this.next = now + 2500
  }
  result(alert: boolean) {
    this.quiet = alert ? 0 : this.quiet + 1
  }
}
export function framePacket(raw: string) {
  const at = raw.indexOf(":")
  const display = Number(raw.slice(0, at)),
    data = raw.slice(at + 1)
  if (raw === "changed") return { failure: "stale", data: "", display: 0 }
  if (at < 1 || !Number.isSafeInteger(display) || display <= 0 || !data.startsWith("/9j/"))
    throw Error("display")
  return { data, display }
}
