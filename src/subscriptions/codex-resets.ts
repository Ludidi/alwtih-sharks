import { parseFeed } from "./sources"

export const resetSource = "https://codex-reset.com/"
export const minute = 60_000
export type ResetKind = "hint" | "reset" | "banked"
export type ResetItem = {
  id: string
  at: number
  kind: ResetKind
  text: string
  zh?: string
  url?: string
  resetAt?: number
  until?: number
}
export type ResetSnapshot = {
  items: ResetItem[]
  checked: number
  seen: string[]
  badge?: ResetKind
  backup: boolean
}

export function postLink(input: unknown) {
  return typeof input === "string" && /^https:\/\/(?:x|twitter)\.com\/thsottiaux\/status\/\d+$/i.test(input)
    ? input
    : undefined
}

export function parseTimeline(raw: string): ResetItem[] {
  const events = JSON.parse(raw)?.events
  if (!Array.isArray(events)) throw Error("Invalid timeline")
  const items: ResetItem[] = []
  for (const e of events) {
    if (!e || typeof e.id !== "string" || typeof e.summary !== "string") continue
    const at = Date.parse(e.announced_at)
    if (!Number.isFinite(at)) continue
    const kind =
      e.group === "reset"
        ? e.announcement_state === "announced"
          ? "reset"
          : e.announcement_state === "hinted"
            ? "hint"
            : null
        : e.group === "credits" && ["announced", "arriving", "available"].includes(e.banked_state)
          ? "banked"
          : null
    if (!kind) continue
    // A window can cover an entire day. Only display an explicit instant.
    const resetAt =
      typeof e.effective_at === "string" && /T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(e.effective_at)
        ? Date.parse(e.effective_at)
        : NaN
    const until = Date.parse(e.official_window?.end_at)
    items.push({
      id: e.id,
      at,
      kind,
      text: e.summary,
      zh: typeof e.localized_summary === "string" ? e.localized_summary : undefined,
      url: postLink(e.url),
      resetAt: Number.isFinite(resetAt) ? resetAt : undefined,
      until: Number.isFinite(until) ? until : undefined,
    })
  }
  if (!items.length) throw Error("Empty timeline")
  return items.sort((a, b) => b.at - a.at).slice(0, 50)
}

export function parseResetAtom(raw: string): ResetItem[] {
  const items = parseFeed(raw, resetSource).flatMap((row) => {
    const url = postLink(row.url)
    if (!url || !row.date) return []
    return [
      { id: url.split("/").pop()!, url, at: Date.parse(row.date), kind: "reset" as const, text: row.title },
    ]
  })
  if (!items.length) throw Error("Empty Atom feed")
  return items
}

export function pollDelay(items: ResetItem[], now: number) {
  const latest = items.find((x) => x.kind !== "banked")
  return latest?.kind === "hint" && (latest.until ?? latest.at + 48 * 60 * minute) > now ? minute : 5 * minute
}

export function retryDelay(error: unknown, now: number) {
  if (typeof error !== "string" || !error.startsWith("retry-after:")) return 0
  const value = error.slice(12).trim()
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now
  return Math.max(minute, Number.isFinite(ms) ? ms : 5 * minute)
}

// The same post may progress from a hint to an announcement. Atom shares the X post ID.
export function updateResets(
  previous: ResetSnapshot | null,
  rows: ResetItem[],
  backup: boolean,
  now: number,
) {
  const key = (row: ResetItem) => row.kind + ":" + row.id
  const seen = new Set(previous?.seen)
  const fresh: ResetItem[] = []
  for (const row of rows) {
    const promoted = row.kind === "reset" && seen.has("hint:" + row.id)
    if (
      previous &&
      !seen.has(key(row)) &&
      (promoted || row.at >= previous.checked - 10 * minute) &&
      row.at <= now + minute
    )
      fresh.push(row)
    seen.add(key(row))
  }
  const items =
    backup && previous
      ? [
          ...rows.filter((r) => !previous.items.some((p) => key(p) === key(r))),
          ...previous.items.filter((p) => p.kind !== "hint" || !rows.some((r) => r.id === p.id)),
        ]
          .sort((a, b) => b.at - a.at)
          .slice(0, 50)
      : rows
  const snapshot: ResetSnapshot = {
    items,
    checked: now,
    backup,
    seen: [...seen].slice(-300),
    badge: fresh[0]?.kind ?? previous?.badge,
  }
  return { snapshot, fresh }
}

export function parseForecast(raw: string) {
  const p = JSON.parse(raw)?.probabilities
  const values: number[] = [p?.rounded_24h, p?.rounded_48h]
  if (!values.every((v) => Number.isFinite(v) && v >= 0 && v <= 100)) throw Error("Invalid forecast")
  return values
}

export function parsePosts(raw: string) {
  const data = JSON.parse(raw)
  if (!Array.isArray(data?.tweets) || data.stale) throw Error("No recent posts")
  const posts: { url: string; at: number; text: string }[] = []
  for (const row of data.tweets) {
    const url = postLink(row?.url)
    if (url && typeof row.text === "string" && Number.isFinite(Date.parse(row.at)))
      posts.push({ url, at: Date.parse(row.at), text: row.text })
  }
  return posts.sort((a, b) => b.at - a.at)
}
