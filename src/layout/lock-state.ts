import type { RunState, SessionRunState } from "@alwith/api"
import { create } from "zustand"

type Status = Exclude<RunState, "idle">
type Task = { id: string; state: Status }
export const useLockState = create<{ locked: boolean; terminal: Task | null }>(() => ({
  locked: false,
  terminal: null,
}))

export function setLocked(locked: boolean) {
  useLockState.setState(({ terminal }) => ({
    locked,
    terminal: !locked && terminal?.state === "done" ? null : terminal,
  }))
}

// The CLI is detached from the Runtime during Term mode. Its own idle
// transition represents unread completion only while the screen is covered.
export function updateTerminal(id: string, state: RunState | null) {
  useLockState.setState((current) => {
    const previous = current.terminal
    if (state === "idle" && current.locked && previous?.id === id) state = "done"
    if (!state || state === "idle") return previous?.id === id ? { terminal: null } : current
    if (previous?.id === id && previous.state === state) return current
    return { terminal: { id, state } }
  })
}

function gradient(light: number[], deep: number[]) {
  return Array.from({ length: 48 }, (_, i) => {
    const rgb = light.map((channel, j) => Math.round(channel + ((deep[j] - channel) * i) / 47))
    return "rgb(" + rgb.join(",") + ")"
  })
}

// Same semantics as SessionStateDot. The original three sharks never receive a gradient.
export const taskColors = {
  running: gradient([255, 245, 157], [224, 148, 0]),
  done: gradient([161, 217, 255], [37, 99, 235]),
  requires_action: gradient([255, 182, 162], [220, 38, 38]),
}

export function taskSharks(
  order: readonly string[],
  runs: Record<string, SessionRunState>,
  terminal: Task | null,
) {
  const active = new Map<string, Status>()
  for (const id of order) {
    const row = runs[id]
    if (!row || row.reusableDraft || row.interruption === "runtime restarted" || row.state === "idle")
      continue
    active.set(id, row.state)
  }
  if (terminal) active.set(terminal.id, terminal.state)
  return [...active].map(([key, state]) => ({ key, gradient: taskColors[state] }))
}
