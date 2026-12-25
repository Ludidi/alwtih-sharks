import { invoke } from "@tauri-apps/api/core"
import { openUrl } from "@tauri-apps/plugin-opener"
import { Globe, Pencil, Pin, PinOff, Plus, RefreshCw, Rss, Search, Trash2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { aiFeeds } from "./ai-news"
import { UpdatePanel, type Updates } from "./updates"
import { parseFeed, readSources, webUrl, type Article, type Source } from "./sources"

const blank: Source = { name: "", url: "", group: "", pinned: false, feed: true }

function useCopy() {
  const { i18n } = useTranslation()
  return (zh: string, en: string) => (i18n.language.startsWith("zh") ? zh : en)
}

function Feed({ url, visit }: { url: string; visit: (url: string) => void }) {
  const l = useCopy()
  const [items, setItems] = useState<Article[]>()
  const [busy, setBusy] = useState(false)
  async function refresh() {
    setBusy(true)
    try {
      setItems(parseFeed(await invoke<string>("read_feed", { url }), url))
    } catch {
      console.warn("Feed refresh failed")
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="ms-12 pb-3">
      <Button variant="outline" size="sm" disabled={busy} onClick={refresh}>
        <RefreshCw className={busy ? "animate-spin" : ""} />
        {busy ? l("读取中…", "Loading…") : l("刷新文章", "Refresh articles")}
      </Button>
      {items?.length === 0 && (
        <p className="mt-2 text-muted-foreground">{l("暂无可打开的文章", "No linked articles")}</p>
      )}
      {items?.map((item) => (
        <button
          key={item.url}
          className="block w-full truncate py-1.5 text-start hover:underline"
          title={item.title}
          onClick={() => visit(item.url)}
        >
          {item.title}
        </button>
      ))}
    </div>
  )
}

export function Subscriptions({
  account,
  updates,
  ai,
}: {
  account: string
  updates: Updates
  ai: Updates
}) {
  const l = useCopy()
  const [tab, setTab] = useState("ai")
  const key = "subscriptions.v1." + account
  const [sources, setSources] = useState(() => {
    try {
      return readSources(key)
    } catch {
      return null
    }
  })
  const [query, setQuery] = useState("")
  const [group, setGroup] = useState("")
  const [dialog, setDialog] = useState<"add" | "edit" | "remove" | null>(null)
  const [original, setOriginal] = useState("")
  const [draft, setDraft] = useState(blank)
  const [error, setError] = useState("")
  const [expanded, setExpanded] = useState("")
  if (!sources)
    return (
      <p role="alert" className="p-8">
        {l("无法读取本机订阅，已保留原数据。", "Unable to read subscriptions. Local data was preserved.")}
      </p>
    )
  const groups = [...new Set(sources.map((s) => s.group).filter(Boolean))].sort()
  const visible = sources
    .filter(
      (s) =>
        (!group || s.group === group) &&
        [s.name, s.url, s.group].some((v) => v.toLowerCase().includes(query.trim().toLowerCase())),
    )
    .sort((a, b) => Number(b.pinned) - Number(a.pinned))
  function save(next: Source[]) {
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      setError(l("本机保存失败，请检查存储空间。", "Could not save. Check local storage."))
      return
    }
    setSources(next)
    setError("")
    if (dialog === "add" || dialog === "edit") {
      setQuery("")
      setGroup("")
    } else if (!next.some((s) => s.group === group)) setGroup("")
    setDialog(null)
  }
  function show(mode: "add" | "edit" | "remove", source = blank) {
    setError("")
    setOriginal(source.url)
    setDraft(source)
    setDialog(mode)
  }
  function visit(url: string) {
    setError("")
    void openUrl(url).catch(() => setError(l("无法打开链接。", "Could not open link.")))
  }
  const add = l("添加订阅", "Add subscription")
  const remove = l("取消订阅", "Unsubscribe")
  const edit = l("编辑订阅", "Edit subscription")
  const alert = error && (
    <p className="text-destructive" role="alert">
      {error}
    </p>
  )
  return (
    <section className="min-h-0 flex-1 overflow-y-auto text-sm">
      <div className="mx-auto max-w-4xl px-6 py-8">
        <header className="flex items-center gap-3">
          <h1 className="text-xl font-semibold">{l("资讯订阅", "News subscriptions")}</h1>
          <span className="text-muted-foreground">
            {sources.length +
              (updates.snapshot ? 1 : 0) +
              (ai.snapshot ? aiFeeds.length : 0)}
          </span>
          <Button size="sm" className="ms-auto" onClick={() => show("add")}>
            <Plus />
            {add}
          </Button>
        </header>
        <div className="mt-4 flex gap-1">
          {(
            [
              [ai, l("AI 资讯", "AI news")],
              [updates, "OpenAI"],
            ] as const
          ).map(([channel, name]) => {
            return (
              <Button
                key={channel.channel}
                size="sm"
                variant={tab === channel.channel ? "secondary" : "ghost"}
                aria-pressed={tab === channel.channel}
                onClick={() => setTab(channel.channel)}
              >
                {String(name)}
              </Button>
            )
          })}
        </div>
        <UpdatePanel key={tab} updates={tab === "ai" ? ai : updates} visit={visit} />
        {!dialog && alert}
        {!sources.length && (updates.snapshot || ai.snapshot) ? null : !sources.length ? (
          <div className="flex flex-col items-center gap-3 py-24 text-center">
            <Rss className="size-12 rounded-xl bg-orange-500/10 p-3 text-orange-500" />
            <h2 className="text-base font-medium">{l("关注你的第一个信息源", "Follow your first source")}</h2>
            <p className="max-w-sm text-muted-foreground">
              {l(
                "添加 RSS 或 Atom 地址，手动刷新查看最新文章。也可以收藏常读的网站。",
                "Add an RSS or Atom feed to check for articles, or save a website you read often.",
              )}
            </p>
            <Button variant="outline" onClick={() => show("add")}>
              {l("添加信息源", "Add source")}
            </Button>
          </div>
        ) : (
          <>
            <div className="my-5 flex items-center gap-2">
              <label className="relative min-w-0 flex-1">
                <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  className="ps-9"
                  placeholder={l("搜索名称、地址或分组", "Search names, URLs or groups")}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <select
                className="h-9 max-w-40 rounded-md border bg-background px-2"
                aria-label={l("筛选分组", "Filter by group")}
                value={group}
                onChange={(e) => setGroup(e.target.value)}
              >
                <option value="">{l("全部分组", "All groups")}</option>
                {groups.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </div>
            {!visible.length && (
              <p className="py-12 text-center text-muted-foreground">
                {l("没有匹配的信息源", "No matching sources")}
              </p>
            )}
            {visible.map((s) => {
              const Icon = s.feed ? Rss : Globe
              const PinIcon = s.pinned ? PinOff : Pin
              const pin = s.pinned ? l("取消置顶", "Unpin") : l("置顶", "Pin")
              return (
                <article className="border-t" key={s.url}>
                  <div className="flex items-center gap-1 py-3">
                    <button
                      className="flex min-w-0 flex-1 items-center gap-3 text-start"
                      title={s.url}
                      onClick={() => visit(s.url)}
                    >
                      <Icon
                        className={
                          s.feed
                            ? "size-9 shrink-0 rounded-lg bg-orange-500/10 p-2 text-orange-500"
                            : "size-9 shrink-0 rounded-lg bg-muted p-2"
                        }
                      />
                      <span className="min-w-0">
                        <span className="block truncate font-medium hover:underline">
                          {s.pinned && <Pin className="me-1 inline size-3" />}
                          {s.name}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {s.group && s.group + " · "}
                          {s.url}
                        </span>
                      </span>
                    </button>
                    {s.feed && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-expanded={expanded === s.url}
                        onClick={() => setExpanded(expanded === s.url ? "" : s.url)}
                      >
                        {expanded === s.url ? l("收起", "Hide") : l("文章", "Articles")}
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      title={pin}
                      aria-label={pin}
                      onClick={() => save(sources.map((v) => (v === s ? { ...v, pinned: !s.pinned } : v)))}
                    >
                      <PinIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      title={edit}
                      aria-label={edit}
                      onClick={() => show("edit", s)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      title={remove}
                      aria-label={remove}
                      onClick={() => show("remove", s)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  {s.feed && (
                    <div hidden={expanded !== s.url}>
                      <Feed url={s.url} visit={visit} />
                    </div>
                  )}
                </article>
              )
            })}
          </>
        )}
        <Dialog
          open={!!dialog}
          onOpenChange={(open) => {
            if (!open) {
              setDialog(null)
              setError("")
            }
          }}
        >
          <DialogContent>
            <form
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault()
                if (dialog === "remove") return save(sources.filter((s) => s.url !== original))
                const parsed = webUrl(draft.url)
                if (!parsed)
                  return setError(l("请输入完整的 HTTP 或 HTTPS 地址。", "Enter a full HTTP or HTTPS URL."))
                if (draft.feed) {
                  if (parsed.protocol !== "https:" || parsed.port || /^[\d.]+$|^\[/.test(parsed.hostname))
                    return setError(
                      l(
                        "订阅源需使用公开的 HTTPS 域名和默认端口。",
                        "Use a public HTTPS domain on its default port.",
                      ),
                    )
                  parsed.hash = ""
                }
                const url = parsed.href
                if (sources.some((s) => s.url === url && s.url !== original))
                  return setError(l("已订阅该地址。", "Already subscribed."))
                const next = {
                  ...draft,
                  url,
                  name: draft.name.trim() || parsed.hostname,
                  group: draft.group.trim(),
                }
                save(original ? sources.map((s) => (s.url === original ? next : s)) : [next, ...sources])
              }}
            >
              <DialogHeader>
                <DialogTitle>{dialog === "remove" ? remove : dialog === "edit" ? edit : add}</DialogTitle>
                <DialogDescription className="break-all">
                  {dialog === "remove"
                    ? l("确定取消订阅「" + draft.name + "」？", "Unsubscribe from " + draft.name + "?")
                    : l("信息源仅保存在当前账号的本机列表中。", "Sources are saved locally for this account.")}
                </DialogDescription>
              </DialogHeader>
              {dialog !== "remove" && (
                <>
                  <div className="flex gap-5">
                    {[true, false].map((feed) => (
                      <label className="flex items-center gap-2" key={String(feed)}>
                        <input
                          type="radio"
                          name="kind"
                          checked={draft.feed === feed}
                          onChange={() => setDraft({ ...draft, feed })}
                        />
                        {feed ? "RSS / Atom" : l("网站", "Website")}
                      </label>
                    ))}
                  </div>
                  <label className="grid gap-2">
                    {draft.feed ? l("订阅地址", "Feed URL") : l("网站地址", "Website URL")}
                    <Input
                      required
                      placeholder={draft.feed ? "https://example.com/feed.xml" : "https://example.com"}
                      value={draft.url}
                      onChange={(e) => setDraft({ ...draft, url: e.target.value })}
                    />
                  </label>
                  <label className="grid gap-2">
                    {l("名称", "Name")}
                    <Input
                      maxLength={100}
                      placeholder={l("默认使用域名", "Defaults to domain")}
                      value={draft.name}
                      onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    />
                  </label>
                  <label className="grid gap-2">
                    {l("分组", "Group")}
                    <Input
                      list="source-groups"
                      maxLength={40}
                      placeholder={l("可选，选择或输入分组", "Optional, choose or create a group")}
                      value={draft.group}
                      onChange={(e) => setDraft({ ...draft, group: e.target.value })}
                    />
                  </label>
                  <datalist id="source-groups">
                    {groups.map((g) => (
                      <option key={g} value={g} />
                    ))}
                  </datalist>
                </>
              )}
              {alert}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setDialog(null)
                    setError("")
                  }}
                >
                  {l("取消", "Cancel")}
                </Button>
                <Button type="submit" variant={dialog === "remove" ? "destructive" : "default"}>
                  {dialog === "remove" ? remove : l("保存", "Save")}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    </section>
  )
}
