import type { SessionRunState } from "@alwith/api"

export const completionEvent = "sharks:task-completed"

export function notifyCompletion(count = 1) {
  if (count > 0) window.dispatchEvent(new CustomEvent(completionEvent, { detail: count }))
}

// Runtime events can replay the entire session list. Only count a live transition.
export function completedTurns(
  previous: Record<string, SessionRunState>,
  rows: readonly SessionRunState[],
  launchedAt: number,
) {
  let completed = 0
  for (const row of rows) {
    if (row.state !== "done" || row.since < launchedAt || row.interruption || row.reusableDraft) continue
    const before = previous[row.sessionId]
    if (!before || before.reusableDraft || before.interruption || row.version < before.version) continue
    if (before.state === "running" || before.state === "requires_action") completed++
  }
  return completed
}
