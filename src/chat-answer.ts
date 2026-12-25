import type { Session } from "@alwith/module-chat/client"

// A prompt receipt identifies the turn. Only its matching idle event closes it.
export function readAnswer(session: Session, receipt: string) {
  if (session.error) throw Error(session.error.error?.message || session.error.stopReason)
  if (!session.attached) throw Error("Disconnected")
  if (session.state === "requires_action") throw Error("Model requested an action")
  if (session.turnEndedAt[receipt] === undefined) return
  if (session.lastStopReason === "cancelled") throw Error("Cancelled")
  const answer = publicText(session, receipt)
  if (!answer) throw Error("No text received")
  return answer
}

export function publicText(session: Session, receipt: string) {
  const index = session.items.findIndex((i) => i.id === receipt && i.kind === "user")
  if (index < 0) return ""
  const parts: string[] = []
  for (const item of session.items.slice(index + 1)) {
    if (item.kind === "user") break
    if (item.kind === "assistant")
      for (const block of item.content)
        if (block.type === "text" && typeof block.text === "string") parts.push(block.text)
  }
  return parts.join("\n").trim()
}
