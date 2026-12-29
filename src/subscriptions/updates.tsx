import { mergeModelLists, providerLists, providerUrl, changedCapabilities } from "./provider-diff"
import { readReleases, mergeHistory, latestStableCli } from "./releases"
import { IMAGE_MODELS } from "@alwith/module-chat/image"
import { missingModels, readOfficial, officialSources } from "./official-models"
import { PROVIDERS } from "@alwith/module-chat/settings"
import { invoke } from "@tauri-apps/api/core"
import { RefreshCw } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import {
  catalogUrl,
  imageGroups,
  filterImageSnapshot,
  newsUrl,
  parseCatalog,
  splitSnapshot,
  type Channel,
  type Snapshot,
  type Lists,
} from "./catalog"
import { aiFeeds, readAiNews } from "./ai-news"
import { parseFeed, webUrl } from "./sources"

const chatGroups = [{ id: "openai", name: "OpenAI / GPT" }, ...PROVIDERS]
function localImages() {
  const lists: Lists = {}
  for (const m of IMAGE_MODELS) {
    const source = imageGroups.find((group) => group.provider === m.provider)
    if (!source) continue
    const group = "local:" + source.id
    const entries = (lists[group] ??= [])
    entries.push({ id: m.id, name: m.label, version: JSON.stringify([m.label, m.sizes, m.maxReferences]) })
  }
  return lists
}

// Both model tabs check the same catalog on startup.
let pendingCatalog: Promise<string> | undefined
function readCatalog() {
  return (pendingCatalog ??= invoke<string>("read_feed", { url: catalogUrl }).finally(() => {
    pendingCatalog = undefined
  }))
}

const interval = 6 * 60 * 60 * 1000
const empty: Snapshot = { lists: {}, checked: 0, failed: [] }

async function check(channel: Channel, previous: Lists) {
  const read = (url: string) => invoke<string>("read_feed", { url })
  const lists: Lists = {}
  const failed: string[] = []
  if (channel === "releases") return readReleases(read, previous)
  if (channel === "ai") return readAiNews(read)
  if (channel === "news") {
    try {
      const articles = parseFeed(await read(newsUrl), newsUrl, /GPT|Codex|OpenAI o[134]/i)
      if (!articles.length) throw Error("No matching news")
      lists.news = articles.map(({ url, title }) => ({ id: url, name: title, version: title, url }))
    } catch {
      failed.push("OpenAI News")
    }
  } else {
    const official = channel === "models" ? readOfficial(read) : null
    const remote =
      channel === "models"
        ? read(providerUrl)
            .then((raw) => providerLists(JSON.parse(raw)))
            .catch(() => {
              failed.push("ALwith")
              return {}
            })
        : {}
    try {
      Object.assign(lists, parseCatalog(await readCatalog(), channel))
      if (!Object.keys(lists).length) throw Error("Empty catalog")
      if (channel === "models") {
        for (const group of chatGroups) if (!lists[group.id]) failed.push(group.name)
      } else {
        for (const group of imageGroups) lists[group.id] ??= []
      }
    } catch {
      failed.push("Models.dev")
    }
    if (official) {
      const vendors = await official
      failed.push(...vendors.failed)
      Object.assign(lists, vendors.lists)
      const current: Lists = await remote
      for (const [key, models] of Object.entries(current)) {
        lists[key] = models
        lists["changed:" + key] = changedCapabilities(previous[key], models)
      }
    } else Object.assign(lists, localImages())
  }
  return { lists, failed }
}

function loadSnapshot(key: string, account: string | undefined, channel: Channel): Snapshot | null {
  const saved = localStorage.getItem(key)
  if (saved !== null) {
    const snapshot: Snapshot | null = JSON.parse(saved)
    return channel === "images" && snapshot ? filterImageSnapshot(snapshot) : snapshot
  }
  if (channel !== "news" && channel !== "models") return null
  const legacy = localStorage.getItem("model-updates.v1." + account)
  return legacy ? splitSnapshot(JSON.parse(legacy), channel) : null
}

export function cachedSubscription(account: string | undefined, channel: Channel) {
  if (!account) return null
  try {
    return loadSnapshot("updates.v2." + channel + "." + account, account, channel)
  } catch {
    return null
  }
}

export const cliReleasesChanged = "didi:cli-releases-changed"

export function cachedCliVersion(account: string | undefined) {
  try {
    const snapshot = loadSnapshot("updates.v2.releases." + account, account, "releases")
    return latestStableCli(snapshot?.lists.cli?.map((row) => row.id) ?? [])
  } catch {
    return undefined
  }
}

