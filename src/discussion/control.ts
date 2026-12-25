export type Question = { target: string; text: string }
// A pause never interrupts an in-flight model response.
export class Control {
  paused = false
  pending: Question[] = []
  private wake?: () => void
  private notify: (waiting: boolean) => void
  private drained: () => void
  constructor(notify: (waiting: boolean) => void = () => {}, drained: () => void = () => {}) {
    this.notify = notify
    this.drained = drained
  }
  resume() {
    this.paused = false
    this.wake?.()
  }
  async checkpoint(signal: AbortSignal) {
    signal.throwIfAborted()
    if (this.paused) {
      this.notify(true)
      try {
        await new Promise<void>((resolve, reject) => {
          const abort = () => reject(signal.reason)
          signal.addEventListener("abort", abort, { once: true })
          this.wake = () => {
            signal.removeEventListener("abort", abort)
            resolve()
          }
        })
      } finally {
        this.wake = undefined
        this.notify(false)
      }
    }
    signal.throwIfAborted()
    if (this.pending.length) this.drained()
    return this.pending.splice(0)
  }
}
