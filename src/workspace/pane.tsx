import { toast } from "sonner"
import { PanelSize } from "./panel-size"
import { useMemo, useEffect, useLayoutEffect, useState, useRef, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { open } from "@tauri-apps/plugin-dialog"
import { openDesktopSettings } from "@alwith/module-desktop-shell/native"
import { useDesktopCanvas } from "@alwith/module-desktop-shell/react"
import {
  GlobeIcon,
  SmartphoneIcon,
  FolderOpenIcon,
  PanelsTopLeftIcon,
  SquareTerminalIcon,
  MessageSquareIcon,
  Settings2Icon,
  PinIcon,
  PinOffIcon,
  ArrowRightToLineIcon,
  XIcon,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  ContextMenuItem,
  ContextMenuSeparator,
} from "@/components/ui/context-menu"
import { usePanelMotion } from "./panel-motion"
import { Files } from "./files"
import { report } from "./shared"
import { client } from "../client"
import { availablePanels, snapshotLayout, factoryLayout, togglePin } from "./default-layout"
import {
  loadDefaults,
  pinLayout,
  useDefaults,
  savePreferences,
  rememberLayout,
  releaseComposerFocus,
} from "./defaults"
import { preferences } from "./terminal"
import {
  canExchange,
  chatOnRight,
  joinFirst,
  closePanel,
  closeDestination,
  openPanel,
  exchange,
  expand,
  restore,
  firstCount,
  minimum,
  type Panel,
  type Layout,
} from "./layout"

export type WorkbenchState = ReturnType<typeof useWorkbench>
export function useWorkbench(id: string | null, main: boolean) {
  const [startup] = useState(loadDefaults)
  const [budget, setBudget] = useState(Infinity)
  const [views, setViews] = useState<Record<string, Layout>>({})
  const [request, navigate] = useState({ seq: 0, panel: "chat" as Panel })
  const beforeClose = useRef<((target: Panel) => void) | null>(null)
  const capture = usePanelMotion(request.seq)
  // Read startup preferences once per window. A live session owns its layout.
  const layout = useMemo<Layout>(
    () => (id ? (views[id] ?? startup) : { panes: ["chat"] }),
    [id, views, startup],
  )
  useLayoutEffect(() => {
    if (!id || views[id]) return
    setViews((prev) => (prev[id] ? prev : { ...prev, [id]: layout }))
  }, [id, views, layout])
  const [treeWidth, setTreeWidth] = useState(startup.treeWidth ?? 194)
  // Store the requested split even when a narrow window temporarily separates it.
  useEffect(() => {
    if (id) rememberLayout(snapshotLayout(layout, treeWidth))
  }, [id, layout, treeWidth])
  const count = firstCount(layout, budget)
  const chatRight = chatOnRight(layout)
  const { i18n } = useTranslation()
  const zh = i18n.language.startsWith("zh")
  const visible = (panel: Panel) => layout.panes.includes(panel)
  const later = (panel: Panel) => layout.panes.indexOf(panel) >= count
  const canFit = (panel: Panel) => budget >= minimum(layout.panes[0]) + minimum(panel)
  const active: Layout = count === 1 && layout.panes.length > 1 ? { ...layout, solo: true } : layout
  function update(next: Layout, focus: Panel) {
    if (!id) return
    if (next !== layout) capture()
    releaseComposerFocus()
    if (next !== layout) setViews((prev) => ({ ...prev, [id]: next }))
    navigate((prev) => ({ seq: prev.seq + 1, panel: next.panes.includes(focus) ? focus : next.panes[0] }))
  }
  function reveal(panel: Panel) {
    if (visible(panel)) return update(layout, panel)
    const next =
      count === 1 && !canFit(panel)
        ? { panes: [...layout.panes, panel], solo: true }
        : openPanel(active, panel, chatRight)
    update(next, panel)
  }
  function close(panel: Panel) {
    // A narrow viewport can temporarily separate the first pair. Close against
    // the saved layout, but pick the neighbour from the pages currently shown.
    const next = closePanel(layout, panel)
    const destination = closeDestination(active, panel, next)
    // Select the surviving region before Atlas removes the current page and falls back to page one.
    beforeClose.current?.(destination)
    update(next, destination)
  }
  const canSwap = (panel: Panel, target: Panel) => canExchange(active, panel, target, budget)
  function swap(panel: Panel, target: Panel) {
    if (!canSwap(panel, target)) return
    const next = exchange(active, panel, target)
    if (next !== active) update(next, panel)
  }
  function join(panel: Panel, side: "left" | "right") {
    const next = joinFirst(active, panel, side, budget)
    if (next !== active) update(next, panel)
  }
  function collapseRight(priorRatio: number) {
    if (count !== 2) return
    const [left, right] = active.panes
    beforeClose.current?.(left)
    update(expand({ ...active, ratio: priorRatio }, right), left)
  }
  function maximize(panel: Panel) {
    if (later(panel)) {
      if (count === 1 && canFit(panel)) update(restore(active, panel, chatRight), panel)
    } else if (count === 2) update(expand(active, panel), panel)
  }
  const canResize = (panel: Panel) => {
    if (!later(panel)) return count === 2
    return count === 2 ? active.panes.slice(0, 2).some((target) => canSwap(panel, target)) : canFit(panel)
  }
  useEffect(() => {
    if (!id || !main) return
    const key = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        e.repeat ||
        e.defaultPrevented ||
        document.querySelector("dialog[open],[role=dialog]")
      )
        return
      if (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.code === "Backquote") {
        e.preventDefault()
        reveal("terminal")
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.code === "KeyE") {
        e.preventDefault()
        reveal("files")
      }
    }
    window.addEventListener("keydown", key, true)
    return () => window.removeEventListener("keydown", key, true)
  })
  useEffect(
    () =>
      client.store.subscribe((state, prev) => {
        if (state.drafts === prev.drafts) return
        for (const sid of Object.keys(prev.drafts)) {
          if (state.drafts[sid] || state.sessions[sid] || state.sessionList.some((s) => s.sessionId === sid))
            continue
          if (views[sid]) void preferences.close(sid).catch(report)
          setViews((current) => {
            const next = { ...current }
            delete next[sid]
            return next
          })
        }
      }),
    [views],
  )
  return {
    layout,
    active,
    count,
    later,
    canResize,
    visible,
    budget,
    setBudget,
    join,
    reveal,
    close,
    beforeClose,
    canSwap,
    swap,
    sessionId: id,
    order: [...layout.panes, ...availablePanels.filter((p) => !visible(p))],
    resize: (ratio: number) => {
      if (id) setViews((prev) => ({ ...prev, [id]: { ...layout, ratio } }))
    },
    adoptLayout: (next: string, inherited = layout) => {
      if (id && next !== id) setViews((prev) => ({ ...prev, [next]: inherited }))
    },
    request,
    zh,
    maximize,
    collapseRight,
    reset: () => {
      const defaults = factoryLayout()
      update(defaults, defaults.panes[0])
    },
    treeWidth,
    setTreeWidth,
    pinCurrent: () => {
      if (id && pinLayout(snapshotLayout(layout, treeWidth)))
        toast.success(zh ? "已将当前面板设为启动时打开" : "Pinned current panels for startup")
    },
    initialPanel: layout.panes[0],
  }
}

