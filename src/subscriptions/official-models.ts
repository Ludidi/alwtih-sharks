import type { Entry, Lists } from "./catalog"

// Public provider documentation. Only parse model IDs, never render fetched markup.
export const officialSources: Record<string, string> = {
  anthropic: "https://platform.claude.com/docs/en/models/overview.md",
  deepseek: "https://api-docs.deepseek.com/quick_start/pricing/",
  qwen: "https://help.aliyun.com/zh/model-studio/models",
  xai: "https://docs.grok.com/developers/models.md",
  zhipu: "https://docs.bigmodel.cn/cn/guide/start/model-overview.md",
  minimax: "https://platform.minimax.io/docs/guides/models-intro.md",
  kimi: "https://platform.kimi.com/docs/pricing/chat.md",
  doubao: "https://docs.volcengine.com/docs/ark/model-list?lang=zh",
  openai: "https://developers.openai.com/api/docs/models",
  "doubao-coding": "https://docs.volcengine.com/docs/ark/coding-plan-personal-ai-codex?lang=zh",
}

const patterns: Record<string, RegExp> = {
  anthropic: /`(claude-(?:opus|sonnet|haiku|fable)-[\w.-]+)`/gi,
  deepseek: /<td[^>]*>\s*(deepseek-[\w.-]+)\s*</gi,
  qwen: /\/detail\/(qwen[\d.]+-(?:max|plus|flash|turbo|coder)(?:-[\w.-]+)?)\b/gi,
  xai: /^\|\s*(grok-\d[\w.-]*)\s/gim,
  zhipu: /^\|\s*\[(glm-\d[\w.-]*)\]/gim,
  minimax: /^\|\s*\[(minimax-m\d[\w.-]*)\]/gim,
  kimi: /`(kimi-k\d[\w.-]*)`/gi,
  doubao: />(doubao-seed-\d+-\d+-[a-z]+-\d{6})</gi,
  "doubao-coding": /\b(doubao-seed-\d+\.\d+-[a-z]+)\b/gi,
  openai: /href="\/api\/docs\/models\/(gpt-\d[\w.-]*|o\d[\w.-]*|codex-[\w.-]+)"/gi,
}

export function parseOfficial(id: string, raw: string): Entry[] {
  if (id === "deepseek") raw = raw.match(/<tr[^>]*>\s*<td[^>]*>MODEL<\/td>.*?<\/tr>/is)?.[0] ?? ""
  if (id === "anthropic")
    raw = raw
      .split("\n")
      .filter((line) => /^\|\s*Claude API ID\s*\|/i.test(line))
      .join("\n")
  const entries = new Map<string, Entry>()
  for (const [, model] of raw.matchAll(patterns[id])) {
    entries.set(model.toLowerCase(), { id: model, name: model, version: "" })
  }
  if (!entries.size) throw new Error("No official model IDs for " + id)
  return [...entries.values()]
}

export async function readOfficial(read: (url: string) => Promise<string>) {
  const lists: Lists = {}
  const failed: string[] = []
  await Promise.all(
    Object.entries(officialSources).map(async ([id, url]) => {
      const key = "official:" + id
      try {
        lists[key] = parseOfficial(id, await read(url))
      } catch {
        failed.push(key)
      }
    }),
  )
  return { lists, failed }
}

export function missingModels(official?: Entry[], alwith?: Entry[]) {
  if (!official || !alwith?.length) return []
  const supported = new Set(alwith.map((m) => m.id.toLowerCase()))
  return official.filter((m) => !supported.has(m.id.toLowerCase()))
}
