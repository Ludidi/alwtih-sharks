export type Line = { id: string; role: "user" | "assistant"; text: string; done: boolean }
export type VoiceEvent = { event: string; data: Record<string, unknown> }
function record(x: unknown): Record<string, unknown> {
  return x !== null && typeof x === "object" ? (x as Record<string, unknown>) : {}
}

// Some runtimes emit legacy flat transcripts alongside canonical timeline items.
// Use one stream per call, and replace provisional text with its final revision.
export function captions() {
  let lines: Line[] = []
  let source: "item" | "flat" | undefined
  return ({ event, data }: VoiceEvent) => {
    const item = record(data.item)
    const segment = item.type === "frame" ? record(record(item.channels).voice_transcript) : item
    const flat = event === "transcript/delta" || event === "transcript/done"
    const delta = event === "item/transcript/delta" || event === "transcript/delta"
    const complete = event === "item/completed" || event === "transcript/done"
    if (!flat && event !== "item/started" && !complete && !delta) return lines
    const id = flat ? undefined : delta ? data.itemId : item.id
    if (
      !flat &&
      (typeof id !== "string" || (!delta && item.type !== "frame" && item.type !== "transcriptSegment"))
    )
      return lines
    const index = flat
      ? lines.findLastIndex((l) => l.role === data.role && !l.done)
      : lines.findIndex((l) => l.id === id)
    const old = lines[index]
    const role = flat ? data.role : (segment.role ?? old?.role)
    if (role !== "assistant" && role !== "user") return lines
    const kind = flat ? "flat" : "item"
    if (source && source !== kind) return lines
    source = kind
    if (old?.done) return lines
    const value = delta ? data.delta : flat ? data.text : segment.text
    const text =
      typeof value !== "string" || !value ? (old?.text ?? "") : delta ? (old?.text ?? "") + value : value
    const row: Line = { id: old?.id ?? String(id ?? "flat-" + lines.length), role, text, done: complete }
    lines = old ? lines.map((l, i) => (i === index ? row : l)) : [...lines, row]
    return lines
  }
}
