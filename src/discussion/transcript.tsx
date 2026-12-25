import { useRef } from "react"
import { CopyIcon } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import type { Speech } from "./run"
import type { Copy } from "./teams"
export function Transcript({ entries, l }: { entries: Speech[]; l: Copy }) {
  const refs = useRef(new Map<string, HTMLDetailsElement>())
  function cite(key: string) {
    const item = refs.current.get(key)
    if (!item) return
    item.open = true
    item.querySelector("summary")?.focus({ preventScroll: true })
    item.scrollIntoView({ block: "center" })
  }
  return [...new Set(entries.map((e) => e.round))]
    .sort((a, b) => b - a)
    .map((round) => {
      const rows = entries.filter((e) => e.round === round)
      const final = rows[0].phase === "final"
      return (
        <div key={round} className="mt-5">
          <h2 className="mb-2 font-semibold">
            {final
              ? l("最终答案", "Final answer")
              : rows[0].phase === "followup"
                ? l("追问与补充", "Follow-up")
                : round
                  ? l(
                      "交叉讨论 · 第 " + (rows[0].key.charCodeAt(0) - 65) + " 轮",
                      "Peer review · " + (rows[0].key.charCodeAt(0) - 65),
                    )
                  : l("独立观点", "Opening views")}
          </h2>
          {rows.map((e) => (
            <details
              key={e.key}
              ref={(el) => {
                if (el) refs.current.set(e.key, el)
                else refs.current.delete(e.key)
              }}
              open={final || !!e.error || !e.answer || e.phase === "followup"}
              className="border-b py-3"
            >
              <summary className="cursor-pointer text-muted-foreground wrap-anywhere">
                {!final && "[" + e.key + "] " + e.name + " · "}
                {e.model} ·{" "}
                {e.error ? l("失败", "Failed") : e.answer ? l("已完成", "Done") : l("回答中…", "Thinking…")}
              </summary>
              <div className="mt-3 whitespace-pre-wrap leading-6 wrap-anywhere">
                {e.question && <p className="mb-2 text-muted-foreground">{e.question}</p>}
                {e.error ??
                  e.partial ??
                  e.answer?.split(/(\[[ABCQ]\d+\])/g).map((piece, i) => {
                    const key = piece.slice(1, -1)
                    return final && piece.startsWith("[") && entries.some((x) => x.key === key && x.answer) ? (
                      <button
                        key={i}
                        onClick={() => cite(key)}
                        className="rounded bg-muted px-1 text-xs underline"
                      >
                        {piece}
                      </button>
                    ) : (
                      piece
                    )
                  })}
              </div>
              {e.answer && (
                <Button
                  size="sm"
                  className="mt-3"
                  variant="outline"
                  onClick={() =>
                    void navigator.clipboard.writeText(e.answer!).then(
                      () => toast.success(l("已复制", "Copied")),
                      () => toast.error(l("复制失败", "Copy failed")),
                    )
                  }
                >
                  <CopyIcon />
                  {l("复制", "Copy")}
                </Button>
              )}
            </details>
          ))}
        </div>
      )
    })
}
