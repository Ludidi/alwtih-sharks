import { useState, useEffect, useRef } from "react"
import { commands, type DailyTokenUsage } from "@alwith/module-chat/commands"
import { RefreshCw } from "lucide-react"
import {
  heatmapStart,
  heatmapData,
  countedDays,
  dayCount,
  shiftDate,
  usageSummary,
  type Period,
} from "./token-data"

// Coalesce simultaneous reads. Keep summaries in memory only, never store session files.
function cachedQuery<T>(read: (key: string) => Promise<T>, ttl: number) {
  const cache = new Map<string, { value: Promise<T>; until: number }>()
  return (key: string, force = false) => {
    const hit = cache.get(key)
    if (hit && (hit.until === Infinity || (!force && hit.until > Date.now()))) return hit.value
    for (const [id, entry] of cache) if (entry.until <= Date.now()) cache.delete(id)
    const value = read(key)
    const entry = { value, until: Infinity }
    cache.set(key, entry)
    void value.then(
      () => {
        entry.until = Date.now() + ttl
      },
      () => cache.delete(key),
    )
    return value
  }
}
const daily = cachedQuery(async (key) => {
  const [start, end] = key.split("/")
  const days = await commands.dailyTokenUsage(start, end)
  return days.slice().sort((a, b) => a.date.localeCompare(b.date))
}, 60000)
// The native daily usage API accepts at most 31 inclusive days per call.
async function history(today: string, force: boolean) {
  const start = heatmapStart(today)
  const result: DailyTokenUsage[] = []
  for (let end = today; end >= start;) {
    const from = shiftDate(end, -29)
    result.push(...(await daily((from < start ? start : from) + "/" + end, force)))
    end = shiftDate(from, -1)
  }
  return result
}

