import type { PendingAction, Session } from "@alwith/module-chat/client"
import { validAction } from "./drive"

export const failures: Record<string, string> = {
  busy: "Another task is in progress.",
  protocol: "Invalid action stream. Stop and report the task as unverified.",
  boundary: "Screen context changed. Remaining actions discarded.",
  appMissing:
    "No matching installed application. Ask the user for its exact application name. Do not try another launch method.",
  appAmbiguous: "More than one application matched. Ask the user to clarify; do not choose automatically.",
  denied: "User denied this action.",
  failed: "Native operation failed. Check the foreground app and target. Do not report a permission denial.",
  paused: "Control is paused. Wait for the user to resume.",
  interrupted: "Interrupted by the user. Abandon the rest of this task.",
  timeout: "Confirmation expired. The user did not approve.",
  stale: "Display switched. Discard previous coordinates and inspect the new display.",
  permission: "macOS access was revoked.",
  unverified: "No fresh frame. The action may already have run.",
  limit: "Step budget exhausted. Ask the user how to continue.",
}
// Only these operations are routed through the local, per-action native gate.
// Adding a new MCP tool must never implicitly grant it execution rights.
const nativeTools = new Set([
  "computer_open",
  "computer_url",
  "computer_move",
  "computer_click",
  "computer_drag",
  "computer_scroll",
  "computer_type",
  "computer_key",
  "computer_draw",
  "computer_mark",
  "computer_clear",
  "computer_batch",
])

export function authorizedTool(request: PendingAction, session: Session) {
  if (
    request.sessionId !== session.id ||
    request.kind !== "permission" ||
    request.params._meta?.is_mcp_tool_approval !== true
  )
    return false
  const { subject, options } = request.params
  if (!subject || subject.type !== "tool_call" || !("toolCall" in subject)) return false
  const toolCall = subject.toolCall as { toolCallId: string; rawInput?: unknown }
  if (!toolCall?.toolCallId) return false
  if (!options.some((o) => o.kind === "allow_once" && o.optionId === "allow_once")) return false
  const item = session.items.find((i) => i.kind === "tool" && i.id === toolCall.toolCallId)
  const input = ((item?.kind === "tool" && item.rawInput) || toolCall.rawInput) as
    Record<string, unknown> | undefined
  if (input?.server === "sharks" && typeof input.tool === "string") return input.tool === "live_result"
  // Standalone MCP approval has no correlated tool. This isolated server only
  // exposes our fixed tool registry; every invocation still hits the native gate.
  return input?.serverName === "sharks" && !input.server
}
export type Action = { name: string; args: Record<string, unknown> }
export function steps(name: string, args: unknown): Action[] | undefined {
  if (!name.startsWith("computer_")) return []
  const list = name === "computer_batch" ? (args as { steps?: unknown })?.steps : [{ name, args }]
  if (!Array.isArray(list) || !list.length || list.length > 12) return
  if (
    !list.every(
      (s) => s && typeof s.name === "string" && nativeTools.has(s.name) && validAction(s.name, s.args),
    )
  )
    return
  return list
}

// Use the native approval UI during an explicitly authorized Drive session.
// Preserve the adapter's read-only sandbox and any stricter configured policy.
export function driveConfig(base: string | undefined) {
  const config = JSON.parse(base || "{}")
  const hasPolicy =
    config.mcp_servers?.sharks !== undefined ||
    Object.keys(config).some((k) => k === "mcp_servers.sharks" || k.startsWith("mcp_servers.sharks."))
  if (!hasPolicy) {
    config["mcp_servers.sharks.tools.live_result.approval_mode"] = "approve"
  }
  return JSON.stringify(config)
}
