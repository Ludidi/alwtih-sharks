import { useState } from "react"
import { ArrowUpRight, Bell, BellRing, Gift, Radio, RefreshCw } from "lucide-react"
import { openUrl } from "@tauri-apps/plugin-opener"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { report } from "../workspace/shared"
import { postLink, resetSource, type ResetKind } from "../subscriptions/codex-resets"
import { useCodexResets } from "../subscriptions/use-codex-resets"

const colors = { hint: "bg-amber-500", reset: "bg-emerald-500", banked: "bg-violet-500" }
const action =
  "grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-40"
const date = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Shanghai",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
})
function stamp(at: number) {
  const parts = Object.fromEntries(date.formatToParts(at).map((p) => [p.type, p.value]))
  return parts.month + "/" + parts.day + " " + parts.hour + ":" + parts.minute
}
const visit = (url?: string) => void openUrl(postLink(url) ?? resetSource).catch(report)

export function CodexResets({ zh, refreshQuota }: { zh: boolean; refreshQuota: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [showPosts, setShowPosts] = useState(false)
  const { snapshot, forecast, posts, busy, cooldown, unavailable, refresh, notify, toggleNotify } =
    useCodexResets(open, refreshQuota, zh)
  const title = zh ? "Codex 额度重置" : "Codex resets"
  const labels = zh
    ? { hint: "重置预告", reset: "重置公告", banked: "赠送重置" }
    : { hint: "Preview", reset: "Announcement", banked: "Banked reset" }
  const badge = snapshot?.badge
  const tooltip = badge ? title + " · " + labels[badge] : title
  const alert = notify
    ? zh
      ? "关闭系统通知"
      : "Disable notifications"
    : zh
      ? "开启系统通知"
      : "Enable notifications"
  const reload = cooldown
    ? zh
      ? "已检查，稍后可再次刷新"
      : "Checked recently. Try again later."
    : zh
      ? "刷新重置动态"
      : "Refresh resets"
  const rows:
    | {
        at: number
        url?: string
        text: string
        kind?: ResetKind
        zh?: string
        resetAt?: number
      }[]
    | undefined = showPosts ? posts : snapshot?.items
  return (
    <Popover
      open={open}
      onOpenChange={(value) => {
        setOpen(value)
        if (value) setShowPosts(false)
      }}
    >
      <PopoverTrigger
        data-reset-trigger=""
        aria-label={tooltip}
        title={tooltip}
        className={action + " relative -ms-1 aria-expanded:bg-muted"}
      >
        {badge === "banked" ? <Gift size={15} className="text-violet-500" /> : <Radio size={16} />}
        {badge && badge !== "banked" && (
          <span aria-hidden className={"absolute end-0.5 top-0.5 size-1.5 rounded-full " + colors[badge]} />
        )}
      </PopoverTrigger>
      <PopoverContent
        data-overlay=""
        data-reset-popup=""
        aria-label={title}
        side="top"
        align="start"
        sideOffset={8}
        className="flex w-[360px] max-w-[calc(100vw-24px)] max-h-[min(480px,calc(100vh-64px))] flex-col gap-0 overflow-hidden rounded-xl p-0 text-xs shadow-lg"
      >
        <div className="flex items-center gap-1 px-3.5 pt-3 pb-2">
          <h3 className="me-auto text-sm font-semibold">{title}</h3>
          <button
            className={action}
            title={alert}
            aria-label={alert}
            aria-pressed={notify}
            onClick={toggleNotify}
          >
            {notify ? <BellRing size={15} className="text-blue-500" /> : <Bell size={15} />}
          </button>
          <button
            className={action}
            title={reload}
            aria-label={reload}
            disabled={busy || cooldown}
            onClick={refresh}
          >
            <RefreshCw size={14} className={busy ? "animate-spin" : ""} />
          </button>
        </div>
        <div className="flex items-center gap-1 px-3 pb-2">
          {[zh ? "重置动态" : "Updates", zh ? "Tibo 推文" : "Tibo posts"].map((name, i) => (
            <button
              key={name}
              onClick={() => setShowPosts(i === 1)}
              aria-pressed={showPosts === (i === 1)}
              className="cursor-pointer rounded-md px-2 py-1 font-medium text-muted-foreground hover:text-foreground aria-pressed:bg-muted aria-pressed:text-foreground"
            >
              {name}
            </button>
          ))}
          <span className="ms-auto text-[11px] text-muted-foreground">{zh ? "北京时间" : "UTC+8"}</span>
        </div>
        {!showPosts && forecast && (
          <div className="mx-3 mb-1 flex items-center justify-between rounded-lg bg-muted/60 px-2.5 py-2 text-muted-foreground">
            <span>{zh ? "重置概率 · 第三方预测" : "Reset odds · Estimate"}</span>
            {forecast.map((v, i) => (
              <span key={i} className="tabular-nums">
                {i ? 48 : 24}h <b className="font-medium text-foreground">{v}%</b>
              </span>
            ))}
          </div>
        )}
        <div key={String(showPosts)} className="min-h-0 overflow-y-auto overscroll-contain px-3">
          {rows?.length ? (
            rows.map((row) => (
              <button
                key={(row.kind ?? "post") + row.at + (row.url ?? "")}
                disabled={!row.url}
                onClick={() => visit(row.url)}
                className="group block w-full rounded-lg px-1.5 py-2.5 text-start enabled:cursor-pointer enabled:hover:bg-muted/60"
              >
                <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  {row.kind ? (
                    <>
                      <span className={"size-1.5 rounded-full " + colors[row.kind]} />
                      <span className="font-medium text-foreground">{labels[row.kind]}</span>
                    </>
                  ) : (
                    <span>@thsottiaux</span>
                  )}
                  <span className="ms-auto tabular-nums">{stamp(row.at)}</span>
                  {row.url && <ArrowUpRight size={12} />}
                </span>
                <span className="mt-1 line-clamp-3 text-[13px] leading-5 wrap-anywhere" title={row.text}>
                  {(zh && row.zh) || row.text}
                </span>
                {row.kind === "hint" && (
                  <span className="mt-1 block text-[11px] tabular-nums text-muted-foreground">
                    {zh ? "预计重置时间 " : "Estimated reset time "}
                    {row.resetAt !== undefined ? stamp(row.resetAt) : zh ? "具体时间待定" : "To be confirmed"}
                  </span>
                )}
              </button>
            ))
          ) : (
            <p className="py-8 text-center text-muted-foreground">
              {!rows && (showPosts || busy)
                ? zh
                  ? "正在读取…"
                  : "Loading…"
                : zh
                  ? "暂无可用消息"
                  : "No updates available"}
            </p>
          )}
        </div>
        <div className="flex items-center justify-between border-t px-3.5 py-2.5 text-[11px] text-muted-foreground">
          <button onClick={() => visit()} className="cursor-pointer hover:underline">
            Data: codex-reset.com
          </button>
          {snapshot && (
            <span>
              {unavailable ? (zh ? "缓存" : "Cached") : snapshot.backup ? "Atom" : zh ? "更新于" : "Updated"}{" "}
              {stamp(snapshot.checked)}
            </span>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