function useQuery<T>(key: string | null, query: (id: string, force: boolean) => Promise<T>) {
  const [state, set] = useState<{ key: string; value?: T; error?: boolean }>()
  const [revision, request] = useState(0)
  const forceKey = useRef<string | null>(null)
  useEffect(() => {
    if (!key) return
    let live = true
    const timer = setTimeout(
      () => {
        set({ key })
        const force = forceKey.current === key
        forceKey.current = null
        query(key, force).then(
          (value) => {
            if (live) set({ key, value })
          },
          () => {
            if (live) set({ key, error: true })
          },
        )
      },
      forceKey.current === key ? 0 : 360,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [key, query, revision])
  return {
    value: state?.key === key ? state?.value : undefined,
    error: state?.key === key && state?.error,
    refresh: () => {
      if (key) {
        set({ key })
        forceKey.current = key
        request((n) => n + 1)
      }
    },
  }
}

const small = "text-xs text-muted-foreground"
const control =
  "inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-foreground aria-pressed:bg-muted aria-pressed:text-foreground"
const fmt = (n: number) => n.toLocaleString("en-US")
const pct = (n: number) => Number((n * 100).toFixed(1)) + "%"

function Summary({
  days,
  previous,
  zh,
  count,
}: {
  days: DailyTokenUsage[]
  previous: number
  zh: boolean
  count: number
}) {
  const [selected, pick] = useState<string>()
  const trend = countedDays(days)
  const all = usageSummary(trend)
  const day = days.find((d) => d.date === selected)
  const stats = usageSummary(day ? [day] : days)
  const diff = previous ? (all.total - previous) / previous : null
  const maximum = all.peak?.totalTokens ?? 1
  const short = new Intl.NumberFormat(zh ? "zh-CN" : "en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  })
  const metrics = [
    [zh ? "用量合计（不含缓存）" : "Total (excl. cache)", stats.input + stats.output, ""],
    [zh ? "输入" : "Input", stats.input, "bg-blue-500"],
    [zh ? "输出" : "Output", stats.output, "bg-teal-500"],
  ] as const
  return (
    <>
      <div className="grid grid-cols-3 gap-3 border-y py-4">
        {metrics.map(([name, , color]) => (
          <div key={name} className="min-w-0">
            <div className={small + " flex items-center gap-1.5"}>
              {color && <span className={"size-2 shrink-0 rounded-sm " + color} />}
              {name}
            </div>
          </div>
        ))}
        {metrics.map(([name, n]) => (
          <strong
            key={name + "-value"}
            className="self-baseline text-[clamp(16px,3.4cqi,30px)] font-semibold tracking-tight tabular-nums"
            title={fmt(n)}
          >
            {short.format(n)}
          </strong>
        ))}
      </div>
      <div className="my-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        {day ? (
          <button className="cursor-pointer text-blue-500" onClick={() => pick(undefined)}>
            {day.date} · {zh ? "返回汇总" : "Show totals"} ×
          </button>
        ) : (
          <span>
            {zh ? "每日用量" : "Daily usage"}
            {diff !== null && (
              <span className="ms-3 text-muted-foreground">
                {zh ? "较上期 " : "vs prior "}
                {diff > 0 ? "+" : ""}
                {pct(diff)}
              </span>
            )}
          </span>
        )}
        <span className={small}>
          {zh ? "日均 " : "Avg "}
          {short.format(all.total / count)}
          {all.peak &&
            " · " + (zh ? "峰值 " : "Peak ") + all.peak.date.slice(5) + " · " + short.format(maximum)}
        </span>
      </div>
      <div className="relative flex min-h-36 flex-1 gap-1">
        <div className="pointer-events-none absolute inset-x-0 top-6 bottom-6 grid grid-rows-4 border-b">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="border-t border-border/50" />
          ))}
        </div>
        {trend.map((d, i) => {
          const text =
            d.date +
            " · " +
            (zh ? "输入 " : "Input ") +
            fmt(d.inputTokens) +
            " · " +
            (zh ? "输出 " : "Output ") +
            fmt(d.outputTokens)
          return (
            <button
              key={d.date}
              title={text}
              aria-label={text}
              aria-pressed={day?.date === d.date}
              className="relative flex min-w-0 flex-1 cursor-pointer flex-col items-center rounded-md hover:bg-blue-500/5 aria-pressed:bg-blue-500/10"
              onClick={() => pick(day?.date === d.date ? undefined : d.date)}
            >
              <span className="h-6 text-xs tabular-nums">{count <= 7 && short.format(d.totalTokens)}</span>
              <div className="flex w-2/3 max-w-12 flex-1 flex-col-reverse overflow-hidden">
                <div className="bg-blue-500" style={{ height: (100 * d.inputTokens) / maximum + "%" }} />
                <div
                  className="rounded-t-sm bg-teal-500"
                  style={{ height: (100 * d.outputTokens) / maximum + "%" }}
                />
              </div>
              <span className="h-6 whitespace-nowrap pt-2 text-[11px] tabular-nums text-muted-foreground">
                {i % Math.ceil(count / 7) === 0 ? d.date.slice(5).replace("-", "/") : ""}
              </span>
            </button>
          )
        })}
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3 border-t pt-3">
        {[
          [zh ? "缓存读取" : "Cache read", stats.read],
          [zh ? "缓存写入" : "Cache write", stats.write],
          [zh ? "含缓存总量" : "Total incl. cache", stats.total],
        ].map(([label, n]) => (
          <div key={label} className="flex flex-col gap-1">
            <span className={small}>{label}</span>
            <span className="text-sm font-medium tabular-nums" title={fmt(Number(n))}>
              {short.format(Number(n))}
            </span>
          </div>
        ))}
      </div>
    </>
  )
}

