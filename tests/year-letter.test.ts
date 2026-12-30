import { expect, test } from "bun:test"
import { createFakeAgent, FakeHubPort } from "@alwith/module-chat/testing"
import { DidiClient } from "../src/side-chat/client"
import { readTank } from "../src/workspace/tank-data"
import { letterPrompt, monthsOf2026, writeLetter } from "../src/workspace/year-letter"

function row(date: string, title: string) {
  return { sessionId: date, cwd: "/test", archived: false, title, createdAt: date, updatedAt: date }
}
test("2026 sampling retains early and late months and ignores archived sessions", () => {
  const jan = Array.from({ length: 23 }, (_, i) =>
    row("2026-01-" + String(i + 1).padStart(2, "0") + "T12:00:00", String(i)),
  )
  const months = monthsOf2026([
    ...jan.reverse(),
    row("2025-03-11", "old"),
    row("2026-12-20", "dec"),
    { ...row("2026-12-12", "archive"), archived: true },
  ])
  expect(months[0]).toHaveLength(10)
  expect(months[0][0].title).toBe("0")
  expect(months[0].at(-1)?.title).toBe("22")
  expect(months[11].map((r) => r.title)).toEqual(["dec"])
  expect(months[2]).toHaveLength(0)
})
test("letter card migrates beside quota and stays movable and hideable", () => {
  const prefs = readTank(JSON.stringify({ order: ["heatmap", "quota", "tokens"] }))
  expect(prefs.order.slice(0, 4)).toEqual(["heatmap", "quota", "letter2026", "tokens"])
  prefs.hidden.push("letter2026")
  expect(readTank(JSON.stringify(prefs))).toEqual(prefs)
})
async function setup() {
  const fake = createFakeAgent()
  const port = new FakeHubPort(() => fake.app)
  const c = new DidiClient(async () => port, { agentId: "test", launch: { engine: "codex" } })
  await c.connect()
  fake.sessionOptions.current = () => [
    {
      type: "select",
      configId: "mode",
      name: "Mode",
      currentValue: "read-only",
      options: [{ name: "Read only", value: "read-only" }],
    },
  ]
  return { fake, c }
}
test("letter is a new private thread with the exact user prompt, never listed, closed on finish", async () => {
  const { fake, c } = await setup()
  const rows = [row("2026-07-15", "动画设计"), row("2026-02-15", "API KEY=private-example")]
  c.store.setState({ sessionList: rows, sessionListLoaded: true })
  const listed: string[] = []
  const stop = c.store.subscribe((s) => {
    listed.push(...s.sessionList.map((r) => r.sessionId))
  })
  const output = await writeLetter(c, true, new AbortController().signal, () => {})
  stop()
  expect(fake.opened[0].meta).toMatchObject({ codex: { ephemeral: true } })
  expect(fake.prompts[0].text).toContain(letterPrompt)
  expect(fake.prompts[0].text).toContain("动画设计")
  expect(fake.prompts[0].text).not.toContain("private-example")
  expect(output).toContain("reply:")
  expect(listed).not.toContain(fake.opened[0].sessionId)
  expect(c.state.sessions[fake.opened[0].sessionId]).toBeUndefined()
})
test("missing read-only mode prevents prompting", async () => {
  const { fake, c } = await setup()
  fake.listSessions.current = async () => ({ sessions: [] })
  fake.sessionOptions.current = () => []
  await expect(writeLetter(c, false, new AbortController().signal, () => {})).rejects.toThrow()
  expect(fake.prompts).toHaveLength(0)
  expect(c.state.sessionList).toHaveLength(0)
})