function useCopy() {
  const { i18n } = useTranslation()
  return (zh: string, en: string) => (i18n.language.startsWith("zh") ? zh : en)
}

export function useUpdates(account: string | undefined, channel: Channel) {
  const key = "updates.v2." + channel + "." + account
  const [snapshot, setSnapshot] = useState<Snapshot | null>(() => {
    try {
      return loadSnapshot(key, account, channel)
    } catch {
      return null
    }
  })
  const [busy, setBusy] = useState(false)
  const [request, setRequest] = useState(0)
  const [error, setError] = useState(false)
  const enabled = !!snapshot
  function save(value: Snapshot | null, silent = false) {
    try {
      localStorage.setItem(key, JSON.stringify(value))
      setError(false)
      setSnapshot(value)
      if (channel === "releases" && value) window.dispatchEvent(new Event(cliReleasesChanged))
      return true
    } catch {
      if (silent) console.warn("Could not cache subscription updates", channel)
      else setError(true)
      return false
    }
  }
  useEffect(() => {
    if (!account || !enabled) return
    let active = true
    let running = false
    async function refresh() {
      if (running) return
      running = true
      setBusy(true)
      try {
        const previous = loadSnapshot(key, account, channel)?.lists ?? {}
        const { lists, failed } = await check(channel, previous)
        if (!active) return
        const checked = Date.now()
        save(
          {
            lists:
              channel === "releases"
                ? mergeHistory(previous, lists)
                : channel === "models"
                  ? mergeModelLists(previous, lists, failed)
                  : { ...previous, ...lists },
            failed,
            checked,
          },
          true,
        )
      } catch {
        if (active) console.warn("Subscription check failed", channel)
      } finally {
        running = false
        if (active) setBusy(false)
      }
    }
    const start = window.setTimeout(refresh, 0)
    const timer = window.setInterval(refresh, interval)
    return () => {
      active = false
      clearTimeout(start)
      clearInterval(timer)
    }
  }, [key, enabled, request])
  return {
    channel,
    snapshot,
    busy,
    error,
    refresh: () => setRequest((n) => n + 1),
    toggle: () => save(snapshot ? null : empty),
  }
}

export type Updates = ReturnType<typeof useUpdates>

export function ModelSubscriptions({
  chat,
  images,
  visit,
}: {
  chat: Updates
  images: Updates
  visit: (url: string) => void
}) {
  const l = useCopy()
  const [image, setImage] = useState(false)
  return (
    <>
      <div className="mt-4 flex gap-1">
        {[chat, images].map((u, i) => {
          const active = image === (i === 1)
          return (
            <Button
              key={u.channel}
              aria-pressed={active}
              variant={active ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setImage(i === 1)}
            >
              {i === 1 ? l("图片模型", "Image models") : l("会话模型", "Chat models")}
            </Button>
          )
        })}
      </div>
      <UpdatePanel key={image ? "images" : "models"} updates={image ? images : chat} visit={visit} />
    </>
  )
}

function DiffBadge({ status }: { status: "NEW" | "UPDATE" }) {
  const l = useCopy()
  const fresh = status === "NEW"
  return (
    <span
      title={
        fresh
          ? l("厂商官方列出，ALwith 远程清单未收录", "Listed by provider, absent from ALwith")
          : l("ALwith 远程参数较上次检查有变化", "ALwith capabilities changed since last check")
      }
      className={`absolute -top-2 -right-1 rounded-full px-1.5 py-0.5 font-sans text-[9px] leading-none font-bold tracking-wide text-white dark:text-slate-950 ${fresh ? "bg-emerald-700 dark:bg-emerald-300" : "bg-blue-600 dark:bg-blue-300"}`}
    >
      {status}
    </span>
  )
}