export function TokenUsage({ today, zh }: { today: string; zh: boolean }) {
  const [period, choose] = useState<Period>("days7")
  const [from, setFrom] = useState(() => shiftDate(today, -6))
  const [to, setTo] = useState(today)
  const start =
    period === "custom" ? from : shiftDate(today, period === "today" ? 0 : period === "days7" ? -6 : -29)
  const end = period === "custom" ? to : today
  const count = dayCount(start, end)
  const valid = count > 0 && count <= 31 && end <= today
  const key = valid ? start + "/" + end : null
  const recentKey = shiftDate(today, -29) + "/" + today
  const { value: records, error, refresh } = useQuery(period === "custom" ? key : recentKey, daily)
  const value = records?.filter((d) => d.date >= start && d.date <= end)
  const prior = useQuery(
    period === "days30" ? shiftDate(start, -count) + "/" + shiftDate(start, -1) : null,
    daily,
  )
  const previous =
    period === "days30"
      ? prior.value
      : period === "custom"
        ? []
        : records?.filter((d) => d.date < start && d.date >= shiftDate(start, -count))
  const titles = zh
    ? { today: "今天", days7: "近 7 天", days30: "近 30 天", custom: "自定义" }
    : { today: "Today", days7: "7 days", days30: "30 days", custom: "Custom" }
  const refreshLabel = zh ? "刷新每日用量" : "Refresh daily usage"
  return (
    <div data-token-usage="" className="flex min-h-full flex-col [container-type:inline-size]">
      <div className="mb-3 flex flex-wrap items-center gap-1">
        {(Object.keys(titles) as Period[]).map((p) => (
          <button className={control} key={p} aria-pressed={period === p} onClick={() => choose(p)}>
            {titles[p]}
          </button>
        ))}
        {period === "custom" && (
          <div className="flex items-center gap-1 text-xs">
            <input
              className="rounded-md border px-1 py-1"
              type="date"
              aria-label={zh ? "开始日期" : "Start date"}
              value={from}
              max={today}
              onChange={(e) => setFrom(e.target.value)}
            />
            –
            <input
              className="rounded-md border px-1 py-1"
              type="date"
              aria-label={zh ? "结束日期" : "End date"}
              value={to}
              min={from}
              max={today}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
        )}
        <span className={small + " ms-auto"}>{zh ? "本机全部记录" : "Local history"}</span>
        <button
          title={refreshLabel}
          aria-label={refreshLabel}
          className={control}
          disabled={!key || (!error && !value)}
          onClick={refresh}
        >
          <RefreshCw size={14} className={valid && !error && !value ? "animate-spin" : ""} />
        </button>
      </div>
      {value ? (
        <Summary
          key={key}
          days={value}
          count={count}
          previous={usageSummary(countedDays(previous ?? [])).total}
          zh={zh}
        />
      ) : (
        <p className={small + " py-8 text-center"}>
          {!valid
            ? zh
              ? "请选择不超过 31 天的有效日期范围"
              : "Choose up to 31 days"
            : error
              ? zh
                ? "读取失败，请点击刷新"
                : "Could not load usage. Click refresh."
              : zh
                ? "正在读取本机用量…"
                : "Loading local usage…"}
        </p>
      )}
    </div>
  )
}

const shades = [
  "bg-muted",
  "bg-blue-200 dark:bg-blue-950",
  "bg-blue-300 dark:bg-blue-800",
  "bg-blue-500",
  "bg-blue-700 dark:bg-blue-300",
]

export function ActivityHeatmap({ zh, today }: { zh: boolean; today: string }) {
  const { value, error, refresh } = useQuery(today, history)
  const [hover, focus] = useState<string>()
  if (!value)
    return (
      <div className={small + " my-auto text-center"}>
        {error ? (
          <button className={control} onClick={refresh}>
            {zh ? "读取失败，点击刷新" : "Failed to load. Refresh"}
          </button>
        ) : zh ? (
          "正在读取活跃记录…"
        ) : (
          "Loading activity…"
        )}
      </div>
    )
  const { cells, active } = heatmapData(value, today)
  const current = cells.find((c) => c.date === hover)
  const description = zh ? "不含缓存的 Token 用量" : "Tokens excluding cache"
  const label = (date: string, n: number) => date + " · " + fmt(n) + " tokens"
  return (
    <div className="flex flex-1 flex-col justify-center gap-2 text-xs" data-heatmap="">
      <div className="flex items-center justify-between">
        <span>{zh ? "近 13 周活跃 " + active + " 天" : active + " active days in 13 weeks"}</span>
        <div className="flex items-center gap-1 text-muted-foreground" title={description}>
          {zh ? "少" : "Low"}
          {shades.map((c) => (
            <span key={c} className={"size-2.5 rounded-[2px] " + c} />
          ))}
          {zh ? "多" : "High"}
        </div>
      </div>
      <div className="flex gap-2">
        <div className="grid grid-rows-7 gap-[3px] text-[10px] leading-none text-muted-foreground">
          {(zh ? ["一", "", "三", "", "五", "", "日"] : ["M", "", "W", "", "F", "", "S"]).map((w, i) => (
            <span key={i} className="self-center">
              {w}
            </span>
          ))}
        </div>
        <div
          className="grid min-w-0 flex-1 grid-flow-col grid-cols-[repeat(13,minmax(0,1fr))] grid-rows-7 gap-[3px]"
          onMouseLeave={() => focus(undefined)}
          role="img"
          aria-label={description}
        >
          {cells.map(({ date, tokens, level }) => (
            <span
              key={date}
              className={
                "h-[clamp(13px,2cqh,19px)] rounded-[3px] " +
                (tokens === null ? "invisible" : shades[level] + " hover:ring-1 hover:ring-foreground/50")
              }
              onMouseEnter={() => focus(date)}
              title={tokens === null ? undefined : label(date, tokens)}
            />
          ))}
        </div>
      </div>
      <div className={small}>
        {current?.tokens != null ? label(current.date, current.tokens) : description}
      </div>
    </div>
  )
}
