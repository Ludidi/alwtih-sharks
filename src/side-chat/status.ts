import type { SessionRunState } from "@alwith/api"
import type { SideRow } from "./client"

export function sideStatus(
  rows: readonly Pick<SideRow, "id">[],
  states: Record<string, Pick<SessionRunState, "state" | "since">>,
  launchedAt = performance.timeOrigin,
) {
  let color: string | undefined
  for (const { id } of rows) {
    const run = states[id]
    if (run?.state === "requires_action") return "bg-red-500"
    if (run?.state === "running") color = "bg-yellow-500"
    if (run?.state === "done" && run.since >= launchedAt) color ??= "bg-blue-500"
  }
  return color
}
