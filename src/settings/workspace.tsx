import { Globe, Pin, Smartphone, MessageSquare, PanelsTopLeft, RotateCcw, SquareTerminal } from "lucide-react"
import { Switch } from "@nyssance/shadcn/vega/components/ui/switch"
import { SettingSelect } from "./select"
import { Button } from "@/components/ui/button"
import { resetDefaults, savePreferences, useDefaults } from "../workspace/defaults"
import { availablePanels, togglePin } from "../workspace/default-layout"

const icons = {
  chat: MessageSquare,
  files: PanelsTopLeft,
  terminal: SquareTerminal,
  browser: Globe,
  device: Smartphone,
}

export function WorkspaceSettings({ zh }: { zh: boolean }) {
  const prefs = useDefaults()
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
  const memory = zh ? "记住上次布局" : "Remember last layout"
  const first = zh ? "首屏布局" : "First screen"
  const options = [
    ...(prefs.remember ? [{ value: "last", label: zh ? "记住上次" : "Last used" }] : []),
    { value: "single", label: zh ? "单面板" : "Single panel" },
    { value: "split", label: zh ? "左右分屏" : "Split view" },
  ]
  return (
    <section data-workspace-settings="" className="divide-y text-sm">
      <div className="flex items-center justify-between gap-4 pb-5">
        <div>
          <label htmlFor="remember-layout" className="font-medium">
            {memory}
          </label>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {prefs.remember
              ? zh
                ? "启动时恢复上次打开的面板、顺序和宽度。"
                : "Restore open panels, their order and widths on launch."
              : zh
                ? "启动时只打开固定的面板。"
                : "Open only pinned panels on launch."}
          </p>
        </div>
        <Switch
          id="remember-layout"
          aria-label={memory}
          checked={prefs.remember}
          className="data-checked:bg-blue-500"
          onCheckedChange={(remember) => savePreferences({ ...prefs, remember })}
        />
      </div>
      <fieldset className="min-w-0 py-5">
        <legend className="float-left mb-1 w-full font-medium">{zh ? "固定面板" : "Pinned panels"}</legend>
        <p className="clear-both mb-3 text-xs leading-5 text-muted-foreground" id="pin-description">
          {prefs.remember
            ? zh
              ? "按固定顺序优先打开，其他面板沿用上次状态。"
              : "Pinned panels open first, in pin order. Others keep their last state."
            : prefs.pinned.length
              ? zh
                ? "点击面板固定或取消固定，按固定顺序打开。"
                : "Click to pin or unpin. Panels open in pin order."
              : zh
                ? "未固定面板时，启动后只打开聊天框。"
                : "With no pins, only Chat opens."}
        </p>
        <div className="grid grid-cols-3 gap-2.5">
          {availablePanels.map((id) => {
            const Icon = icons[id]
            const order = prefs.pinned.indexOf(id)
            const pinned = order >= 0
            const action = pinned ? (zh ? "取消固定" : "Unpin") : zh ? "固定" : "Pin"
            return (
              <button
                key={id}
                type="button"
                data-pin-panel={id}
                aria-pressed={pinned}
                aria-label={labels[id]}
                title={action + " " + labels[id]}
                onClick={() => savePreferences(togglePin(prefs, id))}
                className="group relative flex h-[84px] min-w-0 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-border bg-background text-muted-foreground transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-pressed:border-blue-500/45 aria-pressed:bg-blue-500/[0.08] aria-pressed:text-blue-500 aria-pressed:hover:bg-blue-500/[0.13]"
              >
                {pinned && prefs.pinned.length > 1 && (
                  <span aria-hidden className="absolute start-2.5 top-2 text-[11px] leading-3 tabular-nums">
                    {order + 1}
                  </span>
                )}
                <Pin
                  aria-hidden
                  size={13}
                  className={`absolute end-2 top-2 ${pinned ? "fill-current" : "opacity-50 group-hover:opacity-100"}`}
                />
                <Icon aria-hidden size={21} strokeWidth={1.7} />
                <span className="max-w-full truncate px-1 text-xs font-medium">{labels[id]}</span>
              </button>
            )
          })}
        </div>
      </fieldset>
      <div className="flex items-center justify-between gap-3 py-4">
        <span className="font-medium">{first}</span>
        <div className="w-44 max-w-[55%]">
          <SettingSelect
            title={first}
            items={options}
            value={!prefs.remember && prefs.first === "last" ? "single" : prefs.first}
            change={(value) => {
              if (value === "last" || value === "single" || value === "split")
                savePreferences({ ...prefs, first: value })
            }}
          />
        </div>
      </div>
      <div className="flex justify-end pt-3">
        <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={resetDefaults}>
          <RotateCcw className="size-3.5" />
          {zh ? "恢复默认" : "Restore defaults"}
        </Button>
      </div>
    </section>
  )
}
