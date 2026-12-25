import { PanelSize } from "./panel-size"
import { useLayoutEffect, useRef, useState } from "react"
import { X } from "lucide-react"
import type { WorkbenchState } from "./pane"
import type { TestPanelId } from "./layout"

export function TestPanel({ id, w }: { id: TestPanelId; w: WorkbenchState }) {
  const ref = useRef<HTMLElement>(null)
  const [size, setSize] = useState("")
  const letter = id === "testA" ? "A" : "B"
  const close = w.zh ? "关闭测试浮板" : "Close test panel"
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width) setSize(Math.round(width) + " × " + Math.round(height))
    })
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  return (
    <section ref={ref} className="flex h-full min-w-0 flex-1 flex-col" data-test-panel={id}>
      <header className="flex h-10 items-center gap-1 border-b px-3 text-sm">
        <span className="flex-1 font-medium">
          {w.zh ? "测试浮板" : "Test panel"} {letter}
        </span>
        <PanelSize panel={id} w={w} />
        <button
          title={close}
          aria-label={close}
          onClick={() => w.close(id)}
          className="grid size-7 place-items-center rounded-md hover:bg-muted"
        >
          <X size={16} />
        </button>
      </header>
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6">
        <strong className={id === "testA" ? "text-7xl text-blue-500" : "text-7xl text-teal-500"}>
          {letter}
        </strong>
        <output className="text-sm tabular-nums text-muted-foreground">{size}</output>
        <input
          className="mt-2 w-full max-w-xs rounded-lg border bg-background px-3 py-2 text-sm"
          aria-label={w.zh ? "测试内容" : "Test content"}
          placeholder={w.zh ? "输入文字，测试状态保留" : "Type to test state retention"}
        />
      </div>
    </section>
  )
}
