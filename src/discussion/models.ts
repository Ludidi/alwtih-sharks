import { configuredModels } from "../model-catalog"
import type { ProviderSnapshot } from "@alwith/module-chat/settings"
export type ModelChoice = { id: string; name: string; provider?: string }

export function discussionModels(session: ModelChoice[], snapshot: ProviderSnapshot | null): ModelChoice[] {
  const choices = new Map(session.filter((m) => !m.id.startsWith("gateway:")).map((m) => [m.id, m]))
  for (const [id, model] of configuredModels(snapshot)) {
    choices.set(id, { id, name: model.group + " · " + model.label, provider: model.group })
  }
  return [...choices.values()]
}
