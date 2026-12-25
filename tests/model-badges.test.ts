import { expect, test } from "bun:test"
import { mergeModelLists, changedCapabilities, providerLists } from "../src/subscriptions/provider-diff"
import {
  missingModels,
  parseOfficial,
  readOfficial,
  officialSources,
} from "../src/subscriptions/official-models"
import { menuOrder } from "../src/layout/subscription-pages"

const model = {
  id: "a",
  label: "Example",
  context_length: 32000,
  input_modalities: ["text", "image"],
  reasoning: { supported_efforts: ["medium", "high"], default_effort: "medium" },
}
function models(...rows: unknown[]) {
  return providerLists({ version: 1, providers: { example: { models: rows } } })["alwith:example"]
}

test("NEW uses official IDs minus ALwith remote, independent of local sync", () => {
  const official = parseOfficial(
    "anthropic",
    "| Claude API ID | `claude-opus-5-6` | `claude-sonnet-5-6` |\n| Bedrock | `claude-legacy` |",
  )
  const remote = models({ ...model, id: "CLAUDE-OPUS-5-6" }, { ...model, id: "claude-sonnet-5-6" })
  expect(missingModels(official, remote)).toEqual([])
  expect(missingModels(official, remote.slice(0, 1))).toEqual([official[1]])
  expect(missingModels(official, undefined)).toEqual([])
  expect(missingModels(official, [])).toEqual([])
  expect(missingModels(undefined, remote)).toEqual([])
  expect(changedCapabilities(undefined, remote)).toEqual([])
})

test("only parse model listings and isolate official source failures", async () => {
  const examples: Record<string, string> = {
    anthropic: "| Claude API ID | `claude-opus-5-6` |",
    deepseek: "<tr><td>MODEL</td><td>deepseek-flash<sup>1</sup></td></tr><td>deepseek-legacy</td>",
    qwen: "/detail/qwen4-max /detail/qwen-image-3",
    xai: "| grok-4.7 (< 200k) |\n| grok-4.7 |",
    zhipu: "| [GLM-5.4](doc) |\n> | [GLM-4](doc) |",
    minimax: "| [MiniMax-M4](doc) |",
    kimi: "`kimi-k3.2-flash`",
    doubao: "<span>doubao-seed-2-2-turbo-261215</span>",
    "doubao-coding": "doubao-seed-2.2-turbo",
    openai: 'href="/api/docs/models/gpt-6.3-astra" href="/api/docs/models/gpt-image-2"',
  }
  for (const id in officialSources) expect(parseOfficial(id, examples[id])).toHaveLength(1)
  const result = await readOfficial(async (url) =>
    url === officialSources.kimi ? examples.kimi : "<html>blocked</html>",
  )
  expect(result.lists["official:kimi"][0].id).toBe("kimi-k3.2-flash")
  expect(result.failed).toContain("official:anthropic")
})

test("capability changes yield UPDATE while metadata and order do not", () => {
  const local = models(model)
  for (const change of [
    { context_length: 64000 },
    { input_modalities: ["text"] },
    { reasoning: { ...model.reasoning, default_effort: "high" } },
  ]) {
    expect(changedCapabilities(local, models({ ...model, ...change })).some((m) => m.id === "a")).toBe(true)
  }
  const copy = {
    ...model,
    label: "New label",
    description: "new",
    input_modalities: ["image", "text"],
    reasoning: { default_effort: "medium", supported_efforts: ["high", "medium"] },
  }
  expect(changedCapabilities(local, models(copy)).length).toBe(0)
})

test("bad ALwith responses are rejected", () => {
  expect(() => models(model, model)).toThrow()
  expect(() => models({ id: "a" })).toThrow()
  expect(() => providerLists({ version: 2, providers: {} })).toThrow()
})

test("saved menu order keeps all built-ins exactly once and the first item becomes the default", () => {
  expect(menuOrder(null)).toEqual([
    "releases",
    "subscriptions",
    "modelSubscriptions",
    "discussion",
    "vibemon",
    "plugins",
  ])
  expect(menuOrder(["plugins", "missing", "plugins", "subscriptions"])).toEqual([
    "plugins",
    "subscriptions",
    "releases",
    "modelSubscriptions",
    "discussion",
    "vibemon",
  ])
})

test("keep the remote baseline on errors but drop removed groups, local data and stale UPDATE markers", () => {
  const rows = models(model)
  const previous = { "alwith:a": rows, "local:a": rows, "changed:alwith:a": rows }
  expect(mergeModelLists(previous, {}, ["ALwith"])).toEqual({ "alwith:a": rows })
  expect(mergeModelLists(previous, { "alwith:b": rows }, [])).toEqual({ "alwith:b": rows })
})
