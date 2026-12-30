import { expect, test } from "bun:test"
import { moveWidget, readTank, summarizeSessions, widgets } from "../src/workspace/tank-data"

test("widget order and completed tasks survive a restart; stale widgets are removed", () => {
  const prefs = readTank(null)
  const order = moveWidget(prefs.order, "recent", "quota")
  expect(order[0]).toBe("recent")
  expect(prefs.order).toEqual([...widgets])
  const todos = [{ id: "t", text: "Review", done: true }]
  const restored = readTank(
    JSON.stringify({
      order: [...order, "gone", "recent"],
      hidden: ["gone", "quota", "quota"],
      todos: [null, ...todos],
    }),
  )
  expect(restored).toEqual({ order, hidden: ["quota"], todos })
  expect(readTank("{")).toEqual(prefs)
  expect(readTank('{"order":["todos"]}').order).toHaveLength(widgets.length)
})

test("weekly activity uses local calendar days and excludes archived sessions", () => {
  const now = new Date(2026, 0, 3, 15)
  const row = (sessionId: string, date: Date, archived = false) => ({
    sessionId,
    title: null,
    cwd: "/work",
    updatedAt: date.toISOString(),
    archived,
  })
  const { days, sessions } = summarizeSessions(
    [
      row("previous", new Date(2025, 11, 31, 23)),
      row("today", now),
      row("old", new Date(2025, 11, 27)),
      row("archive", now, true),
    ],
    now,
  )
  expect(sessions.map((s) => s.row.sessionId)).toEqual(["today", "previous", "old"])
  expect(days.map((d) => d.count)).toEqual([0, 0, 0, 1, 0, 0, 1])
})

test("moving a widget across columns persists and can be reversed without disturbing hidden widgets", () => {
  const prefs = readTank(null)
  const order = moveWidget(prefs.order, "quota", "tokens")
  expect(order.slice(0, 6)).toEqual(["letter2026", "heatmap", "pomodoro", "todos", "tokens", "quota"])
  const restored = readTank(JSON.stringify({ order, hidden: ["todos"] }))
  expect(restored.order).toEqual(order)
  expect(restored.hidden).toEqual(["todos"])
  expect(moveWidget(restored.order, "quota", "letter2026")).toEqual(prefs.order)
})
