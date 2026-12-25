import { useEffect, useState } from "react"
import { useDesktopCanvas } from "@alwith/module-desktop-shell/react"
import { ArrowLeftRight, Maximize2, Minimize2, PanelLeft, PanelRight } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
} from "@nyssance/shadcn/vega/components/ui/dropdown-menu"
import type { Panel } from "./layout"
import type { WorkbenchState } from "./pane"

export function PanelSize({ w, panel }: { w: WorkbenchState; panel: Panel }) {
  const { zh, layout, count } = w
  const later = w.later(panel)
  const canvas = useDesktopCanvas()
  const [open, setOpen] = useState(false)
  const menu = later && count === 2
  const visible = canvas?.visibleRegions.includes(panel) && !canvas.moving
  useEffect(() => {
    if (!visible || !menu) setOpen(false)
  }, [visible, menu])
  useEffect(() => setOpen(false), [w.sessionId])
  if (!later && (panel === "chat" || count === 1)) return null
  const Icon = menu ? ArrowLeftRight : later ? Minimize2 : Maximize2
  const title = menu
    ? zh
      ? "与首屏面板交换"
      : "Swap with a first-screen panel"
    : later
      ? zh
        ? "返回首屏分屏"
        : "Return to split view on the first screen"
      : zh
        ? "移至下一屏"
        : "Move to next screen"
  const props = {
    title,
    "aria-label": title,
    disabled: !w.canResize(panel),
    className:
      "alwith-tab-action grid shrink-0 place-items-center aria-expanded:bg-muted disabled:opacity-40",
  }
  if (!menu)
    return (
      <button type="button" {...props} onClick={() => w.maximize(panel)}>
        <Icon size={16} />
      </button>
    )
  const labels = zh
    ? {
        chat: "聊天框",
        files: "工作区",
        terminal: "终端",
        browser: "浏览器",
        device: "设备",
      }
    : {
        chat: "Chat",
        files: "Workspace",
        terminal: "Terminal",
        browser: "Browser",
        device: "Device",
      }
  return (
    <DropdownMenu open={open && !!visible} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger {...props}>
        <Icon size={16} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        side="bottom"
        sideOffset={5}
        className="min-w-44"
        data-overlay=""
        data-return-menu=""
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel>{title}</DropdownMenuLabel>
          {layout.panes.slice(0, 2).map((target, i) => {
            const Side = i === 0 ? PanelLeft : PanelRight
            return (
              <DropdownMenuItem
                key={target}
                disabled={!w.canSwap(panel, target)}
                onClick={() => {
                  setOpen(false)
                  w.swap(panel, target)
                }}
              >
                <Side className="size-4" />
                <span>{labels[target]}</span>
                <span className="ms-auto ps-4 text-xs text-muted-foreground">
                  {zh ? (i ? "右侧" : "左侧") : i ? "Right" : "Left"}
                </span>
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
