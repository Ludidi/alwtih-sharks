import { expect, test } from "bun:test"
import { changed } from "../src/voice/live-screen"
import { isOwnedRam } from "../scripts/live/memory"
import { resolve, join } from "node:path"
import { saveFrame } from "../scripts/live/archive"
import { mkdtempSync, rmSync, readdirSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"

test("Sharks Live never accepts physical drives, partitions or a different image", () => {
  const image = { "image-path": "ram://524288", "system-entities": [{ "dev-entry": "/dev/disk800" }] }
  expect(isOwnedRam([image], "/dev/disk800")).toBe(true)
  expect(isOwnedRam([image], "/dev/disk800s1")).toBe(false)
  expect(isOwnedRam([image], "/dev/disk80")).toBe(false)
  expect(isOwnedRam([{ ...image, "image-path": "/private/tmp/disk.dmg" }], "/dev/disk800")).toBe(false)
  expect(isOwnedRam([], "/dev/disk0")).toBe(false)
})

test("screen waits ignore tiny changes and wake on 28 changed tiles", () => {
  const base = new Uint8ClampedArray(64 * 36 * 4)
  const next = base.slice()
  expect(changed(base, next)).toBe(false)
  next.fill(255, 0, 27 * 4)
  expect(changed(base, next)).toBe(false)
  next[27 * 4] = 80
  expect(changed(base, next)).toBe(true)
})

test("the isolated screen MCP serves images only via the authenticated local request", async () => {
  const token = crypto.randomUUID()
  const requests: string[] = []
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      expect(req.headers.get("authorization")).toBe("Bearer " + token)
      requests.push(new URL(req.url).pathname)
      return new Response(requests.length === 1 ? "/9j/abc=" : "")
    },
  })
  try {
    const body =
      ["screen_current", "screen_wait", "not-a-tool"]
        .map((name, id) => JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name } }))
        .join("\n") + "\n"
    const child = Bun.spawn([process.execPath, resolve("scripts/live/worker.ts"), "--tools"], {
      env: { ...process.env, SHARKS_FRAME_PORT: String(server.port), SHARKS_FRAME_TOKEN: token },
      stdin: new Blob([body]),
      stdout: "pipe",
      stderr: "ignore",
    })
    const text = await new Response(child.stdout).text()
    expect(await child.exited).toBe(0)
    const results = text
      .trim()
      .split("\n")
      .map((s) => JSON.parse(s))
    expect(requests).toEqual(["/screen_current", "/screen_wait"])
    expect(results[0].result.content).toEqual([{ type: "image", mimeType: "image/jpeg", data: "/9j/abc=" }])
    expect(results[1].result.content[0].type).toBe("text")
    expect(results[2].error.code).toBe(-32601)
  } finally {
    server.stop(true)
  }
})