export function UpdatePanel({
  updates,
  visit,
  children,
}: {
  children?: React.ReactNode
  updates: Updates
  visit: (url: string) => void
}) {
  const l = useCopy()
  const { snapshot: s, busy, error, refresh, toggle } = updates
  const releases = updates.channel === "releases"
  const ai = updates.channel === "ai"
  const images = updates.channel === "images"
  const groups = images ? imageGroups : chatGroups
  const news = updates.channel === "news"
  const [selected, select] = useState<string>(news ? "news" : groups[0].id)
  const chat = updates.channel === "models"
  const compare = (id: string) => {
    const key = "alwith:" + id
    const source = "official:" + id
    const remote = chat && !s?.failed.includes("ALwith") ? s?.lists[key] : undefined
    const official = chat && !s?.failed.includes(source) ? s?.lists[source] : undefined
    return {
      added: missingModels(official, remote),
      updated: new Set(remote ? s?.lists["changed:" + key]?.map((m) => m.id) : []),
      remote,
      official,
    }
  }
  const { added, updated, remote, official } = compare(selected)
  const listed = images ? s?.lists["local:" + selected] : chat ? s?.lists["alwith:" + selected] : undefined
  const external = s?.lists[selected] ?? []
  return (
    <div className="my-5 border-y py-4">
      <div className="flex items-center gap-2">
        <h2 className="font-semibold">
          {releases
            ? l("GitHub 版本记录", "GitHub releases")
            : ai
              ? l("AI 资讯", "AI news")
              : news
                ? l("OpenAI 官方资讯", "OpenAI News")
                : images
                  ? l("图片模型目录", "Image model catalog")
                  : l("会话模型目录", "Chat model catalog")}
        </h2>
        <div className="ms-auto flex gap-1">
          {s && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={refresh}>
              <RefreshCw className={busy ? "animate-spin" : ""} />
              {busy ? l("检查中", "Checking") : l("检查更新", "Check now")}
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={busy} onClick={toggle}>
            {s ? l("取消订阅", "Unsubscribe") : l("订阅", "Subscribe")}
          </Button>
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {releases
          ? l(
              "每 6 小时检查 GitHub 稳定版和预发布版。点击 AI 分析会在新对话中发送所选版本的公开说明。",
              "Checks GitHub stable and preview releases every 6 hours. AI analysis sends selected public notes in a new chat.",
            )
          : ai
            ? l(
                "每 6 小时检查 AI 行业动态、研究和开源项目。中文综合媒体按标题筛选。",
                "Checks AI industry, research and open source news every 6 hours. Chinese technology feeds are filtered by headline.",
              )
            : news
              ? l(
                  "应用运行期间每 6 小时检查 GPT、ChatGPT 和 Codex 资讯。",
                  "Checks GPT, ChatGPT and Codex news every 6 hours while running.",
                )
              : l(
                  images
                    ? "应用运行期间每 6 小时检查图片生成与编辑模型。仅支持图片输入的模型不计入。"
                    : "每 6 小时对比厂商官方文档与 ALwith 远程清单。NEW 表示官方列出但 ALwith 未收录，UPDATE 表示 ALwith 参数有变化。",
                  images
                    ? "Checks image generation and editing models every 6 hours while running."
                    : "Checks provider docs against the ALwith catalog every 6 hours. NEW means absent from ALwith. UPDATE means changed ALwith capabilities.",
                )}{" "}
        {s?.checked ? l("上次检查 ", "Last checked ") + new Date(s.checked).toLocaleString() : ""}
      </p>
      {error && (
        <p role="alert">
          {l(
            "无法保存订阅设置，请检查本机存储。",
            "Could not save subscription settings. Check local storage.",
          )}
        </p>
      )}
      {s && (
        <>
          {releases ? (
            children
          ) : ai ? (
            <AiArticles lists={s.lists} visit={visit} />
          ) : (
            <>
              {!news && (
                <div className="mt-5 flex flex-wrap gap-x-2 gap-y-3">
                  {groups.map(({ id, name }) => {
                    const diff = compare(id)
                    const Logo = PROVIDERS.find((p) => p.id === id)?.logo
                    return (
                      <Button
                        key={id}
                        className="relative overflow-visible"
                        size="sm"
                        variant={selected === id ? "default" : "outline"}
                        aria-pressed={selected === id}
                        onClick={() => select(id)}
                      >
                        {Logo && <Logo />}
                        {name}
                        {diff.added.length ? (
                          <DiffBadge status="NEW" />
                        ) : diff.updated.size ? (
                          <DiffBadge status="UPDATE" />
                        ) : null}
                      </Button>
                    )
                  })}
                </div>
              )}
              {official && (
                <div className="mt-4">
                  <button
                    className="text-xs text-muted-foreground hover:underline"
                    onClick={() => visit(officialSources[selected])}
                  >
                    {!remote?.length
                      ? l("厂商官方清单 ↗", "Official models ↗")
                      : added.length
                        ? l("官方列出 · ALwith 未收录 ↗", "Official models absent from ALwith ↗")
                        : l("官方清单中的模型均已收录 ↗", "All listed models included ↗")}
                  </button>
                  <div className="mt-3 flex flex-wrap gap-x-2 gap-y-3">
                    {(remote?.length ? added : official).map((m) => (
                      <code
                        key={m.id}
                        title={m.name}
                        className={
                          remote?.length
                            ? "relative rounded-md bg-emerald-500/10 px-2 py-1 text-xs text-emerald-800 ring-1 ring-emerald-500/40 dark:text-emerald-300"
                            : "rounded-md bg-muted px-2 py-1 text-xs"
                        }
                      >
                        {m.id}
                        {!!remote?.length && <DiffBadge status="NEW" />}
                      </code>
                    ))}
                  </div>
                </div>
              )}
              {!!listed?.length && (
                <div className="mt-4">
                  {images ? (
                    <span className="text-xs text-muted-foreground">{l("应用内模型", "In-app models")}</span>
                  ) : (
                    <button
                      className="text-xs text-muted-foreground hover:underline"
                      onClick={() => visit(providerUrl)}
                    >
                      {l("ALwith 远程清单 ↗", "ALwith catalog ↗")}
                    </button>
                  )}
                  <div className="mt-3 flex flex-wrap gap-x-2 gap-y-3">
                    {listed.map((m) => (
                      <code
                        key={m.id}
                        title={m.id}
                        className={`relative rounded-md px-2 py-1 text-xs ${updated.has(m.id) ? "bg-blue-500/10 text-blue-800 ring-1 ring-blue-500/35 dark:text-blue-300" : "bg-muted"}`}
                      >
                        {images ? m.name : m.id}
                        {updated.has(m.id) && <DiffBadge status="UPDATE" />}
                      </code>
                    ))}
                  </div>
                </div>
              )}
              <div className="mt-3 flex justify-between text-xs text-muted-foreground">
                <button
                  className="hover:underline"
                  onClick={() =>
                    visit(selected === "news" ? "https://openai.com/news/" : "https://models.dev/")
                  }
                >
                  {selected === "news"
                    ? "OpenAI News ↗"
                    : l("Models.dev 目录 · 不代表已接入 ↗", "Models.dev directory · availability varies ↗")}
                </button>
                {selected !== "news" && <span>{l("目录更新日期", "Catalog update")}</span>}
              </div>
              <div className={news ? "mt-1 max-h-64 overflow-y-auto" : "mt-1"}>
                {images && !external.length && !busy && (
                  <p className="py-3 text-muted-foreground">
                    {l("目录中暂无该厂商的图片模型记录。", "No image models listed for this provider.")}
                  </p>
                )}
                {external.map((m) =>
                  m.url ? (
                    <button
                      className="block w-full truncate py-1 text-start hover:underline"
                      key={m.id}
                      onClick={() => {
                        if (webUrl(m.url!)) visit(m.url!)
                      }}
                    >
                      {m.name}
                    </button>
                  ) : (
                    <div key={m.id} className="flex items-center justify-between gap-3 border-b py-1.5">
                      <span className="truncate" title={m.id}>
                        {m.name}{" "}
                        {m.id !== m.name && <span className="text-xs text-muted-foreground">{m.id}</span>}
                      </span>
                      <span className="ms-auto shrink-0 text-xs tabular-nums text-muted-foreground">
                        {m.date}
                      </span>
                    </div>
                  ),
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}

function AiArticles({ lists, visit }: { lists: Lists; visit: (url: string) => void }) {
  const l = useCopy()
  const [source, setSource] = useState("")
  const articles = aiFeeds
    .filter((feed) => !source || source === feed.id)
    .flatMap((feed) => (lists[feed.id] ?? []).map((item) => ({ ...item, source: feed.name })))
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
  return (
    <>
      <div className="mt-4 flex flex-wrap gap-1">
        {[{ id: "", name: l("全部", "All") }, ...aiFeeds].map((feed) => (
          <Button
            key={feed.id}
            size="sm"
            variant={source === feed.id ? "secondary" : "ghost"}
            aria-pressed={source === feed.id}
            onClick={() => setSource(feed.id)}
          >
            {feed.name}
          </Button>
        ))}
      </div>
      <div key={source} className="mt-2 max-h-80 overflow-y-auto">
        {!articles.length && (
          <p className="py-3 text-muted-foreground">{l("暂无匹配的资讯", "No matching news")}</p>
        )}
        {articles.map((item) => (
          <button
            key={item.source + item.id}
            className="block w-full border-b py-2 text-start hover:bg-muted/50"
            onClick={() => {
              if (item.url && webUrl(item.url)) visit(item.url)
            }}
          >
            <span className="block text-xs text-muted-foreground">
              {item.source} · {item.date ? new Date(item.date).toLocaleDateString() : ""}
            </span>
            <span className="line-clamp-2">{item.name}</span>
          </button>
        ))}
      </div>
    </>
  )
}
