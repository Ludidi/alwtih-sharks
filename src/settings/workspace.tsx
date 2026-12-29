import { Globe, PinOff, Smartphone, MessageSquare, PanelsTopLeft, SquareTerminal } from "lucide-react"
import { Switch } from "@nyssance/shadcn/vega/components/ui/switch"
import { Button } from "@/components/ui/button"
import { savePreferences, useDefaults } from "../workspace/defaults"
import { togglePin } from "../workspace/default-layout"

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
                ? "启动时只打开聊天框和固定的面板。"
                : "Open only Chat and pinned panels on launch."}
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
      <section className="py-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-medium">{zh ? "已固定的面板" : "Pinned panels"}</h3>
          {prefs.pinned.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="text-xs text-muted-foreground"
              onClick={() => savePreferences({ ...prefs, pinned: [] })}
            >
              {zh ? "清除所有固定" : "Unpin all"}
            </Button>
          )}
        </div>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {zh
            ? "双击窗口底部进入缩略图视图，悬停在面板上并点击图钉。"
            : "Double-click the bottom bar, then hover over a panel and click its pin."}
          {prefs.pinned.length
            ? zh
              ? "固定的面板每次启动都会打开，位置跟随上次布局。"
              : " Pinned panels reopen in their last positions."
            : !prefs.remember
              ? zh
                ? "未固定面板时只打开聊天框。"
                : " With no pins, only Chat opens."
              : null}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {prefs.pinned.map((id) => {
            const Icon = icons[id]
            const label = (zh ? "取消固定" : "Unpin ") + labels[id]
            return (
              <button
                type="button"
                key={id}
                data-pin-panel={id}
                aria-label={label}
                title={label}
                onClick={() => savePreferences(togglePin(prefs, id))}
                className="group flex cursor-pointer items-center gap-1.5 rounded-lg bg-muted px-2.5 py-1.5 text-xs hover:bg-accent"
              >
                <Icon size={14} />
                {labels[id]}
                <PinOff size={13} className="text-muted-foreground group-hover:text-foreground" />
              </button>
            )
          })}
        </div>
      </section>
    </section>
  )
}
