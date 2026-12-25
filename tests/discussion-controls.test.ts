import { test, expect } from "bun:test"
import { Control } from "../src/discussion/control"
import { priorContext, executionPrompt, type DiscussionDoc } from "../src/discussion/history"
import { modes, reviewCount, type Mode } from "../src/discussion/modes"
import { discuss, speaker, type Speech } from "../src/discussion/run"
import { initialLibrary } from "../src/discussion/teams"

const setup = () => initialLibrary((zh) => zh, ["mock"]).teams[0]
test("pause after concurrent answers, then deliver a targeted correction before review and synthesis", async () => {
  const wait = Promise.withResolvers<void>()
  const control = new Control((v) => {
    if (v) wait.resolve()
  })
  control.paused = true
  const calls: { role: string; phase: string; prompt: string }[] = []
  const events: Speech[] = []
  const result = discuss(
    "topic",
    setup(),
    new AbortController().signal,
    async (role, _, phase, prompt, stream) => {
      calls.push({ role, phase, prompt })
      stream?.("partial")
      return phase === "followup" ? "revised evidence" : "answer"
    },
    (e) => events.push(e),
    { control },
  )
  await wait.promise
  expect(calls.length).toBe(3)
  expect(events.some((e) => e.partial === "partial" && !e.answer)).toBe(true)
  control.pending.push({ target: "1", text: "new budget" })
  control.resume()
  expect(await result).toBe(true)
  expect(calls[3].phase).toBe("followup")
  expect(calls[3].role).toBe("1")
  expect(calls[4].prompt).toContain("new budget")
  expect(calls.at(-1)?.prompt).toContain("revised evidence")
  expect(calls.at(-1)?.prompt).toContain("new budget")
})
test("aborting a paused round releases the waiter", async () => {
  const c = new AbortController()
  const control = new Control()
  control.paused = true
  const waiting = control.checkpoint(c.signal)
  c.abort()
  await expect(waiting).rejects.toThrow()
})
test("eight modes carry distinct instructions with anonymous chair inputs where required", async () => {
  const outputs = new Set<string>()
  for (const mode of Object.keys(modes) as Mode[]) {
    const team = setup()
    team.mode = mode
    team.rounds = 0
    const prompts: string[] = []
    await discuss(
      "topic",
      team,
      new AbortController().signal,
      async (_, __, ___, prompt) => {
        prompts.push(prompt)
        return "response"
      },
      () => {},
    )
    expect(prompts).toHaveLength((reviewCount(team) + 1) * 3 + 1)
    if (mode === "vote" || mode === "delphi") expect(prompts.at(-1)).not.toContain(team.roles[0].name)
    outputs.add(prompts.at(-1)!)
  }
  expect(outputs.size).toBe(8)
})
test("follow-up uses prior discussion, handoff excludes attachments, drafts and role configuration", async () => {
  const doc: DiscussionDoc = {
    id: "k",
    team: setup(),
    files: [{ name: "file", text: "private-file", size: 1 }],
    updated: 1,
    turns: [
      {
        question: "topic",
        target: "",
        status: "done",
        entries: [
          { phase: "opening", name: "r", model: "mock", round: 0, key: "A1", answer: "private-draft" },
          { phase: "final", name: "", model: "mock", round: 1, key: "final", answer: "conclusion" },
        ],
      },
    ],
  }
  const prompt = executionPrompt(doc)
  expect(prompt).toContain("conclusion")
  for (const x of ["private-file", "private-draft", doc.team.roles[0].challenge]) expect(prompt).not.toContain(x)
  const roles: string[] = []
  await discuss(
    "why",
    doc.team,
    new AbortController().signal,
    async (id, _, __, text) => {
      roles.push(id)
      expect(text).toContain("conclusion")
      return "details"
    },
    () => {},
    { target: "1", context: priorContext(doc) },
  )
  expect(roles).toEqual(["1"])
  doc.turns[0].status = "failed"
  expect(() => executionPrompt(doc)).toThrow()
})
test("stream emits only new assistant text until matching receipt ends", async () => {
  const chunks: string[] = []
  const state = {
    attached: true,
    turnEndedAt: {} as Record<string, number>,
    configOptions: [
      { configId: "model", type: "select", currentValue: "mock" },
      { configId: "mode", type: "select", currentValue: "read-only" },
    ],
    items: [
      { kind: "user", id: "receipt", content: [] },
      { kind: "thought", id: "t", content: [{ type: "text", text: "secret" }] },
      { kind: "assistant", id: "a", content: [{ type: "text", text: "first" }] },
    ],
  }
  let update = () => {}
  const ready = Promise.withResolvers<void>()
  const mock = {
    createQuickChat: async () => "s",
    session: () => state,
    prompt: async () => "receipt",
    store: {
      subscribe: (cb: () => void) => {
        update = cb
        ready.resolve()
        return () => {}
      },
    },
  }
  const result = speaker(mock as unknown as Parameters<typeof speaker>[0], new AbortController().signal)(
    "a",
    "mock",
    "opening",
    "test",
    (s) => chunks.push(s),
  )
  await ready.promise
  update()
  state.items[2].content[0].text = "first second"
  update()
  state.turnEndedAt.receipt = 1
  update()
  expect(await result).toBe("first second")
  expect(chunks).toEqual(["first", "first second"])
})

import { tally } from "../src/discussion/modes"
test("anonymous ballots reject self votes, multiple choices and missing candidates", () => {
  expect(
    tally([
      { key: "A1", answer: "blue" },
      { key: "A2", answer: "red" },
      { key: "B1", answer: "VOTE: A2" },
      { key: "B2", answer: "VOTE: A2" },
      { key: "B3", answer: "VOTE: A1\nVOTE: A2" },
      { key: "B4", answer: "VOTE: A9" },
    ]),
  ).toEqual({ votes: { A1: 0, A2: 1 }, invalid: 3 })
})
