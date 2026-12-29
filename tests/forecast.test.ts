import { expect, test } from "bun:test"
import { forecastDays } from "../src/layout/forecast"

function periods(start: string, count: number) {
  return Array.from({ length: count }, (_, i) => ({
    dt: Date.parse(start) / 1000 + 10800 * i,
    main: { temp_min: i - 5, temp_max: i + 2 },
    weather: [{ icon: "01d", description: String(i) }],
    pop: i === 6 ? 0.73 : 0,
  }))
}

test("Shanghai gets five future local dates across New Year, with a marked partial final day", () => {
  const days = forecastDays({ city: { timezone: 28800 }, list: periods("2026-12-29T09:00:00Z", 40) })
  expect(days).toHaveLength(5)
  expect(days[0]).toMatchObject({
    date: "2026-12-30",
    min: -2,
    max: 12,
    precipitation: 73,
    partial: false,
    condition: { description: "6" },
  })
  expect(days[4]).toMatchObject({ date: "2027-01-03", partial: true })
})

test("five complete local dates remain intact for negative timezone offsets", () => {
  const days = forecastDays({ city: { timezone: -18000 }, list: periods("2026-01-03T06:00:00Z", 40) })
  expect(days.map((d) => d.date)).toEqual([
    "2026-01-03",
    "2026-01-04",
    "2026-01-05",
    "2026-01-06",
    "2026-01-07",
  ])
  expect(days.every((d) => !d.partial)).toBe(true)
})
