import { expect, test } from "bun:test"
import { createFakeAgent, FakeHubPort } from "@alwith/module-chat/testing"
import type { Session } from "@alwith/module-chat/client"
import { DidiClient } from "../src/side-chat/client"
import { appliedIndex, discussion, progress, sideItems } from "../src/side-chat/decisions"
import { collect, sendWhenIdle, summarize } from "../src/side-chat/apply"

function msg(kind: "assistant" | "user" | "thought", text: string, id: string): Session["items"][number] {
  return {
    id,
    kind,
    at: 0,
    echo: null,
    replayed: true,
    _meta: { codex: { turnId: id.split("-")[0] } },
    content: [{ type: "text", text }],
  }
}
const items = [
  msg("user", "parent", "0"),
  msg("assistant", "inherited", "0-a"),
  msg("user", "one", "1"),
  msg("assistant", "A", "1-a"),
  msg("thought", "secret", "2-t"),
  msg("user", "two", "2"),
  msg("assistant", "B", "2-a"),
]
const decisions = ["a", "b"].map((id) => ({
  id,
  topic: id,
  end: "2",
  messages: [{ question: "two", answer: "B" }],
}))
test("only public side messages after the last decision are summarized", () => {
  const side = sideItems({ items }, "0")
  expect(discussion(side).messages).toEqual([
    { question: "one", answer: "A" },
    { question: "two", answer: "B" },
  ])
  expect(discussion(side, "1").messages).toEqual(decisions[0].messages)
  expect(discussion(side, "2").ready).toBe(false)
  expect(discussion(side, "deleted").missing).toBe(true)
  expect(progress(items, true)).not.toContain("secret")
  expect(progress(items, true)).toContain("> AI · B")
})
test("one edited submission links both topics without storing transcripts", () => {
  const index = appliedIndex(
    { topics: { a: { label: "a", source: "original" } }, links: [] },
    decisions,
    "receipt",
    "native-turn",
  )
  expect(index.links[0].sides).toEqual(["a", "b"])
  expect(index.topics.a.source).toBe("original")
  expect(index.topics.b.applied).toBe("2")
  expect(index.links[0].turn).toBe("native-turn")
  expect(JSON.stringify(index)).not.toContain("two")
})
async function setup() {
  const fake = createFakeAgent()
  const port = new FakeHubPort(() => fake.app)
  const c = new DidiClient(async () => port, { agentId: "test", launch: { engine: "codex" } })
  await c.connect()
  fake.listSessions.current = async (r) => ({
    sessions: [],
    _meta: { didiSideParent: r._meta?.didiSideParent },
  })
  const parent = await c.newSession("/test")
  function state(state: Session["state"]) {
    c.store.setState({ sessions: { ...c.state.sessions, [parent]: { ...c.session(parent), state } } })
  }
  return { fake, c, parent, state }
}
test("confirmation waits through approval and running, then sends once to the original parent", async () => {
  const { fake, c, parent, state } = await setup()
  state("requires_action")
  const result = sendWhenIdle(c, parent, "edited", new AbortController().signal, () => {})
  state("running")
  await Promise.resolve()
  expect(fake.prompts).toHaveLength(0)
  state("idle")
  await result
  expect(fake.prompts.map((p) => [p.sessionId, p.text])).toEqual([[parent, "edited"]])
})
test("cancelling a queued decision never sends it", async () => {
  const { fake, c, parent, state } = await setup()
  state("running")
  const controller = new AbortController()
  const result = sendWhenIdle(c, parent, "edited", controller.signal, () => {})
  controller.abort()
  state("idle")
  await expect(result).rejects.toThrow()
  expect(fake.prompts).toHaveLength(0)
})
test("summary uses a disposable isolated fork and never prompts the parent", async () => {
  const { fake, c, parent } = await setup()
  fake.sessionOptions.current = () => [
    {
      type: "select",
      configId: "mode",
      name: "Mode",
      currentValue: "read-only",
      options: [{ name: "Read only", value: "read-only" }],
    },
  ]
  const answer = await summarize(c, parent, "/test", decisions, true, new AbortController().signal)
  expect(answer).toBeTruthy()
  expect(fake.forks.at(-1)?._meta?.didiSideChat).toBe("temporary")
  expect(fake.prompts).toHaveLength(1)
  expect(fake.prompts[0].sessionId).not.toBe(parent)
  expect(fake.prompts[0].text).toContain('"topic":"b"')
  expect(c.sideRows.size).toBe(0)
})
test("a missing previous marker cannot silently resubmit the entire conversation", async () => {
  const { c, parent } = await setup()
  const row = await c.createSide(parent, "/test", "attached")
  c.store.setState({
    sessions: { ...c.state.sessions, [row.id]: { ...c.session(row.id), state: "idle", items } },
  })
  await expect(
    collect(c, row, { label: "a", applied: "unknown" }, "a", true, new AbortController().signal),
  ).rejects.toThrow("无法定位")
})

test("replayed messages with different local IDs preserve the native decision boundary", async () => {
  const { c, parent } = await setup()
  const row = await c.createSide(parent, "/test", "attached")
  const replay = items.map((i) => ({ ...i, id: "replayed-" + i.id }))
  c.store.setState({
    sessions: { ...c.state.sessions, [row.id]: { ...c.session(row.id), state: "idle", items: replay } },
    forkOrigins: { [row.id]: { sourceId: parent, boundaryTurnId: "0" } },
  })
  const result = await collect(c, row, { label: "a", applied: "1" }, "a", true, new AbortController().signal)
  expect(result.messages).toEqual(decisions[0].messages)
  expect(result.end).toBe("2")
})

test("disconnection while queued stops delivery", async () => {
  const { fake, c, parent, state } = await setup()
  state("running")
  const task = sendWhenIdle(c, parent, "draft", new AbortController().signal, () => {})
  state("unknown")
  await expect(task).rejects.toThrow("unavailable")
  state("idle")
  expect(fake.prompts).toHaveLength(0)
})

test("no prompt is sent when read-only mode cannot be established", async () => {
  const { fake, c, parent } = await setup()
  fake.sessionOptions.current = () => []
  await expect(summarize(c, parent, "/test", decisions, true, new AbortController().signal)).rejects.toThrow()
  expect(fake.prompts).toHaveLength(0)
  expect(c.sideRows.size).toBe(0)
})
