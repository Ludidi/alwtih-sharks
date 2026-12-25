import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { TerminalIcon } from "lucide-react"
import { getVersion } from "@tauri-apps/api/app"
import { invoke } from "@tauri-apps/api/core"
import { openUrl, revealItemsInDir } from "@tauri-apps/plugin-opener"
import { readBundledCliStatus } from "@alwith/module-desktop-shell/native"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { usePlatformAuth } from "../auth/store"
import { cachedCliVersion, cliReleasesChanged } from "../subscriptions/updates"
import { cliUpdateAvailable, latestStableCli } from "../subscriptions/releases"
import { report } from "../workspace/shared"

const releases = "https://github.com/openai/codex/releases/latest"
type Cli = Awaited<ReturnType<typeof readBundledCliStatus>>

export function CliStatus() {
  const { i18n } = useTranslation()
  const zh = i18n.language.startsWith("zh")
  const title = zh ? "版本 / CLI" : "Version / CLI"
  const account = usePlatformAuth((state) => state.user?.user_uuid)
  const [app, setApp] = useState<string>()
  const [cli, setCli] = useState<Cli>()
  const localPending = useRef(false)
  const [localError, setLocalError] = useState<string>()
  const [remote, setRemote] = useState<string>()
  const checked = useRef(0)
  const fetching = useRef(false)
  const [loading, setLoading] = useState(false)
  const [offline, setOffline] = useState(false)

  const loadLocal = useCallback(async () => {
    if (localPending.current) return
    localPending.current = true
    setLocalError(undefined)
    try {
      setCli(await readBundledCliStatus("codex"))
    } catch (error) {
      setLocalError(String(error))
    } finally {
      localPending.current = false
    }
  }, [])

  useEffect(() => {
    void getVersion().then(setApp, report)
    void loadLocal()
  }, [loadLocal])

  const loadRemote = useCallback(async () => {
    if (fetching.current || Date.now() - checked.current < 5 * 60_000) return
    fetching.current = true
    setLoading(true)
    try {
      const raw = await invoke<string>("read_feed", {
        url: "https://api.github.com/repos/openai/codex/releases/latest",
      })
      const data = JSON.parse(raw)
      const version = typeof data.tag_name === "string" && latestStableCli([data.tag_name])
      if (!version || data.prerelease || data.draft) throw Error("Invalid release")
      setRemote(version)
      checked.current = Date.now()
      setOffline(false)
    } catch {
      setOffline(true)
    } finally {
      fetching.current = false
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    function syncCache() {
      const cached = cachedCliVersion(account)
      if (cached) setRemote(previous => latestStableCli([previous ?? "", cached]))
    }
    syncCache()
    void loadRemote()
    const timer = window.setInterval(loadRemote, 6 * 60 * 60_000)
    window.addEventListener(cliReleasesChanged, syncCache)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener(cliReleasesChanged, syncCache)
    }
  }, [account, loadRemote])

  const update = cliUpdateAvailable(cli?.version, remote)
  const tooltip = update ? (zh ? `CLI 有新版本 ${remote}` : `CLI update available: ${remote}`) : title

  const hint = offline
    ? zh
      ? "最近缓存的稳定版"
      : "Cached stable release"
    : zh
      ? "查看最新稳定版"
      : "View the latest stable release"
  return (
    <Popover
      onOpenChange={(open) => {
        if (!open) return
        if (!cli) void loadLocal()
        void loadRemote()
      }}
    >
      <PopoverTrigger
        aria-label={tooltip}
        title={tooltip}
        className="relative grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:text-foreground"
      >
        <TerminalIcon className="size-4" />
        {update && (
          <span
            aria-hidden="true"
            data-cli-update=""
            className="pointer-events-none absolute right-0.5 top-0.5 size-1.5 rounded-full bg-red-500"
          />
        )}
      </PopoverTrigger>
      <PopoverContent
        data-overlay=""
        aria-label={title}
        side="top"
        align="end"
        className="w-auto p-3 text-xs"
      >
        <div className="grid grid-cols-[auto_auto_1fr] items-center gap-2">
          <span className="size-2 rounded-full bg-green-500" />
          <span className="text-muted-foreground">{zh ? "版本号" : "Version"}</span>
          <code>{app ?? "—"}</code>
          <span
            className={
              !cli || cli.local?.fromSource ? "size-2 rounded-full bg-amber-500" : "size-2 rounded-full bg-green-500"
            }
          />
          <span className="text-muted-foreground">CLI</span>
          {cli?.local ? (
            <button
              className="justify-self-start font-mono hover:underline"
              title={cli.local.path}
              onClick={() => void revealItemsInDir(cli.local!.path).catch(report)}
            >
              {cli.local.fromSource ? (zh ? "源码" : "Source") : cli.version}
            </button>
          ) : localError ? (
            <button type="button" title={localError} className="justify-self-start hover:underline" onClick={loadLocal}>
              {zh ? "读取失败，点击重试" : "Read failed · Retry"}
            </button>
          ) : (
            <code>{cli?.version ?? "…"}</code>
          )}
          <span
            className={
              offline || !remote
                ? "size-2 rounded-full bg-muted-foreground/50"
                : "size-2 rounded-full bg-blue-500"
            }
          />
          <span className="text-muted-foreground">{zh ? "远程 CLI" : "Latest CLI"}</span>
          <button
            className="justify-self-start font-mono hover:underline"
            title={remote ? hint : releases}
            onClick={() => void openUrl(releases).catch(report)}
          >
            {remote ?? (loading ? "…" : "—")}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
