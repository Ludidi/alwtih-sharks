import { expect, test } from "bun:test"
import { gatewayModelId, type ProviderSnapshot } from "@alwith/module-chat/settings"
import { readAttachments } from "../src/discussion/attachments"
import { discussionModels } from "../src/discussion/models"
import { speaker } from "../src/discussion/run"

const zh = (v: string) => v
test("files decode as text without mutating the previous selection or silently truncating", async () => {
  const files = await readAttachments([], [new File(["讨论资料"], "notes.md"), new File(["test"], "code.ts")], zh)
  expect(files.map((f) => f.text)).toEqual(["讨论资料", "test"])
  await expect(readAttachments(files, [new File(["b"], "notes.md")], zh)).rejects.toThrow("同名")
  await expect(readAttachments(files, [new File(["a".repeat(60000)], "a.txt")], zh)).rejects.toThrow("60,000")
  await expect(readAttachments(files, [new File([new Uint8Array([0, 255])], "a.bin")], zh)).rejects.toThrow(
    "UTF-8",
  )
  expect(files.length).toBe(2)
})

test("configured providers use their active model IDs, custom gateways and no stale entries", () => {
  const snapshot: ProviderSnapshot = {
    providers: {
      minimax: { configured: true, modelIds: ["MiniMax-M4"], region: null, base_url: null },
      zhipu: { configured: false, region: null, base_url: null },
    },
    customProviders: [
      {
        id: "custom_test",
        baseUrl: "https://example.com",
        name: "Other",
        models: [{ api_id: "v/test", label: "Assistant" }],
      },
    ],
    revision: 1,
    appliedRevision: 1,
    status: "applied",
    error: null,
  }
  const native = { id: "gpt-test", name: "GPT" }
  const session = [native, native, { id: gatewayModelId("minimax", "MiniMax-M4"), name: "old" }]
  const models = discussionModels(session, snapshot)
  expect(models.map((m) => m.id)).toEqual([
    native.id,
    gatewayModelId("minimax", "MiniMax-M4"),
    gatewayModelId("custom_test", "v/test"),
  ])
  expect(models[2].name).toContain("Assistant")
  expect(discussionModels(session, { ...snapshot, providers: {}, customProviders: [] })).toEqual([native])
})

test("participants and chair get original attachments once, with the chosen gateway model", async () => {
  const model = gatewayModelId("minimax", "MiniMax-M4")
  const calls: unknown[][] = []
  const mock = {
    createQuickChat: async ({ configOptions }: { configOptions: { value: string }[] }) => {
      expect(configOptions[0].value).toBe(model)
      return "s"
    },
    session: () => ({
      attached: true,
      turnEndedAt: { receipt: 1 },
      configOptions: [
        { configId: "model", type: "select", currentValue: model },
        { configId: "mode", type: "select", currentValue: "read-only" },
      ],
      items: [
        { kind: "user", id: "receipt" },
        { kind: "assistant", content: [{ type: "text", text: "ok" }] },
      ],
    }),
    prompt: async (_: string, blocks: unknown[]) => {
      calls.push(blocks)
      return "receipt"
    },
    store: { subscribe: () => () => {} },
  }
  const image = { type: "image" as const, mimeType: "image/png", data: "test" }
  const say = speaker(mock as unknown as Parameters<typeof speaker>[0], new AbortController().signal, [
    { name: "m.txt", size: 4, text: "body" },
    { name: "a.png", size: 4, image },
  ])
  await say("a", model, "opening", "topic")
  await say("a", model, "review", "review")
  await say("chair", model, "final", "final")
  for (const i of [0, 2]) {
    expect(JSON.stringify(calls[i][0])).toContain("body")
    expect(calls[i][1]).toEqual(image)
  }
  expect(calls[1]).toEqual([{ type: "text", text: "review" }])
})
