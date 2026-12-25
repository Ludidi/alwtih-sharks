import { expect, test } from "bun:test"
import { createTaskPower } from "../src/workspace/task-power"
import { cliActivity } from "../src/workspace/codex-cli"

test("parallel work shares one assertion and the preference takes effect immediately", async () => {
  const calls: boolean[] = []
  const power = createTaskPower(
    async (active) => {
      calls.push(active)
    },
    (error) => {
      throw error
    },
  )
  await power.enable(true)
  void power.task("runtime", true)
  void power.task("term", true)
  await power.task("runtime", false)
  expect(calls).toEqual([false, true])
  await power.enable(false)
  await power.enable(true)
  await power.task("term", false)
  expect(calls).toEqual([false, true, false, true, false])
})

test("Codex work survives scrolling, releases on idle or exit", () => {
  const running = (text: string) => ({ state: "running" as const, outputBase64: btoa(text) })
  const work = "\x1b]7501;state=working:app=codex\x1b\\"
  expect(cliActivity(running(work))).toBe("running")
  expect(cliActivity(running(work + "a".repeat(18000)))).toBeUndefined()
  expect(cliActivity(running(work + "\x1b]7501;state=idle"))).toBe("idle")
  expect(cliActivity(running(work + "\x1b]7501;state=waiting"))).toBe("requires_action")
  expect(cliActivity({ ...running(work), state: "exited" })).toBeNull()
  expect(cliActivity(running("open shell"))).toBeUndefined()
})
