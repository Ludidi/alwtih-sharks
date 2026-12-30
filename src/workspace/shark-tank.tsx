import { LetterCard } from "./letter-card"
import { PomodoroCard } from "./pomodoro-card"
import "./shark-tank.css"
import { useTankDrag } from "./tank-drag"
import { useMemo, useState, useEffect, type ReactNode } from "react"
import {
  Activity,
  ChartColumn,
  CalendarDays,
  Timer,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleCheck,
  Folder,
  GitBranch,
  GripVertical,
  LayoutGrid,
  Mail,
  ListChecks,
  MessageSquare,
  Plus,
  RefreshCw,
  Rss,
  Trash2,
  Cpu,
  Gauge,
  ArrowRight,
} from "lucide-react"
import { sessionGroup } from "@alwith/module-chat/client"
import { type SessionSummary, useSessionNavigationState } from "@alwith/module-chat/session-list"
import { openUrl } from "@tauri-apps/plugin-opener"
import { usePlatformAuth } from "../auth/store"
import { useClient } from "../client"
import { useQuota } from "../layout/quota-state"
import { cachedResets } from "../subscriptions/use-codex-resets"
import { resetSource } from "../subscriptions/codex-resets"
import { cachedSubscription } from "../subscriptions/updates"
import { missingModels } from "../subscriptions/official-models"
import { latestStableCli, projects } from "../subscriptions/releases"
import { TokenUsage, ActivityHeatmap } from "./token-usage"
import { localDate } from "./token-data"
import { useSharkShape } from "./defaults"
import { report } from "./shared"
import { SharkPixels } from "./swipe-shark"
import {
  moveWidget,
  readTank,
  summarizeSessions,
  widgets,
  type Widget,
  type TankPreferences,
} from "./tank-data"

type Page = "subscriptions" | "modelSubscriptions" | "releases"
export type TankActions = {
  select: (row: SessionSummary) => Promise<void>
  openPage: (page: Page) => void
}
type Props = { zh: boolean; actions: TankActions; leave: (action: () => void) => void }
const iconButton =
  "inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-25"
const line =
  "flex min-h-9 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left text-[13px] hover:bg-muted"
const quiet = "text-xs text-muted-foreground"
const icons = {
  letter2026: Mail,
  pomodoro: Timer,
  heatmap: CalendarDays,
  tokens: ChartColumn,
  quota: Gauge,
  activity: Activity,
  todos: ListChecks,
  recent: MessageSquare,
  projects: Folder,
  updates: Rss,
}

function QuotaCard() {
  const { windows, refresh, loading, failed, ready, zh } = useQuota()
  const latest = cachedResets()?.items[0]
  const label = zh ? "刷新额度" : "Refresh quota"
  return (
    <>
      <div className="flex items-center gap-2">
        <span className={quiet}>Codex</span>
        <button
          className={iconButton + " ms-auto"}
          title={label}
          aria-label={label}
          disabled={loading || !ready}
          onClick={() => void refresh()}
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
        </button>
      </div>
      {windows.length ? (
        windows.map(({ name, remaining, reset }) => (
          <div key={name} className="mb-2.5">
            <div className="mb-1 flex items-baseline gap-2">
              <span className="text-[25px] font-semibold tracking-tight tabular-nums">{remaining}%</span>
              <span className={quiet}>
                {name}
                {zh ? "剩余" : " left"}
              </span>
              {reset && (
                <time
                  className="ms-auto text-[11px] tabular-nums text-muted-foreground"
                  title={zh ? "额度周期结束时间" : "Period ends"}
                >
                  {reset}
                </time>
              )}
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-blue-500" style={{ width: remaining + "%" }} />
            </div>
          </div>
        ))
      ) : (
        <p className={quiet + " py-5"}>
          {loading
            ? "…"
            : failed
              ? zh
                ? "无法读取额度"
                : "Usage unavailable"
              : zh
                ? "暂无额度数据"
                : "No usage data"}
        </p>
      )}
      {latest && (
        <button
          className="mt-auto flex cursor-pointer items-center gap-1 text-start text-xs text-muted-foreground hover:text-foreground"
          title={(zh && latest.zh) || latest.text}
          onClick={() => void openUrl(resetSource).catch(report)}
        >
          <span className="truncate">
            codex-reset.com ·{" "}
            {zh ? { hint: "重置预告", banked: "赠送重置", reset: "重置公告" }[latest.kind] : latest.kind}
          </span>
          <span className="ms-auto">
            {new Date(latest.at).toLocaleDateString(zh ? "zh-CN" : "en-US", {
              month: "numeric",
              day: "numeric",
            })}
          </span>
          <ArrowUpRight size={13} />
        </button>
      )}
    </>
  )
}

