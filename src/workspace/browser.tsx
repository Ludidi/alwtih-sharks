import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { useDesktopCanvas } from "@alwith/module-desktop-shell/react"
import { appendComposerDraft } from "@alwith/module-chat/conversation"
import { invoke } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"
import { openUrl } from "@tauri-apps/plugin-opener"
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Globe,
  Lock,
  Info,
  Star,
  MessageSquarePlus,
  RotateCw,
} from "lucide-react"
import { useLockState } from "../layout/lock-state"
import { errorMessage } from "../error-message"
import {
  addBrowserTab,
  blankTab,
  closeTabs,
  reopenTab,
  selectTab,
  readBrowser,
  saveBrowser,
  webAddress,
  validPage,
  type Tab,
} from "./browser-state"
import { BrowserTabs } from "./browser-tabs"
import { keyCommand } from "@alwith/module-browser/core"
import { usePlatformAuth } from "../auth/store"
import { useClient } from "../client"
import type { WorkbenchState } from "./pane"
import { report } from "./shared"

type Status = { url?: string; back: boolean; forward: boolean }
type BrowserEvent = Partial<Tab> & { id: string; open?: string }
const queues = new Map<string, Promise<unknown>>()
// Preserve the order of native show/hide/close across React commits and session switches.
function command(id: string, action: string, data = {}) {
  const send = () => invoke<Status | null>("browser_action", { id, request: { action, ...data } })
  const task = (queues.get(id) ?? Promise.resolve()).then(send, send)
  queues.set(id, task)
  const done = () => {
    if (queues.get(id) === task) queues.delete(id)
  }
  void task.then(done, done)
  return task
}

function Tool({
  label,
  children,
  click,
  disabled,
}: {
  label: string
  children: ReactNode
  click: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className="grid size-7 shrink-0 place-items-center rounded-full hover:bg-foreground/10 disabled:opacity-30 [&_svg]:size-4"
      onClick={click}
      title={label}
      aria-label={label}
      disabled={disabled}
    >
      {children}
    </button>
  )
}

