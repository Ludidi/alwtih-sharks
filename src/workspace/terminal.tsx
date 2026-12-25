import { PanelSize } from "./panel-size"
import { LoaderCircleIcon } from "lucide-react"
import { cliDisplaySnapshot } from "./codex-cli"
import { bindTerminalPaste } from "./paste"
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type CSSProperties } from "react"
import { createPortal } from "react-dom"
import { TabActionButton } from "@alwith/module-tabs/react"
import { openDesktopSettings } from "@alwith/module-desktop-shell/native"
import { terminalClient } from "@alwith/module-terminal/tauri"
import {
  createTerminalViewPreferences,
  TerminalWorkspacePane,
  terminalWorkspaceLocales,
} from "@alwith/module-terminal/workspace"
import { homeDir } from "@tauri-apps/api/path"
import { openUrl } from "@tauri-apps/plugin-opener"
import { PaletteIcon } from "lucide-react"
import { openStore } from "../store"
import type { WorkbenchState } from "./pane"
import { useTerminalTheme } from "./themes"
import { report } from "./shared"

export function ModeLoading({ zh }: { zh: boolean }) {
  return (
    <div
      data-mode-loading=""
      role="status"
      className="flex min-h-0 flex-1 items-center justify-center gap-2 bg-background text-sm text-muted-foreground"
    >
      <LoaderCircleIcon aria-hidden="true" className="size-4 animate-spin" />
      {zh ? "正在切换…" : "Switching…"}
    </div>
  )
}

export const preferences = createTerminalViewPreferences(terminalClient, openStore("terminal-views"))
type CliControls = { header: ReactNode; close: () => Promise<void> }
export function TerminalPanel({
  id,
  cwd,
  workbench,
  cli,
}: {
  id: string
  cwd: string
  workbench: WorkbenchState
  cli?: CliControls
}) {
  const isCli = !!cli
  const { zh, close } = workbench
  const { palette: p, resolved } = useTerminalTheme()
  const panel = useRef<HTMLElement>(null)
  useLayoutEffect(() => (panel.current ? bindTerminalPaste(panel.current, report) : undefined), [])
  const [controls, setControls] = useState<HTMLElement | null>(null)
  // TerminalWorkspacePane owns its TabStrip and replaces it on theme changes.
  useLayoutEffect(() => {
    if (isCli) return
    setControls(
      panel.current?.querySelector<HTMLElement>("[data-terminal-workspace] .alwith-tab-controls") ?? null,
    )
  }, [id, resolved, isCli])
  const [painted, setPainted] = useState<string>()
  const viewKey = id + resolved
  const host = useMemo(() => {
    // xterm subscribes after parsing its first snapshot. Keep the workspace
    // mounted for measurement but hidden until that point.
    let viewClient = terminalClient
    if (isCli) {
      viewClient = Object.create(terminalClient)
      viewClient.attachView = async (...args) => cliDisplaySnapshot(await terminalClient.attachView(...args))
      viewClient.subscribeOutput = (...args) => {
        setPainted(viewKey)
        return terminalClient.subscribeOutput(...args)
      }
    }
    const labels = zh ? terminalWorkspaceLocales["zh-CN"] : terminalWorkspaceLocales.en
    return {
      client: viewClient,
      // Never restore a bare shell for an old CLI tab from disk.
      preferences: isCli
        ? {
            ...preferences,
            restore: async () => null,
            remember: async () => {},
          }
        : preferences,
      windowLabel: "main",
      homeDirectory: homeDir,
      dark: p.dark,
      reportError: report,
      t: (key: string) => {
        const [group, label] = key.split(".")
        return (labels[group as keyof typeof labels] as Record<string, string>)?.[label] ?? key
      },
      openLink: async (_id: string, url: string) => {
        if (/^https?:\/\//i.test(url)) await openUrl(url)
      },
    }
  }, [p.dark, zh, isCli, viewKey])
  const attaching = isCli && painted !== viewKey
  const themeLabel = zh ? "终端主题" : "Terminal theme"
  const colors = {
    "--terminal-accent": p.accent,
    "--background": p.bg,
    "--foreground": p.fg,
    "--muted-foreground": p.muted,
    "--accent": p.accent + "25",
    "--accent-foreground": p.fg,
    "--muted": p.muted + "24",
    "--border": p.muted + "44",
    "--card": p.bg,
    "--card-foreground": p.fg,
  }
  return (
    <section
      ref={panel}
      data-codex-term={cli ? "" : undefined}
      data-terminal-panel="atlas"
      data-terminal-theme={resolved}
      className="flex min-w-0 min-h-0 flex-col overflow-hidden bg-background text-foreground flex-1 h-full w-full"
      style={colors as CSSProperties}
    >
      <style>
        {p.ansi
          .map((color, i) =>
            [i, i + 8]
              .map(
                (n) =>
                  `[data-terminal-panel] .xterm .xterm-fg-${n}{color:${color}!important}[data-terminal-panel] .xterm .xterm-bg-${n}{background-color:${color}!important}`,
              )
              .join(""),
          )
          .join("")}
      </style>
      {cli?.header}
      {!cli &&
        controls &&
        createPortal(
          <div className="order-first flex items-center gap-1" data-terminal-actions="">
            <TabActionButton
              aria-label={themeLabel}
              title={themeLabel}
              onClick={() => void openDesktopSettings(zh ? "设置" : "Settings", "terminal").catch(report)}
            >
              <PaletteIcon className="size-4" />
            </TabActionButton>
            <PanelSize panel="terminal" w={workbench} />
          </div>,
          controls,
        )}
      <div className="relative min-h-0 flex-1">
        {attaching && (
          <div className="absolute inset-0 z-10 flex">
            <ModeLoading zh={zh} />
          </div>
        )}
        <div className={attaching ? "pointer-events-none h-full opacity-0" : "h-full"}>
          <TerminalWorkspacePane
            key={id + resolved}
            host={host}
            sessionId={id}
            cwd={cwd}
            onClose={() => (cli ? void cli.close().catch(report) : close("terminal"))}
          />
        </div>
      </div>
    </section>
  )
}