test("only a call with an explicit archive folder saves a frame", () => {
  const root = mkdtempSync(join(tmpdir(), "sharks-optin-"))
  try {
    saveFrame(undefined, "dGVzdA==", 1)
    expect(readdirSync(root)).toEqual([])
    saveFrame(root, "dGVzdA==", 2)
    const files = readdirSync(root)
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/^\d+-2\.jpg$/)
    expect(readFileSync(join(root, files[0]), "utf8")).toBe("test")
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

import { validAction, driveTools } from "../scripts/live/drive"

test("Drive bounds native input and rejects commands, unsafe URLs and hidden keystrokes", () => {
  expect(validAction("computer_open", { app: "browser" })).toBe(true)
  expect(validAction("computer_open", { app: "Terminal" })).toBe(true)
  expect(validAction("computer_open", { app: "browser", args: "--flag" })).toBe(false)
  expect(validAction("computer_click", { button: "left", effect: "routine", x: 1001, y: 10 })).toBe(false)
  expect(validAction("computer_drag", { x: 0, y: 0, x2: 1000, y2: 1000, effect: "routine" })).toBe(true)
  expect(validAction("computer_key", { effect: "routine", key: "cmd+q" })).toBe(false)
  expect(validAction("computer_type", { effect: "routine", text: "send\n" })).toBe(false)
  expect(validAction("computer_type", { effect: "routine", text: "你好" })).toBe(true)
  expect(validAction("computer_url", { url: "file:///private/tmp" })).toBe(false)
  expect(validAction("computer_url", { url: "https://example.org/" })).toBe(true)
  expect(validAction("__proto__", {})).toBe(false)
})

test("Voice MCP cannot submit actions and Drive can only join a task", async () => {
  const actions: unknown[] = []
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      actions.push(await req.json())
      return new Response("", { status: 409 })
    },
  })
  try {
    for (const drive of [false, true]) {
      const child = Bun.spawn([process.execPath, resolve("scripts/live/worker.ts"), "--tools"], {
        env: {
          ...process.env,
          SHARKS_LIVE_DRIVE: drive ? "1" : "0",
          SHARKS_FRAME_PORT: String(server.port),
          SHARKS_FRAME_TOKEN: crypto.randomUUID(),
        },
        stdin: new Blob([
          [
            { id: 0, method: "tools/list" },
            { id: 3, method: "tools/call", params: { name: "live_result", arguments: {} } },
            { id: 4, method: "tools/call", params: { name: "live_result", arguments: { app: "browser" } } },
            ...["browser", "/bin/sh"].map((app, i) => ({
              id: i + 1,
              method: "tools/call",
              params: { name: "computer_open", arguments: { app } },
            })),
          ]
            .map((v) => JSON.stringify(v) + "\n")
            .join(""),
        ]),
        stdout: "pipe",
        stderr: "ignore",
      })
      const [list, join, invalid, first, second] = (await new Response(child.stdout).text())
        .trim()
        .split("\n")
        .map((s) => JSON.parse(s))
      expect(await child.exited).toBe(0)
      expect(list.result.tools).toHaveLength(drive ? 1 : 2)
      expect(actions).toEqual(drive ? [{}] : [])
      for (const result of [first, second]) expect(result.error.code).toBe(-32601)
      for (const result of [join, invalid])
        expect(drive ? result.result.isError : result.error.code).toBe(drive ? true : -32601)
    }
  } finally {
    server.stop(true)
  }
})

import { steps, authorizedTool, failures } from "../scripts/live/policy"
import { MotionGate, framePacket } from "../src/voice/live-motion"
import { Observer } from "../scripts/live/observe"
import type { CodexClient, Session, PendingAction } from "@alwith/module-chat/client"

test("Drive approvals match the session, MCP request, server and once-only option", () => {
  const call = {
    sessionId: "live",
    kind: "permission",
    params: {
      _meta: { is_mcp_tool_approval: true },
      subject: { type: "tool_call", toolCall: { toolCallId: "42" } },
      options: [{ kind: "allow_once", optionId: "allow_once" }],
    },
  }
  const allowed = (server: string, tool: string, request: unknown = call) =>
    authorizedTool(
      request as PendingAction,
      { id: "live", items: [{ kind: "tool", id: "42", rawInput: { server, tool } }] } as unknown as Session,
    )
  expect(allowed("sharks", "live_result")).toBe(true)
  expect(allowed("sharks", "computer_open")).toBe(false)
  expect(allowed("other", "live_result")).toBe(false)
  expect(allowed("sharks", "shell")).toBe(false)
  expect(allowed("sharks", "live_result", { ...call, sessionId: "observer" })).toBe(false)
  expect(allowed("sharks", "live_result", { ...call, params: { ...call.params, _meta: {} } })).toBe(false)
  expect(allowed("sharks", "live_result", { ...call, params: { ...call.params, options: [] } })).toBe(false)
})

test("batch validates every action before dispatch and does not nest or exceed 12 steps", () => {
  const move = { name: "computer_move", args: { x: 200, y: 350 } }
  const click = { name: "computer_click", args: { x: 200, y: 350, button: "left", effect: "routine" } }
  expect(steps("computer_batch", { steps: [move, click] })).toEqual([move, click])
  for (const list of [
    [],
    Array(13).fill(move),
    [move, { name: "computer_batch", args: { steps: [move] } }],
    [move, { name: "computer_open", args: { app: "/bin/sh" } }],
  ])
    expect(steps("computer_batch", { steps: list })).toBeUndefined()
  expect(new Set(Object.values(failures)).size).toBe(Object.keys(failures).length)
})

