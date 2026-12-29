import { useCallback, useEffect, useRef, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { report } from "../workspace/shared"
import {
  minute,
  parseForecast,
  parsePosts,
  parseResetAtom,
  parseTimeline,
  pollDelay,
  resetSource,
  retryDelay,
  updateResets,
  type ResetSnapshot,
} from "./codex-resets"

const cacheKey = "sharks.codex-resets.v1"
const notifyKey = cacheKey + ".notify"
const waitKey = cacheKey + ".wait"
export function cachedResets() {
  try {
    const data: ResetSnapshot = JSON.parse(localStorage.getItem(cacheKey) ?? "null")
    if (Array.isArray(data?.items) && Array.isArray(data.seen) && Number.isFinite(data.checked)) return data
  } catch {}
  return null
}
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    console.warn("Could not save Codex reset preferences")
  }
}
const blockedKey = cacheKey + ".blocked"
const pending = new Map<string, Promise<string>>()
function read(path: string) {
  const existing = pending.get(path)
  if (existing) return existing
  const blocked = Number(localStorage.getItem(blockedKey)) - Date.now()
  if (blocked > 0) return Promise.reject("retry-after:" + Math.ceil(blocked / 1000))
  const request = invoke<string>("read_feed", { url: resetSource + path })
    .catch((error) => {
      const delay = retryDelay(error, Date.now())
      if (delay)
        store(blockedKey, String(Math.max(Number(localStorage.getItem(blockedKey)) || 0, Date.now() + delay)))
      throw error
    })
    .finally(() => pending.delete(path))
  pending.set(path, request)
  return request
}

async function timeline() {
  try {
    return { rows: parseTimeline(await read("api/timeline?locale=zh")), backup: false }
  } catch (error) {
    if (retryDelay(error, Date.now())) throw error
    return { rows: parseResetAtom(await read("feed.xml")), backup: true }
  }
}

export function useCodexResets(open: boolean, refreshQuota: () => Promise<void>, zh: boolean) {
  const [snapshot, setSnapshot] = useState(cachedResets)
  const current = useRef(snapshot)
  const [notify, setNotify] = useState(() => localStorage.getItem(notifyKey) === "true")
  const [busy, setBusy] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [forecast, setForecast] = useState<number[]>()
  const [posts, setPosts] = useState<ReturnType<typeof parsePosts>>()
  const [cooldown, setCooldown] = useState(false)
  const [request, setRequest] = useState(0)
  const handlers = useRef({ open, refreshQuota, zh, notify })
  handlers.current = { open, refreshQuota, zh, notify }
  const save = useCallback((value: ResetSnapshot) => {
    current.current = value
    setSnapshot(value)
    store(cacheKey, JSON.stringify(value))
  }, [])
  useEffect(() => {
    if (open && current.current?.badge) save({ ...current.current, badge: undefined })
  }, [open, save])
  const toggleNotify = async () => {
    try {
      if (!notify) await invoke("notify_reset", { message: null })
      store(notifyKey, String(!notify))
      setNotify(!notify)
    } catch {
      report(new Error(zh ? "请在系统设置中允许通知" : "Allow notifications in system settings."))
    }
  }
  useEffect(() => {
    let cancelled = false
    let timer: number
    let enable: number
    const schedule = (delay: number) => {
      timer = window.setTimeout(check, Math.min(2_147_483_647, delay))
    }
    async function check() {
      const wait =
        Math.max(Number(localStorage.getItem(waitKey)), Number(localStorage.getItem(blockedKey))) - Date.now()
      if (wait > 0) {
        setCooldown(true)
        enable = window.setTimeout(() => setCooldown(false), Math.min(2_147_483_647, wait))
        schedule(
          Math.max(
            wait,
            (current.current?.checked ?? 0) +
              pollDelay(current.current?.items ?? [], Date.now()) -
              Date.now(),
          ),
        )
        return
      }
      setBusy(true)
      let delay = 5 * minute
      let minimum = minute
      try {
        const { rows, backup } = await timeline()
        if (cancelled) return
        const now = Date.now()
        const { snapshot: next, fresh } = updateResets(current.current, rows, backup, now)
        const h = handlers.current
        if (h.open) next.badge = undefined
        save(next)
        setUnavailable(false)
        delay = pollDelay(next.items, now)
        if (fresh.some((row) => row.kind === "reset")) void h.refreshQuota()
        if (h.notify && fresh.length) {
          const row = fresh[0]
          const titles = h.zh
            ? { hint: "重置预告", reset: "重置公告", banked: "赠送重置" }
            : { hint: "Reset preview", reset: "Reset announcement", banked: "Banked reset" }
          void invoke("notify_reset", {
            message:
              titles[row.kind] + " · " + ((h.zh && row.zh) || row.text).slice(0, 145) + " · " + resetSource,
          }).catch(report)
        }
      } catch (error) {
        minimum = Math.max(minute, retryDelay(error, Date.now()))
        if (!cancelled) setUnavailable(true)
      } finally {
        if (!cancelled) {
          setBusy(false)
          setCooldown(true)
          store(waitKey, String(Date.now() + minimum))
          enable = window.setTimeout(() => setCooldown(false), Math.min(minimum, 2_147_483_647))
          schedule(Math.max(delay, minimum))
        }
      }
    }
    schedule(0)
    return () => {
      cancelled = true
      clearTimeout(timer)
      clearTimeout(enable)
    }
  }, [request, save])

  // Supplementary data is only needed while the popover is visible.
  const nextDetail = useRef(0)
  useEffect(() => {
    if (!open || Date.now() < nextDetail.current) return
    nextDetail.current = Date.now() + minute
    const blocked = (error: unknown) => {
      nextDetail.current = Math.max(nextDetail.current, Date.now() + retryDelay(error, Date.now()))
    }
    void read("api/forecast")
      .then(parseForecast)
      .then(setForecast)
      .catch((e) => {
        blocked(e)
        setForecast(undefined)
      })
    void read("api/feed")
      .then(parsePosts)
      .then(setPosts)
      .catch((e) => {
        blocked(e)
        setPosts([])
      })
  }, [open, snapshot?.checked])
  return {
    snapshot,
    posts,
    forecast,
    busy,
    unavailable,
    cooldown,
    refresh: () => setRequest((n) => n + 1),
    notify,
    toggleNotify,
  }
}
