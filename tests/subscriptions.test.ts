import { expect, test } from "bun:test"
import { filterImageSnapshot, parseCatalog, splitSnapshot } from "../src/subscriptions/catalog"

const model = { id: "gpt-example", name: "GPT example", version: "1" }

test("separates Doubao plans and filters unrelated hosted models", () => {
  const models = { seed: { id: "doubao-seed", name: "Seed" }, other: { id: "glm-other", name: "GLM" } }
  const lists = parseCatalog(JSON.stringify({ volcengine: { models }, "volcengine-coding-plan": { models } }))
  expect(lists.doubao.map((m) => m.id)).toEqual(["doubao-seed"])
  expect(lists["doubao-coding"].length).toBe(1)
})

test("keeps cached lists but drops legacy unread items when splitting subscriptions", () => {
  const old = {
    lists: { news: [model], openai: [model], "local:openai": [model] },
    failed: ["OpenAI News", "Models.dev"],
    checked: 123,
    unread: ["news", "openai"].map((group) => ({ group, item: model, kind: "added" })),
  }
  const news = splitSnapshot(old, "news")
  const models = splitSnapshot(old, "models")
  expect(Object.keys(news.lists)).toEqual(["news"])
  expect(Object.keys(models.lists)).toEqual(["openai", "local:openai"])
  expect(news).not.toHaveProperty("unread")
  expect(models).not.toHaveProperty("unread")
  expect(news.failed).toEqual(["OpenAI News"])
  expect(models.failed).toEqual(["Models.dev"])
})

test("image subscriptions include only Seedream and MiniMax image output", () => {
  const image = { id: "MiniMax-H3-Image", name: "Image", modalities: { output: ["image"] } }
  const vision = { id: "MiniMax-chat", name: "Vision", modalities: { input: ["image"], output: ["text"] } }
  const raw = JSON.stringify({
    minimax: { models: { image, vision } },
    openai: { models: { other: { ...image, id: "gpt-image-test" } } },
    vercel: { models: {
      seed: { ...image, id: "bytedance/seedream-5" },
      duplicate: { ...image, id: "minimax/MiniMax-H3-Image" },
    } },
  })
  expect(parseCatalog(raw).minimax.map(m => m.id)).toEqual(["MiniMax-chat"])
  const images = parseCatalog(raw, "images")
  expect(Object.keys(images)).toEqual(["doubao", "minimax"])
  expect(images.minimax.map(m => m.id)).toEqual(["MiniMax-H3-Image"])
  expect(images.doubao[0].id).toBe("seedream-5")
})

test("old image subscriptions retain supported caches without alerts", () => {
  const groups = ["openai", "local:openai", "google", "doubao", "local:minimax"]
  const legacy = {
    lists: Object.fromEntries(groups.map(group => [group, [model]])),
    unread: groups.map(group => ({ group, item: model, kind: "added" })),
    checked: 123, failed: [],
  }
  const saved = filterImageSnapshot(legacy)
  expect(Object.keys(saved.lists)).toEqual(["doubao", "local:minimax"])
  expect(saved).not.toHaveProperty("unread")
})