export function WorkspaceTools({
  workbench: w,
  enabled,
  openProject,
}: {
  workbench: WorkbenchState
  enabled: boolean
  openProject: (path: string) => Promise<void>
}) {
  const { zh } = w
  const prefs = useDefaults()
  const [target, setTarget] = useState<Exclude<Panel, "chat"> | null>(null)
  const pinned = target !== null && prefs.pinned.includes(target)
  const tools = {
    files: { label: zh ? "工作区" : "Workspace", Icon: PanelsTopLeftIcon },
    terminal: { label: zh ? "终端" : "Terminal", Icon: SquareTerminalIcon },
    browser: { label: zh ? "浏览器" : "Browser", Icon: GlobeIcon },
    device: { label: zh ? "设备" : "Device", Icon: SmartphoneIcon },
  }
  const openFolder = async () => {
    try {
      const path = await open({
        directory: true,
        multiple: false,
        title: zh ? "打开项目文件夹" : "Open project folder",
      })
      if (path) await openProject(path)
    } catch (e) {
      report(e)
    }
  }
  return (
    <ContextMenu>
      <ContextMenuTrigger
        className="ms-auto me-2 flex h-full items-center gap-1 [-webkit-app-region:no-drag]"
        data-workbench-tools=""
        onContextMenuCapture={(e) => {
          const id = (e.target as Element).closest<HTMLElement>("[data-panel-tool]")?.dataset.panelTool
          setTarget(id && Object.hasOwn(tools, id) ? (id as keyof typeof tools) : null)
        }}
      >
        {(["files", "terminal", "browser", "device"] as const).map((panel) => {
          const { label, Icon } = tools[panel]
          const on = w.visible(panel)
          const isPinned = prefs.pinned.includes(panel)
          return (
            <Button
              key={panel}
              size="icon"
              variant="ghost"
              className="workspace-panel-toggle relative size-6 overflow-visible rounded-md"
              data-panel-tool={panel}
              aria-description={isPinned ? (zh ? "已固定，启动时打开" : "Pinned on startup") : undefined}
              aria-pressed={on}
              aria-label={label}
              title={label}
              disabled={!enabled}
              onClick={() => w.reveal(panel)}
            >
              <Icon className="size-4" />
              {isPinned && (
                <PinIcon
                  aria-hidden
                  data-pin-badge=""
                  className="pointer-events-none absolute -end-0.5 -top-0.5 size-[9px]! fill-current text-blue-500 drop-shadow-[0_0_1px_var(--background)]"
                />
              )}
            </Button>
          )
        })}
      </ContextMenuTrigger>
      <ContextMenuContent>
        {target && (
          <>
            <ContextMenuItem onClick={() => savePreferences(togglePin(prefs, target))}>
              {pinned ? <PinOffIcon /> : <PinIcon />}
              {pinned ? (zh ? "取消固定" : "Unpin panel") : zh ? "固定此面板" : "Pin panel"}
            </ContextMenuItem>
            {w.visible(target) && (
              <>
                {w.count === 2 && !w.later(target) && (
                  <ContextMenuItem onClick={() => w.maximize(target)}>
                    <ArrowRightToLineIcon />
                    {zh ? "移至下一屏" : "Move to next screen"}
                  </ContextMenuItem>
                )}
                <ContextMenuItem onClick={() => w.close(target)}>
                  <XIcon />
                  {zh ? "关闭面板" : "Close panel"}
                </ContextMenuItem>
              </>
            )}
            <ContextMenuSeparator />
          </>
        )}
        <ContextMenuItem onClick={() => void openFolder()}>
          <FolderOpenIcon />
          {zh ? "打开项目文件夹" : "Open project folder"}
        </ContextMenuItem>
        <ContextMenuItem onClick={() => w.reveal("chat")}>
          <MessageSquareIcon />
          {zh ? "前往聊天框" : "Go to chat"}
        </ContextMenuItem>
        <ContextMenuItem disabled={!enabled} onClick={w.pinCurrent}>
          <PinIcon />
          {zh ? "将当前布局设为启动布局" : "Use current layout at startup"}
        </ContextMenuItem>
        <ContextMenuItem onClick={w.reset}>{zh ? "恢复默认布局" : "Restore default layout"}</ContextMenuItem>
        <ContextMenuItem
          onClick={() => void openDesktopSettings(zh ? "设置" : "Settings", "workspace").catch(report)}
        >
          <Settings2Icon />
          {zh ? "面板布局设置" : "Panel layout settings"}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

export function WorkspaceNavigation({ workbench }: { workbench: WorkbenchState }) {
  const canvas = useDesktopCanvas(),
    handled = useRef(0)
  const { request, setBudget, beforeClose } = workbench
  useLayoutEffect(() => {
    beforeClose.current = canvas?.navigate ?? null
    return () => {
      beforeClose.current = null
    }
  }, [beforeClose, canvas?.navigate])
  const budget = canvas?.budget
  useLayoutEffect(() => {
    if (budget) setBudget(budget)
  }, [budget, setBudget])
  useEffect(() => {
    if (!canvas || request.seq === handled.current) return
    if (document.querySelector("[data-atlas-overview-overlay]")) {
      handled.current = request.seq
      return
    }
    // Navigate after Atlas has measured the newly visible block.
    const frame = requestAnimationFrame(() => {
      handled.current = request.seq
      canvas.navigate(request.panel)
    })
    return () => cancelAnimationFrame(frame)
  }, [canvas, request])
  return null
}
export function Workbench({ cwd, workbench: w }: { cwd: string; workbench: WorkbenchState }) {
  return (
    <aside className="flex h-full min-h-0 min-w-0 flex-1 flex-col text-sm" data-workspace-pane="">
      <Files
        key={cwd}
        cwd={cwd}
        active={w.visible("files")}
        width={w.treeWidth}
        setWidth={w.setTreeWidth}
        zh={w.zh}
        sizeButton={<PanelSize panel="files" w={w} />}
        close={() => w.close("files")}
      />
    </aside>
  )
}

// Only mount tools the user has actually opened. Closing the panel must not
// close its terminal tabs or discard editor and tree view state.
export function RetainedTool({ open, children }: { open: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(open)
  useLayoutEffect(() => {
    if (open) setMounted(true)
  }, [open])
  if (!open && !mounted) return null
  return <div style={{ display: open ? "contents" : "none" }}>{children}</div>
}