export function BrowserPanel({
  sessionId,
  w,
  main,
  request,
  consumed,
}: {
  sessionId: string
  w: WorkbenchState
  main: boolean
  request: { url: string } | null
  consumed: (value: null) => void
}) {
  const account = usePlatformAuth((s) => s.user?.user_uuid)
  const draft = useClient((s) => !!s.drafts[sessionId])
  const profile = (account ?? "local") + "." + (draft ? "draft" : sessionId)
  const [tabs, setTabs] = useState(() =>
    readBrowser(profile, {
      getItem: (key) =>
        localStorage.getItem(key) ?? sessionStorage.getItem("alwith.browser.tabs.v1." + sessionId),
    }),
  )
  const [search, setSearch] = useState(false)
  const bookmarkKey = "sharks.browser.bookmarks." + account
  const [bookmarks, setBookmarks] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(bookmarkKey) ?? "[]")
      return Array.isArray(saved) ? saved.filter((v) => typeof v === "string" && validPage(v)) : []
    } catch {
      return []
    }
  })
  const tab = tabs.items.find((t) => t.id === tabs.active)!
  const latest = useRef(tabs)
  latest.current = tabs
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [history, setHistory] = useState({ back: false, forward: false })
  const input = useRef<HTMLInputElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const canvas = useDesktopCanvas()
  const locked = useLockState((s) => s.locked)
  const active = main && !locked && !!canvas?.visibleRegions.includes("browser") && !canvas.moving
  const { zh } = w
  const l = (cn: string, en: string) => (zh ? cn : en)
  const placeholder = l("搜索或输入网址", "Search or enter address")
  function patch(id: string, changes: Partial<Tab>) {
    setTabs((prev) => ({ ...prev, items: prev.items.map((t) => (t.id === id ? { ...t, ...changes } : t)) }))
  }
  function add(url = "") {
    const next = blankTab(url)
    setTabs((prev) => addBrowserTab(prev, next))
  }
  const handled = useRef<typeof request>(null)
  useEffect(() => {
    if (!request || handled.current === request) return
    handled.current = request
    const opened = blankTab(request.url)
    setTabs((prev) => {
      const current = prev.items.find((item) => item.id === prev.active)
      if (current && !current.url) {
        return {
          ...prev,
          items: prev.items.map((item) => (item === current ? { ...item, url: request.url } : item)),
        }
      }
      return addBrowserTab(prev, opened)
    })
    setText(null)
    consumed(null)
  }, [request, consumed])
  function close(ids: string[]) {
    setTabs((prev) => closeTabs(prev, ids))
    for (const id of ids) void command(id, "close").catch(report)
  }
  function bookmark() {
    if (!tab.url) return
    const list = bookmarks.includes(tab.url)
      ? bookmarks.filter((url) => url !== tab.url)
      : [...bookmarks, tab.url]
    try {
      localStorage.setItem(bookmarkKey, JSON.stringify(list))
      setBookmarks(list)
    } catch (e) {
      report(e)
    }
  }
  function navigate() {
    const raw = (text ?? tab.url).trim()
    if (!raw) return
    try {
      const url = webAddress(raw, zh)
      setError("")
      setText(null)
      input.current?.blur()
      if (tab.url) void command(tab.id, "navigate", { url }).catch(report)
      patch(tab.id, { url, title: "", loading: true })
    } catch (e) {
      setError(errorMessage(e, zh ? "zh" : "en"))
    }
  }
  useEffect(() => {
    try {
      saveBrowser(profile, tabs, localStorage)
      sessionStorage.removeItem("alwith.browser.tabs.v1." + sessionId)
    } catch (e) {
      report(e)
    }
  }, [profile, tabs])
  useEffect(() => {
    const off = listen<BrowserEvent>("sharks:browser", ({ payload }) => {
      const { id, open, ...changes } = payload
      if (!latest.current.items.some((t) => t.id === id)) return
      if (open) {
        if (latest.current.active === id) add(open)
      } else patch(id, changes)
    })
    return () => {
      void off.then((stop) => stop(), report)
    }
  }, [])
  useLayoutEffect(() => {
    const dispose = () => {
      for (const t of latest.current.items) void command(t.id, "close").catch(report)
    }
    window.addEventListener("pagehide", dispose)
    return () => {
      window.removeEventListener("pagehide", dispose)
      dispose()
    }
  }, [])
  useLayoutEffect(() => {
    setText(null)
    setError("")
    setHistory({ back: false, forward: false })
  }, [tab.id])
  const id = tab.id
  const hasUrl = !!tab.url
  useLayoutEffect(() => {
    const node = host.current
    if (!node || !active || !hasUrl) return
    // Native overlays are outside the DOM. Wait for the panel to finish
    // animating, and hide the child while the overview or a dialog is on top.
    const pane = node.closest(".main-screen-pane-body")
    const observed = new WeakSet<Animation>()
    let previous = ""
    let disposed = false
    function layout() {
      if (disposed || !node) return
      const r = node.getBoundingClientRect()
      const covered = document.querySelector(
        '[data-level-motion],[data-atlas-overview-overlay],[data-browser-popup],dialog[open],[role="dialog"],[role="menu"],[data-drag="divider"]',
      )
      const motion = pane?.getAnimations().find((a) => a.playState === "running")
      if (motion && !observed.has(motion)) {
        observed.add(motion)
        void motion.finished.then(layout, layout)
      }
      const show =
        !motion &&
        !covered &&
        r.width > 1 &&
        r.height > 1 &&
        r.x >= 0 &&
        r.y >= 0 &&
        r.right <= innerWidth + 1 &&
        r.bottom <= innerHeight + 1
      const scale = devicePixelRatio
      const rect = {
        x: Math.round(r.x * scale),
        y: Math.round(r.y * scale),
        width: Math.round(r.width * scale),
        height: Math.round(r.height * scale),
      }
      const key = show ? JSON.stringify(rect) : ""
      if (previous === key) return
      node.dataset.browserVisible = String(show)
      previous = key
      const url = latest.current.items.find((t) => t.id === id)?.url
      void command(id, show ? "present" : "hide", { ...rect, url }).catch((e) => {
        if (!disposed) setError(errorMessage(e, zh ? "zh" : "en"))
      })
    }
    const size = new ResizeObserver(layout)
    size.observe(node)
    const observer = new MutationObserver(layout)
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open", "data-atlas-overview", "data-level-motion"],
    })
    document.addEventListener("visibilitychange", layout)
    window.addEventListener("resize", layout)
    layout()
    const timer = setInterval(() => {
      layout()
      if (!previous || queues.has(id)) return
      void command(id, "status").then((s) => {
        if (disposed || !s) return
        setHistory((old) =>
          old.back === s.back && old.forward === s.forward ? old : { back: s.back, forward: s.forward },
        )
        if (s.url && s.url !== latest.current.items.find((t) => t.id === id)?.url) patch(id, { url: s.url })
      }, report)
    }, 800)
    return () => {
      disposed = true
      clearInterval(timer)
      size.disconnect()
      observer.disconnect()
      document.removeEventListener("visibilitychange", layout)
      window.removeEventListener("resize", layout)
      delete node.dataset.browserVisible
      void command(id, "hide").catch(report)
    }
  }, [active, id, hasUrl, zh])
  return (
    <section
      data-browser-panel=""
      data-active={active}
      onKeyDown={(e) => {
        const action = keyCommand(e.nativeEvent)
        if (!action || search) return
        switch (action) {
          case "focus-address":
            input.current?.select()
            break
          case "new-tab":
            add()
            break
          case "close-tab":
            if (!tab.pinned) close([id])
            break
          case "reopen-tab":
            setTabs((t) => reopenTab(t))
            break
          case "search-tabs":
            setSearch(true)
            break
          case "bookmark":
            bookmark()
            break
          case "reload":
          case "hard-reload":
            void command(id, "reload").catch(report)
            break
          case "back":
          case "forward":
            void command(id, action).catch(report)
            break
          case "previous-tab":
          case "next-tab": {
            const i = tabs.items.indexOf(tab) + (action === "next-tab" ? 1 : -1)
            setTabs((t) => selectTab(t, tabs.items[(i + tabs.items.length) % tabs.items.length].id))
            break
          }
          default:
            return
        }
        e.preventDefault()
        e.stopPropagation()
      }}
      className="flex min-h-0 min-w-0 flex-1 flex-col text-sm"
    >
      <BrowserTabs
        tabs={tabs}
        setTabs={setTabs}
        close={close}
        add={() => add()}
        w={w}
        search={search}
        setSearch={setSearch}
      />
      <form
        className="flex h-11 shrink-0 items-center gap-0.5 border-b bg-background px-2"
        onSubmit={(e) => {
          e.preventDefault()
          navigate()
        }}
      >
        <Tool
          label={l("后退", "Back")}
          disabled={!history.back}
          click={() => void command(id, "back").catch(report)}
        >
          <ArrowLeft />
        </Tool>
        <Tool
          label={l("前进", "Forward")}
          disabled={!history.forward}
          click={() => void command(id, "forward").catch(report)}
        >
          <ArrowRight />
        </Tool>
        <Tool
          label={l("刷新", "Reload")}
          disabled={!hasUrl}
          click={() => void command(id, "reload").catch(report)}
        >
          <RotateCw />
        </Tool>
        <div className="mx-1 flex h-8 min-w-0 flex-1 items-center gap-1 rounded-full bg-muted px-1 transition-colors focus-within:bg-background focus-within:ring-2 focus-within:ring-ring/60">
          {tab.url.startsWith("https://") ? (
            <Lock className="ms-1.5 size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <Info className="ms-1.5 size-3.5 shrink-0 text-muted-foreground" />
          )}
          <input
            ref={input}
            aria-label={placeholder}
            className="h-7 min-w-0 flex-1 bg-transparent px-1 text-xs outline-none"
            placeholder={placeholder}
            value={text ?? tab.url}
            onChange={(e) => setText(e.target.value)}
            onFocus={(e) => e.target.select()}
            spellCheck={false}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setText(null)
                setError("")
                e.currentTarget.blur()
              }
            }}
          />
          <Tool
            disabled={!hasUrl}
            label={
              bookmarks.includes(tab.url) ? l("取消收藏", "Remove bookmark") : l("收藏网页", "Bookmark page")
            }
            click={bookmark}
          >
            <Star className={bookmarks.includes(tab.url) ? "fill-blue-500 text-blue-500" : ""} />
          </Tool>
        </div>
        <Tool
          label={l("将链接添加到聊天", "Add link to chat")}
          disabled={!hasUrl}
          click={() => {
            appendComposerDraft(sessionId, tab.url)
            w.reveal("chat")
          }}
        >
          <MessageSquarePlus />
        </Tool>
        <Tool
          label={l("用系统浏览器打开", "Open externally")}
          disabled={!hasUrl}
          click={() => void openUrl(webAddress(tab.url)).catch(report)}
        >
          <ExternalLink />
        </Tool>
      </form>
      {error && (
        <p role="alert" className="p-2 text-xs text-destructive">
          {error}
        </p>
      )}
      <div
        ref={host}
        data-browser-surface=""
        className="grid min-h-0 flex-1 place-items-center bg-background"
      >
        {!hasUrl && bookmarks.length > 0 && (
          <div className="flex max-h-full w-full flex-wrap gap-2 self-start overflow-auto p-4">
            {bookmarks.map((url) => (
              <button
                type="button"
                key={url}
                className="max-w-full truncate rounded-md bg-muted px-3 py-2 text-xs"
                title={url}
                onClick={() => patch(tab.id, { url, loading: true })}
              >
                {new URL(url).hostname}
              </button>
            ))}
          </div>
        )}
        {!hasUrl && !bookmarks.length && (
          <button
            onClick={() => input.current?.focus()}
            className="flex flex-col items-center gap-3 text-muted-foreground"
          >
            <Globe className="size-10 opacity-50" strokeWidth={1.3} />
            {placeholder}
          </button>
        )}
        {hasUrl && (
          <span className="max-w-full truncate text-xs text-muted-foreground">{tab.title || tab.url}</span>
        )}
      </div>
    </section>
  )
}
