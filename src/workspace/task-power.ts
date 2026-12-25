import type { SessionRunState } from "@alwith/api"

export const awakeKey = "didi.prevent-idle-sleep.v1"

export function hasRuntimeWork(rows: Record<string, SessionRunState>) {
  return Object.values(rows).some(
    (row) =>
      row.interruption !== "runtime restarted" &&
      (row.state === "running" || row.tasks.some((task) => task.background)),
  )
}

// Serialize acquisition and release so a delayed start cannot outlive a stop.
export function createTaskPower(write: (active: boolean) => Promise<void>, report: (error: unknown) => void) {
  const sources = new Set<string>()
  let enabled = false
  let requested: boolean | undefined
  let pending = Promise.resolve()
  function update() {
    const active = enabled && sources.size > 0
    if (active !== requested) {
      requested = active
      pending = pending.then(() => write(active)).catch(report)
    }
    return pending
  }
  return {
    enable(value: boolean) {
      enabled = value
      return update()
    },
    task(source: string, running: boolean) {
      if (running) sources.add(source)
      else sources.delete(source)
      return update()
    },
  }
}
