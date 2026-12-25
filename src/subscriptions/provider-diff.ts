import type { Entry, Lists } from "./catalog"

export const providerUrl = "https://static.alwith.ai/chat/provider-models.v1.json"

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

function normalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.every((v) => typeof v === "string") ? [...new Set(value)].sort() : value.map(normalize)
  }
  if (!record(value)) return value
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, normalize(value[key])]),
  )
}

export function providerLists(data: unknown): Lists {
  if (!record(data) || data.version !== 1 || !record(data.providers)) throw Error("Invalid ALwith catalog")
  const lists: Lists = {}
  for (const [provider, group] of Object.entries(data.providers)) {
    if (!record(group) || !Array.isArray(group.models)) throw Error("Invalid provider")
    const ids = new Set<string>()
    lists["alwith:" + provider] = group.models.map((model) => {
      if (
        !record(model) ||
        typeof model.id !== "string" ||
        !model.id.trim() ||
        ids.has(model.id) ||
        (model.context_length !== undefined && !Number.isSafeInteger(model.context_length)) ||
        !Array.isArray(model.input_modalities) ||
        !model.input_modalities.every((v) => typeof v === "string") ||
        !record(model.reasoning) ||
        !Array.isArray(model.reasoning.supported_efforts) ||
        !model.reasoning.supported_efforts.every((v) => typeof v === "string") ||
        typeof model.reasoning.default_effort !== "string"
      )
        throw Error("Invalid provider model")
      ids.add(model.id)
      // Presentation copy is not a capability change.
      const { id, name, label, description, ...capabilities } = model
      return {
        id,
        name: typeof name === "string" ? name : id,
        version: JSON.stringify(normalize(capabilities)),
      }
    })
  }
  return lists
}

export function changedCapabilities(previous: Entry[] = [], current: Entry[]) {
  const prior = new Map(previous.map((m) => [m.id, m.version]))
  return current.filter((m) => prior.has(m.id) && prior.get(m.id) !== m.version)
}

// A successful ALwith response replaces the whole catalog, including removed providers.
export function mergeModelLists(previous: Lists, current: Lists, failed: string[]) {
  const lists = { ...current }
  for (const [key, entries] of Object.entries(previous)) {
    if (key.startsWith("local:") || key.startsWith("changed:")) continue
    if (key.startsWith("alwith:") && !failed.includes("ALwith")) continue
    lists[key] ??= entries
  }
  return lists
}