function subscriptions(account: string | undefined, zh: boolean) {
  const releases = cachedSubscription(account, "releases")
  const models = cachedSubscription(account, "models")
  const news = cachedSubscription(account, "ai")
  const additions = Object.keys(models?.lists ?? {})
    .filter(
      (k) => k.startsWith("official:") && !models?.failed.includes(k) && !models?.failed.includes("ALwith"),
    )
    .flatMap((k) => missingModels(models?.lists[k], models?.lists[k.replace("official:", "alwith:")]))
  const article = Object.values(news?.lists ?? {})
    .flat()
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))[0]
  return [
    ...projects.map(({ id, name }) => ({
      name,
      icon: GitBranch,
      page: "releases" as const,
      detail: latestStableCli(releases?.lists[id]?.map((r) => r.id) ?? []),
    })),
    {
      name: zh ? "模型订阅" : "Models",
      icon: Cpu,
      page: "modelSubscriptions" as const,
      detail: additions.length
        ? zh
          ? additions.length + " 个待接入"
          : additions.length + " missing"
        : undefined,
    },
    { name: zh ? "AI 资讯" : "AI news", icon: Rss, page: "subscriptions" as const, detail: article?.name },
  ]
}

export function SharkTank(props: Props) {
  const account = usePlatformAuth((s) => s.user?.user_uuid)
  return <Dashboard key={JSON.stringify([account, widgets])} account={account} {...props} />
}

