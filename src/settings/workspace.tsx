import {
  MessageSquare,
  PanelsTopLeft,
  RotateCcw,
  SquareLetterA,
  SquareLetterB,
  SquareTerminal,
} from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { pinLayout, resetDefaults, setStartupMode, useDefaults } from "../workspace/defaults"
import { pagesOf } from "../workspace/default-layout"

const icons = {
  chat: MessageSquare,
  files: PanelsTopLeft,
  terminal: SquareTerminal,
  testA: SquareLetterA,
  testB: SquareLetterB,
}

export function WorkspaceSettings({ zh }: { zh: boolean }) {
  const { mode, fixed, last, hasCurrent } = useDefaults()
  const pinned = mode === "fixed"
  const layout = fixed
  const labels = zh
    ? { chat: "聊天框", files: "工作区", terminal: "终端", testA: "测试浮板 A", testB: "测试浮板 B" }
    : { chat: "Chat", files: "Workspace", terminal: "Terminal", testA: "Test panel A", testB: "Test panel B" }
  const page = (i: number) => (zh ? (i === 0 ? "首屏" : `第 ${i + 1} 屏`) : `Screen ${i + 1}`)
  const choices = [
    {
      value: "last",
      label: zh ? "记住上次布局" : "Remember last layout",
      hint: zh ? "下次打开时，恢复上次的面板排列。" : "Restore the panels as you left them.",
    },
    {
      value: "fixed",
      label: zh ? "使用固定布局" : "Use fixed layout",
      hint: zh ? "每次打开时，使用下方保存的布局。" : "Always start with the layout saved below.",
    },
  ] as const

  return (
    <section data-workspace-settings="">
      <fieldset className="min-w-0">
        <legend className="mb-3 text-sm font-semibold">{zh ? "启动时" : "On startup"}</legend>
        {choices.map(({ value, label, hint }) => (
          <label key={value} className="flex cursor-pointer items-start gap-3 py-2.5">
            <input
              type="radio"
              name="startup-layout"
              value={value}
              aria-label={label}
              className="mt-0.5 size-4 shrink-0 accent-blue-500"
              checked={mode === value}
              onChange={() => setStartupMode(value)}
            />
            <span>
              <span className="block text-sm font-medium">{label}</span>
              <span className="mt-1 block text-xs leading-5 text-muted-foreground">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {pinned && (
        <div className="mt-4 border-t pt-5">
          <h2 className="text-sm font-medium">{zh ? "固定布局" : "Fixed layout"}</h2>
          <div className="my-5 flex gap-2" data-layout-preview="">
            {pagesOf(layout).map((group, i) => (
              <div key={i} className="min-w-0" style={{ flex: group.length }}>
                <div className="flex h-20 gap-0.5 rounded-lg bg-muted p-1">
                  {group.map((id, side) => {
                    const Icon = icons[id]
                    const ratio = group.length === 2 ? (layout.ratio ?? 0.5) : 1
                    return (
                      <div
                        key={id}
                        style={{ flex: side ? 1 - ratio : ratio }}
                        className="flex min-w-0 flex-col items-center justify-center gap-2 rounded-md bg-background text-xs"
                      >
                        <Icon size={18} className="text-blue-500" />
                        <span className="max-w-full truncate px-1" title={labels[id]}>
                          {labels[id]}
                        </span>
                      </div>
                    )
                  })}
                </div>
                <div className="mt-2 text-center text-xs text-muted-foreground">{page(i)}</div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1">
            <Button
              size="sm"
              variant="outline"
              disabled={!hasCurrent}
              onClick={() => {
                if (pinLayout(last)) toast.success(zh ? "已设为固定布局" : "Saved as fixed layout")
              }}
            >
              {zh ? "使用当前布局" : "Use current layout"}
            </Button>
            <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={resetDefaults}>
              <RotateCcw className="size-3.5" />
              {zh ? "恢复默认" : "Reset"}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
