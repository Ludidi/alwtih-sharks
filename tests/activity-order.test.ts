import { completedTurns } from "../src/layout/task-completion"
import { expect, test } from "bun:test"
import type { SessionRunState } from "@alwith/api"
import { launchActivity } from "../src/layout/activity-order"

function row(
  sessionId: string,
  state: SessionRunState["state"],
  changes: Partial<SessionRunState> = {},
): SessionRunState {
  return {
    sessionId,
    state,
    reusableDraft: false,
    owner: "",
    cwd: "",
    title: "",
    since: 1,
    tasks: [],
    listeningPorts: [],
    executionId: null,
    executionRole: null,
    lastActivityAt: 1,
    version: 1,
    interruption: null,
    ...changes,
  }
}
test("startup and late history batches never populate Activity with idle chats, old completions or restored interruptions", () => {
  const history = Array.from({ length: 297 }, (_, i) => row(String(i), "idle"))
  const states = [
    ...history,
    row("old", "done"),
    row("draft", "idle", { reusableDraft: true }),
    row("interrupted", "requires_action", { interruption: "runtime restarted", lastActivityAt: 105 }),
  ]
  expect(launchActivity([], states, 100)).toEqual([])
  expect(launchActivity([], [...states, row("opened", "idle", { lastActivityAt: 102 })], 100)).toEqual([])
  expect(states.length).toBe(300)
})
test("live work survives snapshots, completed work stays in this launch and resets on reopening", () => {
  const active = launchActivity([], [row("a", "running"), row("b", "requires_action")], 100)
  expect(active).toEqual(["a", "b"])
  const idle = [row("b", "done", { lastActivityAt: 110 }), row("a", "idle")]
  expect(launchActivity(active, idle, 100)).toBe(active)
  expect(launchActivity([], idle, 120)).toEqual([])
  expect(launchActivity(active, [row("b", "idle")], 100)).toEqual(["b"])
})
test("new completions are admitted once and restored port reports are ignored", () => {
  const rows = [
    row("old", "idle", { listeningPorts: [9010] }),
    row("new", "done", { since: 110, lastActivityAt: 110 }),
    row("old-done", "done", { lastActivityAt: 115 }),
    row("port", "idle", { listeningPorts: [9011], lastActivityAt: 101 }),
    row("draft", "done", { reusableDraft: true, lastActivityAt: 105 }),
  ]
  const first = launchActivity([], rows, 100)
  expect(first).toEqual(["new"])
  expect(launchActivity(first, rows, 100)).toBe(first)
})

test("only current tasks and background work prevent idle sleep", async () => {
  const { hasRuntimeWork } = await import("../src/workspace/task-power")
  expect(hasRuntimeWork({ a: row("a", "running"), b: row("b", "done") })).toBe(true)
  expect(hasRuntimeWork({ a: row("a", "requires_action"), b: row("b", "idle") })).toBe(false)
  expect(hasRuntimeWork({ a: row("a", "running", { interruption: "runtime restarted" }) })).toBe(false)
  expect(
    hasRuntimeWork({
      a: row("a", "idle", { tasks: [{ id: "task", title: "", since: 1, background: true }] }),
    }),
  ).toBe(true)
})

test("aquarium feeds once for each completed turn, never for replay, old or interrupted work", () => {
  const previous = {
    a: row("a", "running"),
    b: row("b", "requires_action"),
    c: row("c", "done"),
    d: row("d", "running"),
    e: row("e", "running"),
    f: row("f", "running"),
  }
  const done = (id: string, changes: Partial<SessionRunState> = {}) =>
    row(id, "done", { since: 110, version: 2, ...changes })
  const batch = [done("a"), done("b"), done("c"), done("d", { interruption: "cancelled" }),
    done("e", { since: 80 }), done("f", { reusableDraft: true }), done("new")]
  expect(completedTurns({}, batch, 100)).toBe(0)
  expect(completedTurns(previous, batch, 100)).toBe(2)
  expect(completedTurns(Object.fromEntries(batch.map(r => [r.sessionId, r])), batch, 100)).toBe(0)
  expect(completedTurns(previous, [row("a","idle"), row("b","requires_action")], 100)).toBe(0)
})
