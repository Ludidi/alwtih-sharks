import { useCallback, useEffect, useRef, useState } from "react"
import { Clock3Icon, RefreshCwIcon, CircleAlertIcon } from "lucide-react"
import { useTranslation } from "react-i18next"
import { listen } from "@tauri-apps/api/event"
import { ModelIcon } from "@alwith/module-chat/desktop"
import { ACCOUNT_CHANGED } from "@alwith/module-chat/settings"
import { client, useClient } from "../client"
import { report } from "../workspace/shared"

type Limits = Awaited<ReturnType<typeof client.readRateLimits>>

export function GptQuota() {
  const ready = useClient((s) => s.connection === "ready")
  const { i18n } = useTranslation()
  const zh = i18n.language.startsWith("zh")
  const [limits, setLimits] = useState<Limits | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const generation = useRef(0)
  const refresh = useCallback(async () => {
    if (!ready) return
    const current = ++generation.current
    setLoading(true)
    try {
      const data = await client.readRateLimitsResponse()
      if (current === generation.current) {
        setLimits(data.rateLimitsByLimitId?.codex ?? data.rateLimits)
        setFailed(false)
      }
    } catch {
      if (current === generation.current) setFailed(true)
    } finally {
      if (current === generation.current) setLoading(false)
    }
  }, [ready])
  useEffect(() => {
    if (!ready) {
      setLimits(null)
      setLoading(false)
      setFailed(false)
      return
    }
    const off = client.onRateLimits((data) => {
      if (data.limitId && data.limitId !== "codex") return
      setLimits(data)
      setFailed(false)
    })
    const changed = listen(ACCOUNT_CHANGED, () => {
      setLimits(null)
      void refresh()
    })
    void refresh()
    return () => {
      generation.current++
      off()
      void changed.then((stop) => stop(), report)
    }
  }, [ready, refresh])
  const windows = [limits?.primary, limits?.secondary].flatMap((w, index) => {
    if (!w || !Number.isFinite(w.usedPercent)) return []
    const mins = w.windowDurationMins
    const name =
      mins === 10080
        ? zh
          ? "本周"
          : "Weekly"
        : mins && mins % 60 === 0
          ? mins + "h"
          : mins
            ? mins + "m"
            : index === 0
              ? zh
                ? "主要"
                : "Primary"
              : zh
                ? "次要"
                : "Secondary"
    const remaining = Math.max(0, Math.min(100, 100 - w.usedPercent))
    const time = w.resetsAt ? new Date(w.resetsAt * 1000) : null
    const reset =
      time && Number.isFinite(time.getTime())
        ? time.toLocaleString("zh-CN", {
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })
        : null
    return [{ name, remaining: Number(remaining.toFixed(1)), reset }]
  })
  const label = zh ? "刷新 GPT 额度" : "Refresh GPT usage"
  const failure = zh ? "额度刷新失败，点击重试" : "Refresh failed. Click to retry."
  return (
    <div
      data-gpt-quota=""
      className="pointer-events-auto flex h-8 w-fit max-w-full items-center gap-2 text-xs tabular-nums text-muted-foreground"
    >
      <span title="ChatGPT" className="shrink-0 text-foreground">
        <ModelIcon provider="chatgpt" />
      </span>
      {windows.map(({ name, remaining, reset }, i) => {
        const hint = zh ? name + "额度剩余 " + remaining + "%" : name + " remaining " + remaining + "%"
        const due = zh ? "额度周期结束时间" : "Quota period ends"
        return (
          <div key={i} className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
            {windows.length > 1 && <span>{name}</span>}
            <span
              role="progressbar"
              aria-label={hint}
              title={hint}
              aria-valuenow={remaining}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-1.5 w-16 min-w-6 overflow-hidden rounded-full bg-foreground/10"
            >
              <span
                className="block h-full rounded-full bg-neutral-700 dark:bg-neutral-400"
                style={{ width: remaining + "%" }}
              />
            </span>
            <span title={hint} className="font-medium text-foreground">
              {remaining}%
            </span>
            {reset && (
              <span
                className="flex items-center gap-1"
                title={due + " · " + reset}
                aria-label={due + " " + reset}
              >
                <Clock3Icon className="size-3.5" />
                {reset}
              </span>
            )}
          </div>
        )
      })}
      {!windows.length && (
        <span title={zh ? "暂无额度数据" : "Quota unavailable"}>{loading ? "…" : "—"}</span>
      )}
      <button
        type="button"
        aria-label={label}
        title={failed ? failure : label}
        disabled={!ready || loading}
        onClick={() => void refresh()}
        className="grid size-6 shrink-0 place-items-center rounded-md hover:text-foreground disabled:opacity-50"
      >
        {failed && !loading ? (
          <CircleAlertIcon className="size-3.5 text-destructive" />
        ) : (
          <RefreshCwIcon className={loading ? "size-3.5 animate-spin" : "size-3.5"} />
        )}
      </button>
    </div>
  )
}
