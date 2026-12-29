import { expect, test } from "bun:test"
import {
  heatmapStart,
  heatmapData,
  countedDays,
  dayCount,
  shiftDate,
  usageSummary,
} from "../src/workspace/token-data"

const day = {
  date: "2024-02-29",
  timezone: "Asia/Shanghai",
  inputTokens: 10,
  outputTokens: 4,
  cacheReadTokens: 80,
  cacheWriteTokens: 10,
  totalTokens: 104,
}

test("date ranges include both endpoints across months and years", () => {
  expect(shiftDate("2024-03-01", -1)).toBe(day.date)
  expect(dayCount("2024-02-28", "2024-03-01")).toBe(3)
  expect(shiftDate("2025-01-01", -1)).toBe("2024-12-31")
  expect(dayCount(day.date, day.date)).toBe(1)
})
test("uncached view recomputes peak and totals without mutating daily data", () => {
  const days = [
    day,
    { ...day, date: "2024-03-01", inputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 24 },
  ]
  expect(usageSummary(countedDays(days))).toMatchObject({
    total: 38,
    read: 0,
    write: 0,
    peak: { date: "2024-03-01" },
  })
  expect(usageSummary(days)).toMatchObject({ total: 128, peak: day })
  expect(usageSummary([day]).cacheShare).toBe(0.8)
  expect(usageSummary([])).toMatchObject({ total: 0, cacheShare: null, peak: undefined })
})

test("activity weeks start Monday and omit future dates and cache-only days", () => {
  const today = "2026-12-29"
  expect(heatmapStart(today)).toBe("2026-10-05")
  const { active, cells } = heatmapData(
    [
      { ...day, date: today },
      { ...day, date: "2026-12-28", inputTokens: 0, outputTokens: 0 },
    ],
    today,
  )
  expect(active).toBe(1)
  expect(cells).toHaveLength(91)
  expect(cells[84].tokens).toBe(0)
  expect(cells[85]).toMatchObject({ date: today, tokens: 14 })
  expect(cells[86].tokens).toBeNull()
  expect(cells.at(-1)?.date).toBe("2027-01-03")
})
