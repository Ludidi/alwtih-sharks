import { createContext, useContext, type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { listen } from "@tauri-apps/api/event"
import { ACCOUNT_CHANGED } from "@alwith/module-chat/settings"
import { client, useClient } from "../client"
import { report } from "../workspace/shared"

type Limits = Awaited<ReturnType<typeof client.readRateLimits>>

function useQuotaState() {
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
  return { windows, ready, refresh, loading, failed, zh }
}

const QuotaContext = createContext<ReturnType<typeof useQuotaState> | null>(null)

export function QuotaProvider({ children }: { children: ReactNode }) {
  const quota = useQuotaState()
  return <QuotaContext.Provider value={quota}>{children}</QuotaContext.Provider>
}

export function useQuota() {
  const quota = useContext(QuotaContext)
  if (!quota) throw Error("QuotaProvider is missing")
  return quota
}
