import { useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Check, LoaderCircle, MessagesSquare, RefreshCw, X } from "lucide-react"
import { toast } from "sonner"
import { client, useClient } from "../client"
import { collect, current, sendWhenIdle, summarize } from "./apply"
import { anchor, appliedIndex, indexKey, readIndex, topicName, type Decision, type Index } from "./decisions"
import type { SideRow } from "./client"

type Review = { selected: SideRow; rows: SideRow[] }
type Pending = { controller: AbortController; sending: boolean }
export function useDecisions(parent: string, zh: boolean) {
  const [indices, setIndices] = useState<Record<string, Index>>({})
  const cache = useRef(new Map<string, Index>())
  const [review, setReview] = useState<Review | null>(null)
  const [jobs, setJobs] = useState<Record<string, Pending | undefined>>({})
  const pending = jobs[parent]
  const initial = useMemo(() => readIndex(parent), [parent])
  const index = indices[parent] ?? initial
  function save(change: (prev: Index) => Index) {
    const next = change(cache.current.get(parent) ?? readIndex(parent))
    cache.current.set(parent, next)
    setIndices((prev) => ({ ...prev, [parent]: next }))
    try {
      localStorage.setItem(indexKey(parent), JSON.stringify(next))
    } catch {
      toast.warning(zh ? "侧聊关联仅在本次使用期间有效" : "Side links are available for this launch only")
    }
  }
  useEffect(() => {
    setReview(null)
  }, [parent])
  function submit(decisions: Decision[], message: string) {
    if (pending) return
    const controller = new AbortController()
    const job = { controller, sending: false }
    const setJob = (value?: Pending) => setJobs((prev) => ({ ...prev, [parent]: value }))
    setJob(job)
    setReview(null)
    void sendWhenIdle(client, parent, message, controller.signal, () => setJob({ ...job, sending: true }))
      .then((receipt) => {
        const user = client.state.sessions[parent]?.items.find(
          (item) => item.kind === "user" && item.id === receipt,
        )
        save((prev) => appliedIndex(prev, decisions, receipt, user && anchor(user)))
        toast.success(zh ? "结论已发送到主会话" : "Sent to main chat")
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        toast.error(String(error), {
          duration: 15000,
          action: {
            label: zh ? "复制结论" : "Copy",
            onClick: () => void navigator.clipboard.writeText(message),
          },
        })
      })
      .finally(() => setJob())
  }
  return {
    index,
    save,
    pending,
    open: (selected: SideRow, rows: SideRow[]) => setReview({ selected, rows }),
    dialog:
      review?.selected.parent === parent &&
      createPortal(
        <ReviewDialog {...review} index={index} zh={zh} close={() => setReview(null)} submit={submit} />,
        document.body,
      ),
  }
}

function ReviewDialog({
  selected,
  rows,
  index,
  zh,
  close,
  submit,
}: Review & {
  index: Index
  zh: boolean
  close: () => void
  submit: (decisions: Decision[], message: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const request = useRef<AbortController | null>(null)
  const [checked, setChecked] = useState([selected.id])
  const [text, setText] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [sources, setSources] = useState<Decision[]>([])
  const waiting = useClient((s) => s.sessions[selected.parent]?.state !== "idle")
  const name = (row: SideRow) => topicName(row, index, zh, rows.length - rows.indexOf(row))
  async function generate() {
    if (request.current) return
    const task = new AbortController()
    request.current = task
    setBusy(true)
    setError("")
    setSources([])
    try {
      const data: Decision[] = []
      for (const row of rows.filter((r) => checked.includes(r.id))) {
        data.push(await collect(client, row, index.topics[row.id], name(row), zh, task.signal))
      }
      task.signal.throwIfAborted()
      setSources(data)
      const draft = await summarize(client, selected.parent, selected.cwd, data, zh, task.signal)
      task.signal.throwIfAborted()
      setText(draft)
    } catch (e) {
      if (!task.signal.aborted) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (request.current === task) {
        request.current = null
        setBusy(false)
      }
    }
  }
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => {
      request.current?.abort()
      el.close()
    }
  }, [])
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      aria-labelledby="side-review-title"
      className="m-auto w-[min(480px,92vw)] max-h-[85vh] rounded-2xl border bg-popover p-5 text-sm text-popover-foreground shadow-xl backdrop:bg-black/25"
    >
      <header className="flex items-center gap-2">
        <MessagesSquare size={17} />
        <h2 id="side-review-title" className="flex-1 font-semibold">
          {zh ? "应用到主会话" : "Apply to main chat"}
        </h2>
        <button aria-label={zh ? "取消" : "Cancel"} onClick={close} className="p-1">
          <X size={16} />
        </button>
      </header>
      <div className="my-3 flex max-h-32 flex-col gap-2 overflow-y-auto">
        {rows.map((row) => {
          const active = checked.includes(row.id)
          const applied = index.topics[row.id]?.applied
          const done =
            applied &&
            client.state.sessions[row.id]?.attached &&
            current(client, row.id, index.topics[row.id]).end === applied
          return (
            <label key={row.id} className="flex min-w-0 items-center gap-2">
              <input
                type="checkbox"
                className="accent-blue-500"
                disabled={!!done && !active}
                checked={active}
                onChange={() => {
                  request.current?.abort()
                  request.current = null
                  setBusy(false)
                  setChecked(active ? checked.filter((i) => i !== row.id) : [...checked, row.id])
                  setSources([])
                  setError("")
                  setText("")
                }}
              />
              <span className="truncate">{name(row)}</span>
              {done && <Check size={14} className="text-muted-foreground" />}
            </label>
          )
        })}
      </div>
      {busy ? (
        <div role="status" className="flex h-36 items-center justify-center gap-2 text-muted-foreground">
          <LoaderCircle size={16} className="animate-spin" />
          {zh ? "正在提炼新结论…" : "Drafting decisions…"}
        </div>
      ) : sources.length > 0 ? (
        <textarea
          className="min-h-36 w-full resize-y rounded-lg border bg-background p-3 leading-relaxed focus:outline-blue-500"
          rows={7}
          aria-label={zh ? "调整指令" : "Revision instructions"}
          placeholder={zh ? "输入要应用的结论" : "Enter your decisions"}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      ) : null}
      {error && (
        <p role="alert" className="mt-2 break-words text-xs text-destructive">
          {error}
        </p>
      )}
      <p className="my-3 text-xs text-muted-foreground">
        {waiting
          ? zh
            ? "主会话忙碌中，确认后将排队发送。"
            : "Main chat busy. Confirm to queue."
          : zh
            ? "确认后追加为一条新消息，保留原回复。"
            : "Sends one new message and preserves the original answer."}
      </p>
      <footer className="flex items-center gap-3">
        <button
          disabled={busy || !checked.length}
          className="mr-auto flex items-center gap-1 text-xs text-blue-500 hover:underline disabled:opacity-40"
          onClick={() => void generate()}
        >
          <RefreshCw size={13} />
          {checked.length > 1 ? (zh ? "合并提炼" : "Combine") : zh ? "提炼结论" : "Summarize"}
        </button>
        <button onClick={close}>{zh ? "取消" : "Cancel"}</button>
        <button
          disabled={busy || !sources.length || !text.trim()}
          className="rounded-lg bg-primary px-3 py-2 text-primary-foreground disabled:opacity-40"
          onClick={() => submit(sources, text.trim())}
        >
          {waiting ? (zh ? "加入队列" : "Queue") : zh ? "确认应用" : "Apply"}
        </button>
      </footer>
    </dialog>
  )
}