function Dashboard({ zh, actions, leave, account }: Props & { account?: string }) {
  const key = "sharks.tank.v1." + (account ?? "local")
  const [prefs, setPrefs] = useState(() => readTank(localStorage.getItem(key)))
  const [editing, edit] = useState(false)
  const [draft, setDraft] = useState("")
  const [now, setNow] = useState(() => new Date())
  const shape = useSharkShape()
  const locale = zh ? "zh-CN" : "en-US"
  const labels = zh
    ? {
        letter2026: "2026 给自己的一封信",
        pomodoro: "番茄时钟",
        heatmap: "活跃热力图",
        tokens: "Token 用量",
        quota: "GPT 额度",
        activity: "近七天活动",
        todos: "我的待办",
        recent: "最近会话",
        projects: "最近项目",
        updates: "订阅动态",
      }
    : {
        letter2026: "2026 · A letter to myself",
        pomodoro: "Pomodoro",
        heatmap: "Activity heatmap",
        tokens: "Token usage",
        quota: "GPT usage",
        activity: "Last 7 days",
        todos: "My tasks",
        recent: "Recent chats",
        projects: "Recent projects",
        updates: "Subscriptions",
      }
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15000)
    return () => clearInterval(id)
  }, [])
  const rows = useClient((s) => s.sessionList)
  const drafts = useClient((s) => s.drafts)
  const context = useClient((s) => s.projectContext)
  const runs = useClient((s) => s.runStates)
  const activity = useSessionNavigationState((s) => s.activityOrder)
  const { days, sessions } = useMemo(
    () =>
      summarizeSessions(
        rows.filter((r) => !drafts[r.sessionId]),
        now,
      ),
    [rows, drafts, now],
  )
  const grouped = new Map<string, { name: string; row: SessionSummary }>()
  if (context)
    for (const { row } of sessions) {
      const group = sessionGroup(context, row)
      if (group.cwd && !grouped.has(group.id)) grouped.set(group.id, { name: group.name, row })
      if (grouped.size >= 5) break
    }
  const updates = useMemo(() => subscriptions(account, zh), [account, zh])
  const save = (patch: Partial<TankPreferences>) => {
    const next = { ...prefs, ...patch }
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setPrefs(next)
      return true
    } catch (e) {
      report(e)
      return false
    }
  }
  const startDrag = useTankDrag(editing, (from, to) => save({ order: moveWidget(prefs.order, from, to) }))
  const visible = prefs.order.filter((id) => !prefs.hidden.includes(id))
  const active = activity.filter((id) => runs[id]?.state === "running").length
  const pending = activity.filter((id) => runs[id]?.state === "requires_action").length
  const max = Math.max(1, ...days.map((d) => d.count))
  const select = (row: SessionSummary) => leave(() => void actions.select(row))
  const empty = (text: string) => <p className={quiet + " my-auto text-center"}>{text}</p>
  const contents: Record<Widget, ReactNode> = {
    letter2026: <LetterCard zh={zh} />,
    pomodoro: <PomodoroCard zh={zh} />,
    heatmap: <ActivityHeatmap zh={zh} today={localDate(now)} />,
    tokens: <TokenUsage zh={zh} today={localDate(now)} />,
    quota: <QuotaCard />,
    activity: (
      <>
        <div className="flex items-baseline gap-2">
          <strong className="text-3xl font-semibold tabular-nums">
            {days.reduce((n, d) => n + d.count, 0)}
          </strong>
          <span className={quiet}>{zh ? "个会话有更新" : "chats updated"}</span>
        </div>
        <div
          className="mt-3 flex flex-1 items-end gap-1"
          title={zh ? "按已加载会话的最后更新时间统计" : "Based on each loaded chat’s last update"}
        >
          {days.map(({ date, count }, i) => (
            <div
              key={date.getTime()}
              className="flex flex-1 flex-col items-center gap-1 text-[11px] tabular-nums text-muted-foreground"
            >
              <span>{count}</span>
              <div
                className={
                  "w-4 rounded-t-sm " + (count ? (i === 6 ? "bg-blue-500" : "bg-blue-400/50") : "bg-muted")
                }
                style={{ height: Math.max(3, (54 * count) / max) }}
              />
              <span>
                {i === 6 ? (zh ? "今天" : "Today") : date.toLocaleDateString(locale, { weekday: "narrow" })}
              </span>
            </div>
          ))}
        </div>
      </>
    ),
    todos: (
      <>
        <form
          className="mb-2 flex items-center gap-1 border-b pb-1"
          onSubmit={(e) => {
            e.preventDefault()
            const text = draft.trim()
            if (text && save({ todos: [{ id: crypto.randomUUID(), text, done: false }, ...prefs.todos] }))
              setDraft("")
          }}
        >
          <input
            className="min-w-0 flex-1 bg-transparent px-1 text-[13px] outline-none"
            maxLength={240}
            placeholder={zh ? "添加待办…" : "Add a task…"}
            aria-label={zh ? "待办内容" : "Task"}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            className={iconButton}
            aria-label={zh ? "添加待办" : "Add task"}
          >
            <Plus size={16} />
          </button>
        </form>
        <div className="max-h-36 overflow-y-auto">
          {prefs.todos.map((task) => (
            <div key={task.id} className="group flex items-center gap-1">
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 p-1 text-[13px]">
                <input
                  type="checkbox"
                  className="accent-blue-500"
                  checked={task.done}
                  onChange={() =>
                    save({ todos: prefs.todos.map((t) => (t === task ? { ...t, done: !t.done } : t)) })
                  }
                />
                <span className={"wrap-anywhere " + (task.done ? "text-muted-foreground line-through" : "")}>
                  {task.text}
                </span>
              </label>
              <button
                className={iconButton + " opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}
                aria-label={zh ? "删除待办" : "Delete task"}
                onClick={() => save({ todos: prefs.todos.filter((t) => t !== task) })}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
        {!prefs.todos.length && (
          <div className={quiet + " my-auto flex flex-col items-center gap-2"}>
            <CircleCheck size={22} />
            {zh ? "暂无待办" : "Nothing pending"}
          </div>
        )}
      </>
    ),
    recent: sessions.length
      ? sessions.slice(0, 5).map(({ row, at }) => (
          <button className={line} key={row.sessionId} title={row.title ?? ""} onClick={() => select(row)}>
            <span className="truncate">{row.title || (zh ? "未命名会话" : "Untitled")}</span>
            <time className={quiet + " ms-auto shrink-0 tabular-nums"}>
              {at
                ? new Date(at).toLocaleString(
                    locale,
                    new Date(at).toDateString() === now.toDateString()
                      ? { hour: "2-digit", minute: "2-digit", hour12: false }
                      : { month: "short", day: "numeric" },
                  )
                : "—"}
            </time>
          </button>
        ))
      : empty(zh ? "暂无会话" : "No recent chats"),
    projects: grouped.size
      ? [...grouped].map(([id, { name, row }]) => (
          <button
            className={line}
            key={id}
            title={row.cwd + " · " + (zh ? "打开最近会话" : "Open latest chat")}
            onClick={() => select(row)}
          >
            <Folder size={16} className="shrink-0 text-blue-500" />
            <span className="truncate">{name}</span>
            <ChevronRight size={14} className="ms-auto shrink-0 text-muted-foreground" />
          </button>
        ))
      : empty(zh ? "暂无项目" : "No recent projects"),
    updates: updates.map(({ name, detail, page, icon: Icon }) => (
      <button className={line} key={name} title={detail} onClick={() => leave(() => actions.openPage(page))}>
        <Icon size={15} className="shrink-0 text-muted-foreground" />
        <span className="shrink-0">{name}</span>
        <span className={quiet + " ms-auto truncate"}>{detail}</span>
        <ArrowUpRight size={14} className="shrink-0 text-muted-foreground" />
      </button>
    )),
  }
  return (
    <main data-shark-tank="" className="mb-12 min-h-0 flex-1 overflow-hidden">
      <div className="flex h-full flex-col pt-5">
        <header className="mb-5 flex shrink-0 flex-wrap items-center gap-4 px-6 sm:px-10">
          <div className="flex items-center gap-3">
            <SharkPixels shape={shape} preview />
            <div>
              <h1 className="text-[28px] font-semibold tracking-tight leading-9">Shark Tank</h1>
              <p className={quiet + " tabular-nums"}>
                {now.toLocaleString(locale, {
                  month: "long",
                  day: "numeric",
                  weekday: "long",
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: false,
                })}
              </p>
            </div>
          </div>
          <div className="ms-auto flex flex-wrap items-center gap-2">
            <span className={quiet + " me-2"}>
              {zh
                ? active + " 运行中 · " + pending + " 待处理"
                : active + " running · " + pending + " pending"}
            </span>
            <button
              type="button"
              className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border bg-background/80 px-3 text-xs hover:bg-muted"
              aria-pressed={editing}
              onClick={() => edit(!editing)}
            >
              {editing ? <Check size={14} /> : <LayoutGrid size={14} />}
              {editing ? (zh ? "完成" : "Done") : zh ? "自定义" : "Customize"}
            </button>
          </div>
        </header>
        {editing && (
          <div className="mb-4 flex shrink-0 flex-wrap items-center gap-2 px-6 sm:px-10">
            {widgets.map((id) => (
              <button
                key={id}
                aria-pressed={visible.includes(id)}
                className="flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs aria-pressed:border-blue-500/35 aria-pressed:bg-blue-500/10 aria-pressed:text-blue-500"
                onClick={() =>
                  save({
                    hidden: visible.includes(id)
                      ? [...prefs.hidden, id]
                      : prefs.hidden.filter((x) => x !== id),
                  })
                }
              >
                {visible.includes(id) ? <Check size={13} /> : <Plus size={13} />}
                {labels[id]}
              </button>
            ))}
            <button
              className="ms-auto cursor-pointer text-xs text-muted-foreground hover:text-foreground"
              onClick={() => save({ order: [...widgets], hidden: [] })}
            >
              {zh ? "恢复默认布局" : "Reset layout"}
            </button>
          </div>
        )}
        {visible.length > 0 && (
          <div className="tank-viewport">
            <div
              className="tank-track gap-4 px-6 sm:px-10"
              onPointerDown={startDrag}
              tabIndex={0}
              role="region"
              aria-label={zh ? "仪表盘组件" : "Dashboard widgets"}
            >
              {visible.map((id, index) => {
                const Icon = icons[id]
                return (
                  <section
                    key={id}
                    data-widget={id}
                    className={
                      "flex min-h-0 min-w-0 flex-col rounded-2xl border border-border/70 bg-background/95 px-5 py-4 shadow-xs transition-colors " +
                      (editing ? "cursor-grab touch-none select-none hover:border-blue-500/50" : "")
                    }
                  >
                    <header className="mb-3 flex h-7 shrink-0 items-center gap-2">
                      {editing ? (
                        <GripVertical size={16} className="text-muted-foreground" />
                      ) : (
                        <Icon size={16} className="text-blue-500" />
                      )}
                      <h2 className="text-sm font-semibold">{labels[id]}</h2>
                      {editing && (
                        <div className="ms-auto flex">
                          {([-1, 1] as const).map((step) => {
                            const target = visible[index + step]
                            const Move = step === 1 ? ArrowDown : ArrowUp
                            return (
                              <button
                                className={iconButton}
                                key={step}
                                disabled={!target}
                                aria-label={
                                  (step === 1
                                    ? zh
                                      ? "后移"
                                      : "Move later "
                                    : zh
                                      ? "前移"
                                      : "Move earlier ") + labels[id]
                                }
                                onClick={() => save({ order: moveWidget(prefs.order, id, target) })}
                              >
                                <Move size={14} />
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </header>
                    <div
                      inert={editing}
                      className="flex min-h-0 flex-1 flex-col overflow-y-auto [&>*]:shrink-0"
                    >
                      {contents[id]}
                    </div>
                  </section>
                )
              })}
            </div>
          </div>
        )}
        {!visible.length && (
          <button
            className="mx-6 flex cursor-pointer items-center gap-2 text-sm text-blue-500 sm:mx-10"
            onClick={() => edit(true)}
          >
            {zh ? "添加组件" : "Add widgets"}
            <ArrowRight size={15} />
          </button>
        )}
      </div>
    </main>
  )
}
