export type Source = { url: string; name: string; group: string; pinned: boolean; feed: boolean }
export type Article = { title: string; url: string; date?: string }

export function webUrl(input: string, base?: string) {
  try {
    if (!input.trim()) return null
    const url = new URL(input.trim(), base)
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null
    return url
  } catch {
    return null
  }
}

export function readSources(key: string): Source[] {
  const data: unknown = JSON.parse(localStorage.getItem(key) ?? "[]")
  if (
    !Array.isArray(data) ||
    !data.every(
      (item) =>
        item &&
        typeof item.url === "string" &&
        webUrl(item.url) &&
        typeof item.name === "string" &&
        typeof item.group === "string" &&
        typeof item.feed === "boolean" &&
        typeof item.pinned === "boolean",
    )
  )
    throw Error("Invalid sources")
  return data
}

export function parseFeed(xml: string, base: string, match?: RegExp): Article[] {
  if (/<!DOCTYPE/i.test(xml)) throw "format"
  const doc = new DOMParser().parseFromString(xml, "application/xml")
  const root = doc.documentElement.localName
  if (!["rss", "feed", "RDF"].includes(root) || doc.querySelector("parsererror")) throw "format"
  const result = new Map<string, Article>()
  const items = doc.getElementsByTagNameNS("*", root === "feed" ? "entry" : "item")
  for (const item of items) {
    const children = Array.from(item.children)
    const link = children.find(
      (el) => el.localName === "link" && (!el.hasAttribute("rel") || el.getAttribute("rel") === "alternate"),
    )
    const url = webUrl(link?.getAttribute("href") || link?.textContent || "", base)
    if (!url || result.has(url.href)) continue
    const title = children.find((el) => el.localName === "title")?.textContent?.trim()
    if (match && !match.test(title || "")) continue
    const published = children.find((el) => ["pubDate", "published", "updated", "date"].includes(el.localName))
    const timestamp = Date.parse(published?.textContent ?? "")
    const date = Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined
    result.set(url.href, { title: title || url.href, url: url.href, date })
    if (result.size === 20) break
  }
  return Array.from(result.values())
}
