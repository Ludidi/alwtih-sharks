import { expect, test } from "bun:test"
import type { Session } from "@alwith/module-chat/client"
import { readAnswer } from "../src/chat-answer"
import { discuss, speaker, type Speech } from "../src/discussion/run"

import { initialLibrary, restoreLibrary, issue } from "../src/discussion/teams"
const zh = (s: string) => s
function panel(rounds = 1) {
  const team = initialLibrary(zh, ["shared"]).teams[0]
  team.rounds = rounds
  team.roles[2].enabled = false
  team.chair = "judge"
  return team
}
test("two independent roles on one model review only one another and the chair receives attributed sources", async () => {
  const team = panel(2)
  const events: Speech[] = []
  const calls: string[] = []
  const ok = await discuss(
    "topic",
    team,
    new AbortController().signal,
    async (id, model, phase, text) => {
      calls.push(text)
      expect(model).toBe(phase === "final" ? "judge" : "shared")
      return id + "-" + phase + "-" + calls.length
    },
    (e) => events.push(e),
  )
  expect(ok).toBe(true)
  expect(calls).toHaveLength(7)
  expect(calls[0]).toContain(team.roles[0].challenge)
  expect(calls[0]).toContain(team.roles[0].evidence)
  expect(calls[0]).not.toContain(team.roles[1].method)
  expect(calls[1]).not.toContain("0-opening")
  expect(calls[2]).toContain("1-opening")
  expect(calls[2]).not.toContain("0-opening")
  expect(calls[2]).not.toContain(team.roles[1].name)
  expect(calls[3]).toContain("0-opening")
  expect(calls[4]).toContain("1-review-4")
  expect(calls[6]).toContain(team.brief)
  expect(calls[6]).toContain(team.roles[1].name)
  expect(calls[6]).not.toContain(team.roles[2].name)
  for (const key of ["A1", "A2", "B1", "B2", "C1", "C2"]) expect(calls[6]).toContain(key)
  expect(events.at(-1)?.answer).toBe("chair-final-7")
})
test("an incomplete panel does not fabricate consensus or retry", async () => {
  const events: Speech[] = []
  const ok = await discuss(
    "topic",
    panel(),
    new AbortController().signal,
    async (id) => {
      if (id === "1") throw Error("offline")
      return "alone"
    },
    (e) => events.push(e),
  )
  expect(ok).toBe(false)
  expect(events.filter((e) => e.error).map((e) => e.error)).toEqual(["offline"])
  expect(events.every((e) => e.phase === "opening")).toBe(true)
})
test("review can be disabled", async () => {
  const steps: string[] = []
  await discuss(
    "topic",
    panel(0),
    new AbortController().signal,
    async (_, __, phase) => {
      steps.push(phase)
      return "reply"
    },
    () => {},
  )
  expect(steps).toEqual(["opening", "opening", "final"])
})
test("library keeps edited methods, rejects corrupt settings and blocks unavailable models", () => {
  const lib = initialLibrary(zh, ["x"])
  lib.teams[0].roles[0].method = "自定义"
  expect(restoreLibrary(JSON.stringify(lib))).toEqual(lib)
  expect(issue(lib.teams[0], ["x"], zh)).toBe("")
  expect(issue(lib.teams[0], ["y"], zh)).toBeTruthy()
  lib.teams[0].roles[1].name = lib.teams[0].roles[0].name
  expect(issue(lib.teams[0], ["x"], zh)).toBeTruthy()
  lib.teams[0].roles[1].id = lib.teams[0].roles[0].id
  expect(restoreLibrary(JSON.stringify(lib))).toBeNull()
  expect(restoreLibrary("{")).toBeNull()
})

test("only the matching completed turn contributes assistant text", () => {
  const message = (kind: string, id: string) => ({ kind, id, content: [{ type: "text", text: id }] })
  const session = {
    attached: true,
    turnEndedAt: { first: 1 },
    items: [
      message("user", "first"),
      message("assistant", "old"),
      message("user", "second"),
      message("thought", "private"),
      message("assistant", "answer"),
    ],
  } as unknown as Session
  expect(readAnswer(session, "second")).toBeUndefined()
  session.turnEndedAt.second = 2
  expect(readAnswer(session, "second")).toBe("answer")
})

test("stop cancels the outstanding model request and unsubscribes", async () => {
  const controller = new AbortController()
  let cancelled = 0,
    unsubscribed = false
  let started!: () => void
  const ready = new Promise<void>((resolve) => {
    started = resolve
  })
  const mock = {
    createQuickChat: async () => "s",
    session: () => ({
      attached: true,
      turnEndedAt: {},
      configOptions: [
        { configId: "model", type: "select", currentValue: "a" },
        { configId: "mode", type: "select", currentValue: "read-only" },
      ],
    }),
    prompt: async () => "message",
    cancel: async () => {
      cancelled++
    },
    store: {
      subscribe: () => {
        started()
        return () => {
          unsubscribed = true
        }
      },
    },
  }
  const result = speaker(mock as unknown as Parameters<typeof speaker>[0], controller.signal)(
    "role",
    "a",
    "opening",
    "topic",
  )
  await ready
  controller.abort()
  await expect(result).rejects.toThrow()
  expect(cancelled).toBe(1)
  expect(unsubscribed).toBe(true)
})

test("shared model gets isolated sessions per role, reused only by that role for reviews", async () => {
  let counter = 0
  const sent: string[] = []
  const mock = {
    createQuickChat: async () => "s" + ++counter,
    session: (id: string) => ({
      attached: true,
      turnEndedAt: { receipt: 1 },
      configOptions: [
        { configId: "model", type: "select", currentValue: "shared" },
        { configId: "mode", type: "select", currentValue: "read-only" },
      ],
      items: [
        { kind: "user", id: "receipt" },
        { kind: "assistant", content: [{ type: "text", text: id }] },
      ],
    }),
    prompt: async (id: string) => {
      sent.push(id)
      return "receipt"
    },
    store: { subscribe: () => () => {} },
  }
  const signal = new AbortController().signal
  const team = panel(2)
  team.chair = "shared"
  await discuss("test", team, signal, speaker(mock as unknown as Parameters<typeof speaker>[0], signal), () => {})
  expect(sent).toEqual(["s1", "s2", "s1", "s2", "s1", "s2", "s3"])
})