test("motion alerts back off after idle turns and recover on speech", () => {
  const gate = new MotionGate()
  expect(gate.eligible(69, 0)).toBe(false)
  expect(gate.eligible(70, 0)).toBe(true)
  expect(gate.eligible(100, 599)).toBe(false)
  for (let i = 0; i < 3; i++) gate.result(false)
  expect(gate.eligible(340, 600)).toBe(false)
  expect(gate.eligible(350, 600)).toBe(true)
  expect(gate.eligible(400, 6500)).toBe(false)
  gate.speech(6800)
  expect(gate.eligible(72, 9000)).toBe(false)
  expect(gate.eligible(72, 9400)).toBe(true)
  expect(framePacket("123:/9j/abc")).toEqual({ display: 123, data: "/9j/abc" })
  expect(framePacket("changed").failure).toBe("stale")
  expect(() => framePacket("0:/9j/abc")).toThrow()
})
test("passive observations use a separate ephemeral read-only session and drop cancelled answers", async () => {
  let cancel = 0
  const fake = {
    async newSession(_dir: string, config: unknown) {
      expect(config).toMatchObject({
        meta: { codex: { ephemeral: true } },
        mcpServers: [],
        configOptions: [{ configId: "mode", value: "read-only" }],
      })
      return "observer"
    },
    session: () => ({
      configOptions: [{ configId: "mode", type: "select", currentValue: "read-only" }],
      attached: true,
      state: "idle",
      turnEndedAt: { receipt: 1 },
      items: [
        { id: "receipt", kind: "user" },
        { kind: "assistant", content: [{ type: "text", text: "Task finished" }] },
      ],
    }),
    async prompt() {
      return "receipt"
    },
    async cancel(id: string) {
      expect(id).toBe("observer")
      cancel++
    },
  }
  const observer = new Observer(fake as unknown as CodexClient, "mock")
  expect(await observer.inspect("synthetic", true)).toBe("Task finished")
  const running = observer.inspect("synthetic", true)
  observer.cancel()
  expect(await running).toBe("")
  expect(cancel).toBe(1)
})

import { driveConfig } from "../scripts/live/policy"
test("Drive delegates only joining results and preserves explicit approval rules", () => {
  const key = "mcp_servers.sharks.tools.live_result.approval_mode"
  const base = { features: { default_mode_request_user_input: true }, another: "unchanged" }
  const overrides = { [key]: "approve" }
  expect(JSON.parse(driveConfig(JSON.stringify(base)))).toEqual({ ...base, ...overrides })
  for (const configured of [
    { [key]: "prompt" },
    { "mcp_servers.sharks.default_tools_approval_mode": "prompt" },
    { mcp_servers: { sharks: { enabled: false } } },
  ]) {
    expect(JSON.parse(driveConfig(JSON.stringify(configured)))).toEqual(configured)
  }
  expect(driveTools.find((t) => t.name === "computer_open")?.annotations).toMatchObject({
    readOnlyHint: false,
    destructiveHint: false,
  })
  expect(validAction("computer_open", { app: "browser" })).toBe(true)
  expect(validAction("computer_open", { app: "browser", url: "https://example.org/" })).toBe(false)
  expect(validAction("computer_open", { app: "/bin/sh" })).toBe(false)
})

test("website and typing commands reach the native decision gate without unsafe URL rewriting", () => {
  const plan = [
    { name: "computer_url", args: { url: "https://www.google.com" } },
    { name: "computer_key", args: { effect: "routine", key: "cmd+l" } },
    { name: "computer_type", args: { effect: "routine", text: "谷歌" } },
    { name: "computer_key", args: { effect: "routine", key: "enter" } },
  ]
  for (const action of plan) expect(steps(action.name, action.args)).toEqual([action])
  expect(steps("computer_batch", { steps: plan })).toEqual(plan)
  for (const url of [
    "file:///etc/hosts",
    "http://example.org",
    "https://user:pass@example.org",
    "https://foo.invalid/../private",
    "javascript:alert(1)",
  ])
    expect(steps("computer_url", { url })).toBeUndefined()
})

