import { CheckIcon } from "lucide-react"
import { palettes, setTerminalTheme, themeIds, useTerminalTheme } from "../workspace/themes"

export function TerminalSettings({ zh }: { zh: boolean }) {
  const { active, app } = useTerminalTheme()
  return (
    <section data-terminal-settings="">
      <h2 className="mb-1 text-sm font-medium">{zh ? "终端主题" : "Terminal theme"}</h2>
      <p className="mb-4 text-xs text-muted-foreground">
        {zh
          ? "选择后立即应用到所有终端，运行中的命令不会中断。"
          : "Changes apply to all terminals without stopping your commands."}
      </p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
        {themeIds.map((id) => {
          const p = palettes[id === "auto" ? app : id]
          const title = id === "auto" ? (zh ? "跟随应用" : "Follow app") : zh ? p.name : p.title
          return (
            <button
              type="button"
              key={id}
              data-theme-option={id}
              aria-pressed={active === id}
              aria-label={title}
              onClick={() => setTerminalTheme(id)}
              className="rounded-xl border p-1 text-start transition-colors hover:border-foreground/50 aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary"
            >
              <div
                aria-hidden
                className="rounded-lg p-3 font-mono text-xs leading-5"
                style={{ background: p.bg, color: p.fg }}
              >
                <div>
                  <span style={{ color: p.ansi[2] }}>❯</span> git status
                </div>
                <div style={{ color: p.muted }}>
                  On branch <span style={{ color: p.ansi[4] }}>main</span>
                </div>
                <div className="mt-2 flex gap-1">
                  {p.ansi.map((color, i) => (
                    <span key={i} style={{ background: color }} className="h-2 flex-1 rounded-sm" />
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between px-2 pt-2 pb-1 text-sm">
                {title}
                {active === id && <CheckIcon className="size-4" />}
              </div>
            </button>
          )
        })}
      </div>
    </section>
  )
}
