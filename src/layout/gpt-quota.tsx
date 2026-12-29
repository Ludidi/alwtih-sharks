import { Clock3Icon, RefreshCwIcon, CircleAlertIcon } from "lucide-react"
import { ModelIcon } from "@alwith/module-chat/desktop"
import { CodexResets } from "./codex-resets"
import { useQuota } from "./quota-state"

export function GptQuota() {
  const { windows, ready, refresh, loading, failed, zh } = useQuota()
  const label = zh ? "刷新 GPT 额度" : "Refresh GPT usage"
  const failure = zh ? "额度刷新失败，点击重试" : "Refresh failed. Click to retry."
  return (
    <div
      data-gpt-quota=""
      className="pointer-events-auto flex h-8 w-fit max-w-full items-center gap-2 text-xs tabular-nums text-muted-foreground"
    >
      <span title="ChatGPT" className="shrink-0 text-foreground">
        <ModelIcon provider="chatgpt" />
      </span>
      {windows.map(({ name, remaining, reset }, i) => {
        const hint = zh ? name + "额度剩余 " + remaining + "%" : name + " remaining " + remaining + "%"
        const due = zh ? "额度周期结束时间" : "Quota period ends"
        return (
          <div key={i} className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
            {windows.length > 1 && <span>{name}</span>}
            <span
              role="progressbar"
              aria-label={hint}
              title={hint}
              aria-valuenow={remaining}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-1.5 w-16 min-w-6 overflow-hidden rounded-full bg-foreground/10"
            >
              <span
                className="block h-full rounded-full bg-neutral-700 dark:bg-neutral-400"
                style={{ width: remaining + "%" }}
              />
            </span>
            <span title={hint} className="font-medium text-foreground">
              {remaining}%
            </span>
            {reset && (
              <span
                className="flex items-center gap-1"
                title={due + " · " + reset}
                aria-label={due + " " + reset}
              >
                <Clock3Icon className="size-3.5" />
                {reset}
              </span>
            )}
          </div>
        )
      })}
      {!windows.length && (
        <span title={zh ? "暂无额度数据" : "Quota unavailable"}>{loading ? "…" : "—"}</span>
      )}
      <button
        type="button"
        aria-label={label}
        title={failed ? failure : label}
        disabled={!ready || loading}
        onClick={() => void refresh()}
        className="grid size-6 shrink-0 place-items-center rounded-md hover:text-foreground disabled:opacity-50"
      >
        {failed && !loading ? (
          <CircleAlertIcon className="size-3.5 text-destructive" />
        ) : (
          <RefreshCwIcon className={loading ? "size-3.5 animate-spin" : "size-3.5"} />
        )}
      </button>
      <CodexResets zh={zh} refreshQuota={refresh} />
    </div>
  )
}
