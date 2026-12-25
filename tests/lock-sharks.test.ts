import { expect, test } from "bun:test"
import type { SessionRunState } from "@alwith/api"
import { taskSharks, taskColors, setLocked, updateTerminal, useLockState } from "../src/layout/lock-state"
import { World } from "../src/vendor/ascii-sharks/world"

test("one shark per admitted colored session, including unread completions only", () => {
  const row = (state: SessionRunState["state"], changes: Partial<SessionRunState> = {}) =>
    ({ state, ...changes }) as SessionRunState
  const rows = {
    a: row("running"),
    b: row("done"),
    c: row("requires_action"),
    d: row("idle"),
    draft: row("running", { reusableDraft: true }),
    history: row("done"),
    stale: row("requires_action", { interruption: "runtime restarted" }),
  }
  const order = ["a", "b", "c", "d", "draft", "a", "stale"]
  const extras = taskSharks(order, rows, null)
  expect(extras.map((x) => x.key)).toEqual(["a", "b", "c"])
  expect(extras.map((x) => x.gradient)).toEqual([
    taskColors.running,
    taskColors.done,
    taskColors.requires_action,
  ])
  rows.b.state = "idle"
  expect(taskSharks(order, rows, { id: "a", state: "requires_action" }).map((x) => x.key)).toEqual(["a", "c"])
})

test("Term completion stays blue until the screen is unlocked", () => {
  setLocked(true)
  updateTerminal("x", "idle")
  expect(useLockState.getState().terminal).toBeNull()
  updateTerminal("x", "running")
  updateTerminal("x", "idle")
  expect(useLockState.getState().terminal).toEqual({ id: "x", state: "done" })
  setLocked(false)
  expect(useLockState.getState().terminal).toBeNull()
})

test("base sharks keep their original skins and the same simulation during task changes", () => {
  const world = new World(
    [
      { kind: "hammerhead", size: 1 },
      { kind: "classic", size: 0.82 },
      { kind: "mako", size: 0.7 },
    ],
    64,
    true,
    true,
  )
  world.resize(1200, 800, 10, 16)
  const base = world.sharks.slice()
  world.setExtras(Object.entries(taskColors).map(([key, gradient]) => ({ key, gradient })))
  expect(world.sharks).toHaveLength(6)
  const yellow = world.sharks.find((s) => s.extra?.key === "running")!
  world.step(1 / 60)
  world.setExtras([{ key: "running", gradient: taskColors.done }])
  expect(world.sharks).toHaveLength(6)
  expect(world.sharks.filter(s=>s.exitHeading!==undefined)).toHaveLength(2)
  expect(world.sharks.find((s) => s.extra?.key==="running")).toBe(yellow)
  expect(yellow.extra?.gradient).toBe(taskColors.done)
  world.setExtras([])
  expect(world.sharks).toHaveLength(6)
  for (let i=0;i<600;i++) world.step(1/60)
  expect(world.sharks).toHaveLength(3)
  base.forEach((shark, index) => {
    expect(world.sharks[index]).toBe(shark)
    expect(shark.extra).toBeUndefined()
  })
})

test("a departing shark keeps swimming until its tail is outside, and can turn back", () => {
  const world = new World([], 12, true, true)
  world.resize(1200, 800, 10, 16)
  const extra = { key: "task", gradient: taskColors.running }
  world.setExtras([extra])
  const shark = world.sharks[0]
  shark.heading = 0
  for (let i = 0; i < shark.nodes.length; i += 2) {
    shark.nodes[i] = 1080 - shark.length * i / (shark.nodes.length - 2)
    shark.nodes[i + 1] = 400
  }
  world.setExtras([])
  for (let frame = 0; frame < 180 && shark.nodes[0] < 1200; frame++) world.step(1 / 60)
  expect(shark.nodes[0]).toBeGreaterThanOrEqual(1200)
  expect(shark.nodes.at(-2)!).toBeLessThan(1200)
  expect(world.sharks[0]).toBe(shark)
  world.setExtras([extra])
  expect(world.sharks).toHaveLength(1)
  expect(world.sharks[0]).toBe(shark)
  expect(shark.exitHeading).toBeUndefined()
  for (let frame = 0; frame < 420; frame++) world.step(1 / 60)
  expect(shark.returning).toBe(false)
  expect(shark.nodes[0]).toBeLessThan(1200)
  world.setExtras([])
  for (let frame = 0; frame < 600 && world.sharks.length; frame++) world.step(1 / 60)
  expect(world.sharks).toHaveLength(0)
  const xs = shark.nodes.filter((_, i) => i % 2 === 0)
  const ys = shark.nodes.filter((_, i) => i % 2 === 1)
  expect(Math.max(...xs) < 0 || Math.min(...xs) > 1200 || Math.max(...ys) < 0 || Math.min(...ys) > 800).toBe(true)
  world.setExtras([extra])
  world.setExtras([], false)
  expect(world.sharks).toHaveLength(0)
})
