import { nativeTurnId, type Session } from "@alwith/module-chat/client"
import type { SideRow } from "./client"

type Item = Session["items"][number]
export function plain(item: Item) {
  return item.kind === "user" || item.kind === "assistant"
    ? item.content
        .flatMap((b) => (b.type === "text" ? [b.text] : []))
        .join("\n")
        .trim()
    : ""
}

// UI anchors only. Conversation content stays in the native thread store.
export function anchor(item: Item) {
  return nativeTurnId(item) || item.id
}
export type Topic = { label: string; source?: string; applied?: string }
export type Link = { receipt: string; turn?: string; sides: string[] }
export type Index = { topics: Record<string, Topic>; links: Link[] }
export const indexKey = (parent: string) => "sharks.side-links.v1." + parent
export function readIndex(parent: string): Index {
  try {
    const saved = JSON.parse(localStorage.getItem(indexKey(parent)) || "null")
    if (saved?.topics && Array.isArray(saved.links)) return saved
  } catch {
    /* Storage may be unavailable. */
  }
  return { topics: {}, links: [] }
}
export function label(text: string) {
  return Array.from(
    text
      .replace(/^[>#*\s]+/, "")
      .replace(/\s+/g, " ")
      .trim(),
  )
    .slice(0, 36)
    .join("")
}
export function sideItems(session: Pick<Session, "items">, boundary?: string | null) {
  const cut = boundary ? session.items.findLastIndex((i) => nativeTurnId(i) === boundary) : -1
  return session.items.slice(cut + 1)
}

export function discussion(items: Item[], applied?: string) {
  const turns: { id: string; question: string; answer: string }[] = []
  for (const item of items) {
    if (item.kind === "user") turns.push({ id: anchor(item), question: plain(item), answer: "" })
    else if (item.kind === "assistant" && turns.length) {
      const turn = turns[turns.length - 1]
      turn.answer += "\n" + plain(item)
    }
  }
  const last = turns.at(-1)
  const from = applied ? turns.findLastIndex((t) => t.id === applied) : -1
  return {
    end: last?.id,
    missing: !!applied && from < 0,
    messages: turns.slice(from + 1).map(({ question, answer }) => ({ question, answer: answer.trim() })),
    ready: !!last?.answer.trim() && last.id !== applied,
  }
}

export type Decision = {
  id: string
  topic: string
  end: string
  messages: ReturnType<typeof discussion>["messages"]
}
export function appliedIndex(index: Index, decisions: Decision[], receipt: string, turn?: string): Index {
  const topics = { ...index.topics }
  for (const d of decisions) topics[d.id] = { ...topics[d.id], label: d.topic, applied: d.end }
  return {
    topics,
    links: [...index.links, { receipt, turn, sides: decisions.map((d) => d.id) }],
  }
}
export function topicName(row: SideRow, index: Index, zh: boolean, number: number) {
  return index.topics[row.id]?.label || label(row.title) || (zh ? "侧聊 " : "Side ") + number
}

export function progress(items: Item[], zh: boolean) {
  const lines: string[] = []
  let remaining = 6000
  for (let i = items.length - 1; i >= 0 && remaining > 0; i--) {
    const item = items[i]
    const text = plain(item)
    if (!text) continue
    const name = item.kind === "user" ? (zh ? "用户" : "User") : "AI"
    lines.unshift("> " + name + " · " + text.slice(-remaining).replaceAll("\n", "\n> "))
    remaining -= text.length
    if (lines.length === 6) break
  }
  return (
    (zh ? "主会话最近进展（仅供参考）" : "Recent main chat context (reference only)") +
    "\n" +
    lines.join("\n") +
    "\n\n"
  )
}
