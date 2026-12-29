import { expect, test } from "bun:test"
import { advance, clockText, countToday, duration, readTimer } from "../src/workspace/pomodoro"
import { readTank } from "../src/workspace/tank-data"

const start = new Date(2026, 11, 29, 9).getTime()

test("pause preserves fractional seconds and a reset discards elapsed time", () => {
  const running = advance(readTimer(null), "toggle", start)
  const paused = advance(running, "toggle", start + 1750)
  expect(clockText(paused.remaining)).toBe("24:59")
  const resumed = advance(paused, "toggle", start + 60000)
  expect(resumed.end).toBe(start + 60000 + duration("focus") - 1750)
  expect(advance(resumed, "reset", start + 63000)).toEqual(readTimer(null))
})

test("each fourth focus offers a long break, and breaks never count as focus", () => {
  let timer = readTimer(null),
    now = start
  for (let round = 1; round <= 5; round++) {
    timer = advance(timer, "toggle", now)
    now = timer.end!
    timer = advance(timer, "check", now)
    expect(timer.phase).toBe(round === 4 ? "long" : "short")
    expect(timer.end).toBeNull()
    expect(timer.remaining).toBe((round === 4 ? 15 : 5) * 60000)
    timer = advance(timer, "toggle", now)
    now = timer.end!
    timer = advance(timer, "check", now)
    expect(timer.phase).toBe("focus")
    expect(timer.completed).toBe(round)
  }
})

test("a missed deadline counts once on its local date, even after restart", () => {
  const time = new Date(2026, 11, 29, 23, 20).getTime()
  const running = advance(readTimer(null), "toggle", time)
  const restored = readTimer(JSON.stringify(running))
  const later = time + 60 * 60000
  const ready = advance(restored, "check", later)
  expect(ready.completed).toBe(1)
  expect(countToday(ready, later)).toBe(0)
  expect(advance(ready, "check", later)).toBe(ready)
  expect(advance(advance(ready, "focus", later), "toggle", later).end).toBe(later + duration("focus"))
})

test("invalid saved state is ignored, and the existing dashboard gains the timer once", () => {
  expect(readTimer("null")).toEqual(readTimer(null))
  expect(readTimer(JSON.stringify({ ...readTimer(null), phase: "unknown" }))).toEqual(readTimer(null))
  const upgraded = readTank(JSON.stringify({ order: ["recent", "todos", "heatmap"], hidden: ["heatmap"] }))
  expect(upgraded.order.slice(0, 4)).toEqual(["recent", "pomodoro", "todos", "heatmap"])
  expect(readTank(JSON.stringify(upgraded))).toEqual(upgraded)
})
