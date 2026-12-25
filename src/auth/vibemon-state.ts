import type { SessionRunState } from "@alwith/api"

// A detached interruption remains actionable in history, but there is no live
// question for the desktop pet to answer. Leave the Runtime summary untouched.
export function petRunStates(
  states: Record<string, SessionRunState>,
  actions: readonly { sessionId?: string | null }[],
) {
  let result = states
  for (const [id, run] of Object.entries(states)) {
    if (
      run.state !== "requires_action" ||
      !run.interruption ||
      run.owner ||
      run.executionId ||
      actions.some((action) => action.sessionId === id)
    )
      continue
    if (result === states) result = { ...states }
    result[id] = { ...run, state: "idle" }
  }
  return result
}
