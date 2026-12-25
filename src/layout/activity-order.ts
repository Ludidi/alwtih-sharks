import type { SessionRunState } from "@alwith/api"

// Runtime events may contain the entire restored history before the first snapshot.
// Only admit work for this launch. Keep admitted rows when a turn becomes idle.
export function launchActivity(
  previous: readonly string[],
  sessions: readonly SessionRunState[],
  launchedAt: number,
): readonly string[] {
  const eligible = new Set<string>()
  const admitted = new Set(previous)
  for (const row of sessions) {
    if (row.reusableDraft || row.interruption === "runtime restarted") continue
    const live = row.state === "running" || row.state === "requires_action" || row.tasks.length > 0
    // Resuming an idle conversation refreshes lastActivityAt and its listening ports.
    const recent = row.state === "done" && row.since >= launchedAt
    if (live || recent || admitted.has(row.sessionId)) eligible.add(row.sessionId)
  }
  const order = previous.filter((id) => eligible.delete(id))
  order.push(...eligible)
  return order.length === previous.length && order.every((id, index) => previous[index] === id) ? previous : order
}
