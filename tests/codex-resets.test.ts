import { expect, test } from "bun:test"
import {
  minute,
  parseForecast,
  parsePosts,
  parseTimeline,
  pollDelay,
  postLink,
  retryDelay,
  updateResets,
} from "../src/subscriptions/codex-resets"

const now = Date.parse("2026-12-29T00:58:05Z")
const post = {
  id: "12",
  summary: "Preview",
  localized_summary: "预告",
  group: "reset",
  announcement_state: "hinted",
  announced_at: new Date(now).toISOString(),
  url: "https://x.com/thsottiaux/status/12",
}
const hint = parseTimeline(JSON.stringify({ events: [post] }))[0]
const announced = { ...hint, kind: "reset" as const }
test("a date or forecast window is not an explicit reset time", () => {
  const official_window = { start_at: "2026-12-29T08:00:00Z", end_at: "2026-12-30T07:59:59Z" }
  const item = (effective_at: string | null) =>
    parseTimeline(JSON.stringify({ events: [{ ...post, official_window, effective_at }] }))[0]
  expect(item(null).resetAt).toBeUndefined()
  expect(item("2026-12-29").resetAt).toBeUndefined()
  expect(item(null).until).toBe(Date.parse(official_window.end_at))
  expect(item("2026-12-29T16:00:00-08:00").resetAt).toBe(Date.parse("2026-12-30T00:00:00Z"))
})
test("only clear reset signals and banked announcements are included", () => {
  const items = parseTimeline(
    JSON.stringify({
      events: [
        post,
        { ...post, id: "13", announcement_state: "none" },
        { ...post, id: "14", group: "credits", banked_state: "unknown" },
        { ...post, id: "15", group: "credits", banked_state: "available", url: null },
      ],
    }),
  )
  expect(items.map((x) => x.kind)).toEqual(["hint", "banked"])
  expect(items[0].zh).toBe("预告")
  expect(items[1].url).toBeUndefined()
  expect(() => parseTimeline("{}")).toThrow()
})
test("first load is silent, hint becoming a reset alerts once across feed formats", () => {
  const first = updateResets(null, [hint], false, now + 20 * minute)
  expect(first.fresh).toEqual([])
  const second = updateResets(first.snapshot, [announced], true, now + 21 * minute)
  expect(second.fresh).toEqual([announced])
  expect(second.snapshot.items).toEqual([announced])
  expect(second.snapshot.badge).toBe("reset")
  const third = updateResets({ ...second.snapshot, badge: undefined }, [announced], false, now + 22 * minute)
  expect(third.fresh).toEqual([])
  expect(third.snapshot.badge).toBeUndefined()
})
test("banked news is distinct, historic backfills do not notify", () => {
  const { snapshot } = updateResets(null, [hint], false, now)
  const banked = { ...hint, id: "33", kind: "banked" as const }
  const next = updateResets(
    snapshot,
    [banked, hint, { ...announced, id: "1", at: now - 86400000 }],
    false,
    now + minute,
  )
  expect(next.fresh).toEqual([banked])
  expect(next.snapshot.badge).toBe("banked")
})
test("fast polling ends after the announced window or a newer reset", () => {
  expect(pollDelay([hint], now)).toBe(minute)
  expect(pollDelay([{ ...hint, until: now - 1 }], now)).toBe(5 * minute)
  expect(pollDelay([announced, hint], now)).toBe(5 * minute)
  expect(retryDelay("retry-after:120", now)).toBe(2 * minute)
  expect(retryDelay("retry-after:" + new Date(now + 3 * minute).toUTCString(), now)).toBe(3 * minute)
  expect(retryDelay("network", now)).toBe(0)
})
test("only Tibo permalinks are opened, estimates use percentages", () => {
  expect(postLink(post.url)).toBe(post.url)
  expect(postLink("https://x.com.example.org/thsottiaux/status/123")).toBeUndefined()
  expect(postLink("javascript:alert(1)")).toBeUndefined()
  expect(
    parsePosts(JSON.stringify({ tweets: [{ url: post.url, at: post.announced_at, text: "hello" }] })),
  ).toHaveLength(1)
  expect(() => parsePosts('{"stale":true,"tweets":[]}')).toThrow()
  expect(parseForecast('{"probabilities":{"rounded_24h":11,"rounded_48h":21}}')).toEqual([11, 21])
  expect(() => parseForecast('{"probabilities":{"rounded_24h":111}}')).toThrow()
})
