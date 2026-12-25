import { expect, test } from "bun:test"
import { NATIVE_MODEL_GROUP } from "@alwith/module-chat/client"
import { gatewayModelId, type ProviderSnapshot } from "@alwith/module-chat/settings"
import { configuredModels, sessionCatalog, unavailableModel } from "../src/model-catalog"
import { discussionModels } from "../src/discussion/models"

const id = gatewayModelId("deepseek", "deepseek-flash")
const restored = { api_id: id, label: id }
const native = { api_id: "gpt-example", label: "Example" }
const group = { ...NATIVE_MODEL_GROUP, models: [restored, native] }
const snapshot: ProviderSnapshot = {
  providers: { deepseek: { configured: true, region: null, base_url: null, modelIds: ["deepseek-flash"] } },
  customProviders: [],
  status: "applied",
  revision: 1,
  appliedRevision: 1,
  error: null,
}

test("stale gateway selections stay out of both pickers without mutating the restored session", () => {
  const states: (ProviderSnapshot | null)[] = [
    null,
    { ...snapshot, providers: {} },
    { ...snapshot, providers: { deepseek: { ...snapshot.providers.deepseek, modelIds: [] } } },
  ]
  for (const state of states) {
    const catalog = configuredModels(state)
    expect(unavailableModel(id, catalog)).toBe(true)
    expect(unavailableModel(native.api_id, catalog)).toBe(false)
    expect(sessionCatalog([group], catalog)).toEqual([{ ...group, models: [native] }])
    expect(discussionModels([{ id, name: id }], state)).toEqual([])
    expect(group.models[0]).toBe(restored)
  }
})
test("restored DeepSeek Flash uses the configured provider icon group and readable label exactly once", () => {
  const catalog = configuredModels(snapshot)
  expect(unavailableModel(id, catalog)).toBe(false)
  const groups = sessionCatalog([group, { id: "deepseek", name: "DeepSeek", models: [restored] }], catalog)
  expect(groups.find((g) => g.id === "deepseek")?.models).toEqual([{ api_id: id, label: "Flash" }])
  expect(groups.find((g) => g.id === NATIVE_MODEL_GROUP.id)?.models).toEqual([native])
  expect(sessionCatalog([{ ...group, models: [native] }], catalog)).toEqual([{ ...group, models: [native] }])
})
