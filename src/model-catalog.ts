import { NATIVE_MODEL_GROUP } from "@alwith/module-chat/client"
import type { ModelMenuGroup } from "@alwith/module-chat/conversation"
import { gatewayModelId, providerGroups, type ProviderSnapshot } from "@alwith/module-chat/settings"

export function configuredModels(snapshot: ProviderSnapshot | null) {
  const models = new Map<string, { provider: string; group: string; label: string }>()
  if (!snapshot) return models
  for (const group of providerGroups(snapshot)) {
    const key = snapshot.providers[group.id]
    if (key && !key.configured) continue
    const labels = new Map(group.models.map((m) => [m.id, m.label || m.id]))
    for (const apiId of key?.modelIds ?? labels.keys()) {
      models.set(gatewayModelId(group.id, apiId), {
        provider: group.id,
        group: group.name,
        label: labels.get(apiId) ?? apiId,
      })
    }
  }
  return models
}

export function unavailableModel(id: string, configured: ReturnType<typeof configuredModels>) {
  return id.startsWith("gateway:") && !configured.has(id)
}

// Replayed sessions can put their former gateway ID in the flat native menu.
// Preserve only choices the session offers, using current provider metadata.
export function sessionCatalog(groups: ModelMenuGroup[], configured: ReturnType<typeof configuredModels>) {
  const result = new Map<string, ModelMenuGroup>()
  const seen = new Set<string>()
  for (const group of groups) {
    for (const model of group.models) {
      const id = model.api_id
      if (seen.has(id) || unavailableModel(id, configured)) continue
      seen.add(id)
      const provider = configured.get(id)
      const key = provider?.provider ?? group.id
      const target = result.get(key) ?? { id: key, name: provider?.group ?? group.name, models: [] }
      const label =
        provider && (!model.label || model.label === id || group.id === NATIVE_MODEL_GROUP.id)
          ? provider.label
          : model.label
      target.models.push({ ...model, label })
      result.set(key, target)
    }
  }
  return [...result.values()]
}
