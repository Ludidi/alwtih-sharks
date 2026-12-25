export const catalogUrl = "https://models.dev/api.json"
export const newsUrl = "https://openai.com/news/rss.xml"

const families: Record<string, [string[], RegExp]> = {
  openai: [["openai"], /^(gpt|chatgpt|codex|o[134])/i],
  anthropic: [["anthropic"], /^claude/i],
  deepseek: [["deepseek"], /^deepseek/i],
  qwen: [["alibaba-cn", "alibaba"], /^qw(en|q)/i],
  xai: [["xai"], /^grok/i],
  zhipu: [["zhipuai", "zai"], /^glm/i],
  minimax: [["minimax-cn", "minimax"], /^minimax/i],
  kimi: [["moonshotai-cn", "moonshotai"], /^(kimi|moonshot)/i],
  doubao: [["volcengine"], /^doubao/i],
  "doubao-coding": [["volcengine-coding-plan"], /^doubao/i],
}

export const imageGroups = [
  { id: "doubao", name: "Seedream", provider: "seedream" },
  { id: "minimax", name: "MiniMax", provider: "minimax" },
] as const

const imageFamilies: Record<(typeof imageGroups)[number]["id"], [string[], RegExp]> = {
  doubao: [["volcengine", "vercel", "byteplus"], /^(doubao-)?seedream/i],
  minimax: [["minimax", "minimax-cn", "vercel"], /^minimax/i],
}

export function filterImageSnapshot(snapshot: Snapshot): Snapshot {
  const supported = (group: string) => imageGroups.some(({ id }) => group === id || group === "local:" + id)
  return {
    checked: snapshot.checked,
    failed: snapshot.failed,
    lists: Object.fromEntries(Object.entries(snapshot.lists).filter(([group]) => supported(group))),
  }
}

export type Entry = { notes?: string; id: string; name: string; version: string; date?: string; url?: string }
export type Lists = Record<string, Entry[]>
type Model = {
  id: string
  name: string
  last_updated?: string
  release_date?: string
  status?: string
  modalities?: { output?: string[] }
}

export function parseCatalog(raw: string, channel: "models" | "images" = "models") {
  const data: Record<string, { models: Record<string, Model> }> = JSON.parse(raw)
  const lists: Lists = {}
  for (const [id, [providers, pattern]] of Object.entries(channel === "images" ? imageFamilies : families)) {
    const models = new Map<string, Entry>()
    for (const provider of providers) {
      for (const m of Object.values(data[provider]?.models ?? {})) {
        if (typeof m.id !== "string" || typeof m.name !== "string") continue
        const image = m.modalities?.output?.includes("image") === true
        if (image !== (channel === "images")) continue
        const modelId = image ? m.id.split("/").pop()! : m.id
        if (!pattern.test(modelId)) continue
        const date = m.last_updated || m.release_date || ""
        if ((models.get(modelId)?.date ?? "") > date) continue
        models.set(modelId, { id: modelId, name: m.name, date, version: [date, m.status || "", m.name].join("|") })
      }
    }
    if (models.size)
      lists[id] = Array.from(models.values()).sort((a, b) => (b.date || "").localeCompare(a.date || ""))
  }
  return lists
}

export type Channel = "releases" | "ai" | "news" | "models" | "images"
export type Snapshot = { lists: Lists; checked: number; failed: string[] }

export function splitSnapshot(old: Snapshot, channel: "news" | "models"): Snapshot {
  const news = channel === "news"
  return {
    checked: old.checked,
    lists: Object.fromEntries(Object.entries(old.lists).filter(([id]) => (id === "news") === news)),
    failed: old.failed.filter((source) => (source === "OpenAI News") === news),
  }
}
