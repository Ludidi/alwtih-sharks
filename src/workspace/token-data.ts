import type { DailyTokenUsage } from "@alwith/module-chat/commands"

export type Period = "today" | "days7" | "days30" | "custom"

export function localDate(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0")
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate())
}

export function shiftDate(date: string, offset: number) {
  const [year, month, day] = date.split("-").map(Number)
  return localDate(new Date(year, month - 1, day + offset, 12))
}

export function dayCount(start: string, end: string) {
  return (Date.parse(end) - Date.parse(start)) / 86400000 + 1
}

export function countedDays(days: DailyTokenUsage[]) {
  return days.map((day) => ({
    ...day,
    totalTokens: day.inputTokens + day.outputTokens,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  }))
}

export function usageSummary(days: DailyTokenUsage[]) {
  let total = 0,
    input = 0,
    output = 0,
    read = 0,
    write = 0
  let peak: DailyTokenUsage | undefined
  for (const day of days) {
    total += day.totalTokens
    input += day.inputTokens
    output += day.outputTokens
    read += day.cacheReadTokens
    write += day.cacheWriteTokens
    if (day.totalTokens > (peak?.totalTokens ?? 0)) peak = day
  }
  const prompt = input + read + write
  return { total, input, output, read, write, peak, cacheShare: prompt ? read / prompt : null }
}

// Monday through Sunday, including the current partial week.
export function heatmapStart(today: string) {
  const weekday = (new Date(today).getUTCDay() + 6) % 7
  return shiftDate(today, -84 - weekday)
}

export function heatmapData(days: DailyTokenUsage[], today: string) {
  const start = heatmapStart(today)
  const values = new Map(days.map((day) => [day.date, day.inputTokens + day.outputTokens]))
  const cells = Array.from({ length: 91 }, (_, i) => {
    const date = shiftDate(start, i)
    return { date, tokens: date > today ? null : (values.get(date) ?? 0) }
  })
  const active = cells.flatMap((c) => (c.tokens ? [c.tokens] : [])).sort((a, b) => a - b)
  const thresholds = [0.25, 0.5, 0.75].map((p) => active[Math.ceil(active.length * p) - 1] ?? 0)
  return {
    active: active.length,
    cells: cells.map((c) => ({
      ...c,
      level: c.tokens ? 1 + thresholds.filter((n) => n < (c.tokens ?? 0)).length : 0,
    })),
  }
}
