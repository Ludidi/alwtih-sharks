import type { TankActions } from "./shark-tank"
import { SecondFloor } from "./second-floor"
import { SwipeShark } from "./swipe-shark"
import { PanelSize } from "./panel-size"
import { useMemo, useEffect, useLayoutEffect, useState, useRef, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useDesktopCanvas } from "@alwith/module-desktop-shell/react"
import { GlobeIcon, PlusIcon, SmartphoneIcon, PanelsTopLeftIcon, SquareTerminalIcon } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@nyssance/shadcn/vega/components/ui/dropdown-menu"
import { useSwipe } from "./use-swipe"
import { usePanelMotion } from "./panel-motion"
import { Files } from "./files"
import { report } from "./shared"
import { client } from "../client"
import { availablePanels, snapshotLayout } from "./default-layout"
import { loadDefaults, rememberLayout, releaseComposerFocus } from "./defaults"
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
    update(openPanel(layout, panel, chatRight, budget), panel)
  }
  function close(panel: Exclude<Panel, "chat">) {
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
    treeWidth,
    setTreeWidth,
    initialPanel: layout.panes[0],
  }
}

export function WorkspaceTools({ workbench: w, enabled }: { workbench: WorkbenchState; enabled: boolean }) {
  const { zh } = w
  const title = zh ? "打开面板" : "Open panel"
  const tools = {
    files: { label: zh ? "工作区" : "Workspace", Icon: PanelsTopLeftIcon },
    terminal: { label: zh ? "终端" : "Terminal", Icon: SquareTerminalIcon },
    browser: { label: zh ? "浏览器" : "Browser", Icon: GlobeIcon },
    device: { label: zh ? "设备" : "Device", Icon: SmartphoneIcon },
  }
  return (
    <div
      className="ms-auto me-2 flex h-full items-center [-webkit-app-region:no-drag]"
      data-workbench-tools=""
      onContextMenu={(event) => event.preventDefault()}
    >
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          aria-label={title}
          title={title}
          disabled={!enabled}
          className="grid size-6 cursor-pointer place-items-center rounded-md hover:bg-accent aria-expanded:bg-accent disabled:opacity-50"
        >
          <PlusIcon size={17} />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={5}
          className="min-w-36 [-webkit-app-region:no-drag]"
          data-overlay=""
        >
          {(["files", "terminal", "browser", "device"] as const).map((panel) => {
            const { label, Icon } = tools[panel]
            const visible = w.visible(panel)
            return (
              <DropdownMenuItem
                key={panel}
                data-panel-tool={panel}
                aria-description={visible ? (zh ? "已打开" : "Open") : undefined}
                onClick={() => w.reveal(panel)}
              >
                <Icon className="size-4" />
                {label}
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export function WorkspaceNavigation({
  workbench,
  dashboard,
}: {
  workbench: WorkbenchState
  dashboard: TankActions
}) {
  const { preview, floor } = useSwipe(workbench)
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
  return (
    <>
      <SwipeShark element={preview} />
      <SecondFloor element={floor} zh={workbench.zh} actions={dashboard} />
    </>
  )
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
