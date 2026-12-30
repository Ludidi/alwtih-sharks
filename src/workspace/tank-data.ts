import type { SessionSummary } from "@alwith/module-chat/session-list"

export const widgets = [
  "quota",
  "letter2026",
  "heatmap",
  "pomodoro",
  "todos",
  "tokens",
  "activity",
  "recent",
  "projects",
  "updates",
] as const
export type Widget = (typeof widgets)[number]
export type Todo = { id: string; text: string; done: boolean }
export type TankPreferences = { order: Widget[]; hidden: Widget[]; todos: Todo[] }

export function readTank(raw: string | null): TankPreferences {
  const valid = (items: unknown): Widget[] =>
    Array.isArray(items) ? [...new Set(items.filter((id) => widgets.includes(id)))] : []
  const defaults = { order: [...widgets], hidden: [], todos: [] }
  if (!raw) return defaults
  try {
    const value = JSON.parse(raw)
    const saved = valid(value.order)
    // Keep existing custom order and put the new timer by the task list on upgrade.
    if (!saved.includes("pomodoro") && saved.includes("todos")) {
      saved.splice(saved.indexOf("todos"), 0, "pomodoro")
    }
    if (!saved.includes("letter2026") && saved.includes("quota")) {
      saved.splice(saved.indexOf("quota") + 1, 0, "letter2026")
    }
    const order = [...new Set([...saved, ...widgets])]
    const hidden = valid(value.hidden)
    const todos = Array.isArray(value.todos)
      ? value.todos.filter(
          (t: Todo) =>
            t && typeof t.text === "string" && typeof t.done === "boolean" && typeof t.id === "string",
        )
      : []
    return { order, hidden, todos }
  } catch {
    return defaults
  }
}

export function moveWidget(order: Widget[], from: Widget, to: Widget) {
  const next = [...order]
  next.splice(order.indexOf(from), 1)
  next.splice(order.indexOf(to), 0, from)
  return next
}

export function summarizeSessions(rows: readonly SessionSummary[], now: Date) {
  const days = Array.from({ length: 7 }, (_, i) => ({
    date: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i),
    count: 0,
  }))
  const sessions = rows
    .filter((r) => !r.archived)
    .map((row) => ({ row, at: Date.parse(row.updatedAt || row.createdAt || "") || 0 }))
    .sort((a, b) => b.at - a.at)
  for (const { at } of sessions) {
    if (!at || at > now.getTime()) continue
    const day = days.findLast((d) => at >= d.date.getTime())
    if (day) day.count++
  }
  return { days, sessions }
}
