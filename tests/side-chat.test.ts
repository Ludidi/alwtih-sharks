import { sideStatus } from "../src/side-chat/status"
import { expect, test } from "bun:test"
import { createFakeAgent, FakeHubPort } from "@alwith/module-chat/testing"
import { DidiClient, boundary } from "../src/side-chat/client"

test("Side Chat requests attached and temporary forks without listing ordinary chats", async () => {
  const fake = createFakeAgent()
  const port = new FakeHubPort(() => fake.app)
  const client = new DidiClient(async () => port, { agentId: "test", launch: { engine: "codex" } })
  await client.connect()
  const cwd = "/test"
  const parent = await client.newSession(cwd)
  fake.listSessions.current = async (request) => ({
    sessions: [],
    _meta: { didiSideParent: request._meta?.didiSideParent },
  })
  expect(await client.listSides(parent, cwd)).toEqual([])
  for (const mode of ["attached", "temporary"] as const) {
    const side = await client.createSide(parent, cwd, mode)
    expect(fake.forks.at(-1)?._meta?.didiSideChat).toBe(mode)
    expect(JSON.stringify(fake.forks.at(-1)?.systemPrompt)).toContain(boundary)
    expect(client.state.sessionList.some((r) => r.sessionId === side.id)).toBe(false)
    expect(client.state.sessions[side.id].attached).toBe(true)
    expect(client.state.sessions[parent].attached).toBe(true)
  }
})

test("an unpatched adapter cannot silently create ordinary forks from Side Chat", async () => {
  const fake = createFakeAgent()
  const port = new FakeHubPort(() => fake.app)
  const client = new DidiClient(async () => port, { agentId: "test", launch: { engine: "codex" } })
  await client.connect()
  const parent = await client.newSession("/test")
  fake.listSessions.current = async () => ({ sessions: [] })
  await expect(client.createSide(parent, "/test", "attached")).rejects.toThrow("adapter unavailable")
  expect(fake.forks).toHaveLength(0)
  const fork = await client.fork(parent, "/test")
  expect(client.state.sessionList.some((r) => r.sessionId === fork)).toBe(true)
  expect(fake.forks[0]._meta?.didiSideChat).toBeUndefined()
})

test("saved side chat listing is paged by parent and keeps children out of Chats", async () => {
  const fake = createFakeAgent()
  const port = new FakeHubPort(() => fake.app)
  const client = new DidiClient(async () => port, { agentId: "test", launch: { engine: "codex" } })
  await client.connect()
  const parent = await client.newSession("/test")
  fake.listSessions.current = async (r) => ({
    sessions: [{ sessionId: r.cursor ? "two" : "one", cwd: "/test", title: "side" }],
    nextCursor: r.cursor ? null : "page2",
    _meta: { didiSideParent: r._meta?.didiSideParent },
  })
  const rows = await client.listSides(parent, "/test")
  expect(rows.map((r) => r.id)).toEqual(["one", "two"])
  expect(rows.every((r) => r.parent === parent)).toBe(true)
  expect(client.state.sessionList.some((r) => client.sideRows.has(r.sessionId))).toBe(false)
  await expect(client.createSide("two", "/test", "temporary")).rejects.toThrow("Nested")
})

test("the side chat indicator reflects only this parent's current activity in priority order", () => {
  const rows = [{ id: "a" }, { id: "b" }, { id: "c" }]
  const states = {
    a: { state: "done", since: 10 },
    b: { state: "running", since: 5 },
    c: { state: "requires_action", since: 11 },
  } as const
  expect(sideStatus([], states, 10)).toBeUndefined()
  expect(sideStatus(rows.slice(0, 1), states, 11)).toBeUndefined()
  expect(sideStatus(rows.slice(0, 1), states, 10)).toBe("bg-blue-500")
  expect(sideStatus(rows.slice(0, 2), states, 10)).toBe("bg-yellow-500")
  expect(sideStatus(rows, states, 10)).toBe("bg-red-500")
})