import { quickStart } from "../src/voice/live-preferences"
test("one-click Live needs remembered consent and all system permissions, always follows pointer with no archive", () => {
  const access = { screen: true, accessibility: true, microphone: true, displays: [1, 2] }
  expect(quickStart(0, access)).toBeNull()
  expect(quickStart(124, access)).toBeNull()
  expect(quickStart(1, access)).toEqual({ save: false, display: 0, proactive: false })
  expect(quickStart(3, access)).toEqual({ save: false, display: 0, proactive: true })
  for (const key of ["screen", "accessibility", "microphone"])
    expect(quickStart(3, { ...access, [key]: false })).toBeNull()
  expect(quickStart(3, { ...access, displays: [] })).toBeNull()
})

test("all mouse commands require effect classification even in batches", () => {
  for (const button of ["left", "right", "double"]) {
    const args = { x: 23, y: 75, button }
    expect(validAction("computer_click", args)).toBe(false)
    for (const effect of ["routine", "sensitive", "uncertain"]) {
      expect(validAction("computer_click", { ...args, effect })).toBe(true)
    }
  }
  const args = { x: 1, y: 2, x2: 90, y2: 230 }
  expect(steps("computer_batch", { steps: [{ name: "computer_drag", args }] })).toBeUndefined()
  expect(validAction("computer_drag", { ...args, effect: "allow" })).toBe(false)
})

import { grants, routineMask, temporaryGrant } from "../src/voice/live-preferences"
test("keyboard and mouse grants do not reuse legacy or startup flags", () => {
  expect(routineMask & (1 | 2 | 16 | 32 | 64)).toBe(0)
  expect(
    quickStart(routineMask, { screen: true, microphone: true, accessibility: true, displays: [1] }),
  ).toBeNull()
  expect(temporaryGrant(1024, "keyboard")).toBe(true)
  expect(temporaryGrant(1024, "mouse")).toBe(false)
  expect(temporaryGrant(256, "mouse")).toBe(true)
  expect(temporaryGrant(grants.keyboard, "keyboard")).toBe(false)
  expect(temporaryGrant(grants.launch, "startup")).toBe(false)
})
test("keyboard effect is required on single and batched actions", () => {
  for (const [name, args] of [
    ["computer_type", { text: "hello" }],
    ["computer_key", { key: "enter" }],
  ] as const) {
    expect(validAction(name, args)).toBe(false)
    expect(steps("computer_batch", { steps: [{ name, args }] })).toBeUndefined()
    for (const effect of ["routine", "sensitive", "uncertain"])
      expect(validAction(name, { ...args, effect })).toBe(true)
  }
})

import { liveActive, permissionValue } from "../src/voice/live-preferences"
test("routine selector distinguishes mixed and active-call scopes independently of startup", () => {
  expect(permissionValue(3 | liveActive, "routine")).toBe("ask")
  expect(permissionValue(3 | routineMask, "routine")).toBe("always")
  expect(permissionValue(grants.website | 3, "routine")).toBe("mixed")
  expect(permissionValue(256 | liveActive, "routine")).toBe("mixed")
  expect(permissionValue(256 | liveActive, "mouse")).toBe("call")
  expect(permissionValue(routineMask | 3, "startup")).toBe("remember")
  expect(permissionValue(1, "startup")).toBe("rememberQuiet")
})

test("Live app launcher accepts names without enumerating installed apps or running commands", () => {
  for (const app of ["飞书", "Feishu", "Lark", "Visual Studio Code", "新应用.app", "Terminal"]) {
    expect(validAction("computer_open", { app })).toBe(true)
  }
  for (const app of [
    "",
    "   ",
    "https://example.com",
    "/Applications/Notes.app",
    "../Terminal",
    "--args",
    "a\nb",
    "file:foo",
  ]) {
    expect(validAction("computer_open", { app })).toBe(false)
  }
  expect(driveTools.find((t) => t.name === "computer_open")?.inputSchema.properties).toMatchObject({
    app: { type: "string" },
  })
})
