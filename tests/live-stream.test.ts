import { test, expect } from "bun:test"
import type { CodexClient } from "@alwith/module-chat/client"
import { Planner, ActionStream } from "../scripts/live/stream"

const focus = JSON.stringify({ name: "computer_key", args: { effect: "routine", key: "cmd+l" } }) + "\n"
const type = JSON.stringify({ name: "computer_type", args: { effect: "routine", text: "synthetic" } }) + "\n"
const enter = JSON.stringify({ name: "computer_key", args: { effect: "routine", key: "enter" } }) + "\n"
function rig() {
  const listeners = new Set<() => void>()
  const items: unknown[] = []
  const turnEndedAt: Record<string, number> = {}
  const session = {
    attached: true,
    state: "running",
    configOptions: [{ configId: "mode", type: "select", currentValue: "read-only" }],
    items,
    turnEndedAt,
  }
  let n = 0,
    cancels = 0,
    part = { text: "", type: "text" }
  const client = {
    store: {
      subscribe(fn: () => void) {
        listeners.add(fn)
        return () => listeners.delete(fn)
      },
    },
    session: () => session,
    newSession: async () => "test",
    cancel: async () => {
      cancels++
    },
    prompt: async () => {
      const id = String(++n)
      part = { text: "", type: "text" }
      items.push(
        { kind: "user", id },
        { kind: "assistant", replayed: true, content: [{ type: "text", text: enter }] },
        { kind: "assistant", content: [part] },
      )
      return id
    },
  }
  return {
    planner: new Planner(client as unknown as CodexClient, "mock"),
    listeners,
    counts: () => [n, cancels],
    emit(text: string, done = false) {
      part.text = text
      if (done) turnEndedAt[String(n)] = 1
      listeners.forEach((fn) => fn())
    },
  }
}
test("first complete line runs before turn completion, repeated snapshots do not replay, three actions share one check", async () => {
  const r = rig(),
    events: string[] = []
  const task = r.planner.run(
    "mock",
    async (a) => {
      events.push(String(a.args.key ?? a.args.text))
    },
    async (kind) => {
      events.push(kind)
      return "fake"
    },
  )
  await Bun.sleep(0)
  r.emit(focus.trim())
  await Bun.sleep(0)
  expect(events).toEqual([])
  r.emit(focus)
  r.emit(focus)
  await Bun.sleep(0)
  expect(events).toEqual(["cmd+l"])
  r.emit(focus + type + enter + '{"check":true}', true)
  await Bun.sleep(0)
  expect(events).toEqual(["cmd+l", "synthetic", "enter", "verify"])
  expect(r.counts()).toEqual([2, 0])
  r.emit('{"done":"784219"}', true)
  expect(await task).toBe("784219")
  expect(r.listeners.size).toBe(0)
})
for (const reason of ["interrupted", "denied", "protocol"])
  test("drop queued input on " + reason, async () => {
    const r = rig(),
      events: string[] = []
    const gate = Promise.withResolvers<void>()
    const task = r.planner
      .run(
        "mock",
        async (a) => {
          events.push(a.name)
          await gate.promise
        },
        async () => {
          throw Error("unexpected frame")
        },
      )
      .catch((e) => e.message)
    await Bun.sleep(0)
    r.emit(focus + type)
    await Bun.sleep(0)
    if (reason === "interrupted") r.planner.cancel()
    if (reason === "protocol") r.emit("rewrite")
    if (reason === "denied") gate.reject(Error("denied"))
    expect(await task).toBe(reason)
    gate.resolve()
    await Bun.sleep(0)
    expect(events).toEqual(["computer_key"])
    expect(r.counts()).toEqual([1, 1])
    expect(r.listeners.size).toBe(0)
  })
test("reject invalid input and stale operations across a screen transition", async () => {
  const events: string[] = []
  for (const text of [
    enter + type,
    "hello",
    focus + "{}",
    '{"name":"computer_open","args":{"app":"/bin/sh"}}',
    focus.repeat(13),
  ]) {
    const stream = new ActionStream(
      new AbortController().signal,
      async (a) => {
        events.push(a.name)
      },
      () => {},
    )
    expect(() => stream.push(text, true)).toThrow()
  }
  await Bun.sleep(0)
  expect(events).toEqual([])
})
