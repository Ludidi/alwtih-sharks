import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { createPortal } from "react-dom"
import { ArrowUpRight, Check, Copy, Pencil, RefreshCw, X } from "lucide-react"
import { client } from "../client"
import { writeLetter } from "./year-letter"
import { SharkPixels } from "./swipe-shark"
import "./letter.css"

type Letter = { text: string; busy: boolean; failed: boolean; start: (zh: boolean) => void }
const LetterContext = createContext<Letter | null>(null)

// This provider stays mounted when the floor closes, and unmounts on account change.
export function LetterProvider({ children }: { children: ReactNode }) {
  const task = useRef<AbortController | null>(null)
  const [saved, setSaved] = useState("")
  const [partial, setPartial] = useState("")
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => () => task.current?.abort(), [])
  function start(zh: boolean) {
    if (task.current) return
    const controller = new AbortController()
    task.current = controller
    setFailed(false)
    setPartial("")
    setBusy(true)
    void writeLetter(client, zh, controller.signal, setPartial)
      .then((text) => {
        if (!controller.signal.aborted) setSaved(text)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
      .finally(() => {
        task.current = null
        setPartial("")
        setBusy(false)
      })
  }
  return (
    <LetterContext.Provider value={{ text: busy ? partial : saved, busy, failed, start }}>
      {children}
    </LetterContext.Provider>
  )
}

function Envelope({ opened }: { opened: boolean }) {
  return (
    <svg
      viewBox="0 0 40 32"
      className="letter-envelope"
      data-open={opened}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <g className="letter-flap letter-flap-back">
        <path fill="#173768" d="M3 10 20 0 37 10v1H3z" />
        <path fill="#72abfa" d="M5 10 20 1.2 35 10z" />
      </g>
      <path fill="#173768" d="M3 10h34v20H3z" />
      <path fill="#639af3" d="M4 11h32v18H4z" />
      <g className="letter-note">
        <path fill="#173768" d="M7 12h26v15H7z" />
        <path fill="#fffaf0" d="M8 13h24v14H8z" />
        <path fill="#b0c4e2" d="M10 15h13v1H10zm0 3h20v1H10zm0 3h16v1H10z" />
      </g>
      <path fill="#a6d6ff" d="M4 12l16 10 16-10v17H4z" />
      <path fill="#d9ecff" d="M4 28l16-10 16 10v1H4z" />
      <g className="letter-flap letter-flap-front">
        <path fill="#173768" d="M3 10h34L20 22z" />
        <path fill="#72abfa" d="M4 11h32L20 21z" />
      </g>
      <path fill="#ee6462" d="M17 18h2v1h2v-1h2v1h1v2h-1v1h-1v1h-1v1h-2v-1h-1v-1h-1v-1h-1v-2h1z" />
    </svg>
  )
}

export function LetterCard({ zh }: { zh: boolean }) {
  const { text, busy, failed, start } = useContext(LetterContext)!
  const [origin, show] = useState<DOMRect | null>(null)
  return (
    <>
      <button
        type="button"
        className="letter-button"
        onClick={(event) => {
          show(event.currentTarget.getBoundingClientRect())
          if (!text && !busy && !failed) start(zh)
        }}
      >
        <Envelope opened={!!text || busy} />
        <span className="font-serif text-base tracking-wide">
          {zh ? "见字如面，展信舒颜。" : "A moment to look back."}
        </span>
        <span className="text-xs text-muted-foreground">
          {zh
            ? "AI 将参考 2026 年的会话标题和提问摘录，信件仅本次运行可读。"
            : "Uses sampled 2026 chat titles and questions. Available until you quit."}
        </span>
        <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-500">
          {busy
            ? zh
              ? "正在写信…"
              : "Writing…"
            : text
              ? zh
                ? "再次阅读"
                : "Read again"
              : failed
                ? zh
                  ? "查看详情"
                  : "Details"
                : zh
                  ? "拆开信件"
                  : "Open letter"}
          <ArrowUpRight size={14} />
        </span>
      </button>
      {origin && createPortal(<Reader zh={zh} origin={origin} close={() => show(null)} />, document.body)}
    </>
  )
}

function Reader({ zh, origin, close }: { zh: boolean; origin: DOMRect; close: () => void }) {
  const { text, busy, failed, start } = useContext(LetterContext)!
  const ref = useRef<HTMLDialogElement>(null)
  const paper = useRef<HTMLElement>(null)
  const follow = useRef(true)
  const wasWriting = useRef(false)
  const [copy, setCopy] = useState<"idle" | "ok" | "error">("idle")
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    const bounds = dialog.getBoundingClientRect()
    const dx = origin.left + origin.width / 2 - bounds.left - bounds.width / 2
    const dy = origin.top + origin.height / 2 - bounds.top - bounds.height / 2
    const animation = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? null
      : dialog.animate(
          [
            {
              opacity: 0,
              transform: `translate(${dx}px,${dy}px) scale(${Math.min(origin.width / bounds.width, 0.7)})`,
            },
            { opacity: 1, transform: "none" },
          ],
          { duration: 340, easing: "cubic-bezier(.2,.8,.2,1)" },
        )
    return () => {
      animation?.cancel()
      dialog.close()
    }
  }, [origin])
  useLayoutEffect(() => {
    const page = paper.current!
    if (busy && !wasWriting.current) follow.current = true
    // Include the final chunk, but open a completed letter at the beginning.
    if (follow.current && !failed && (busy || wasWriting.current)) page.scrollTop = page.scrollHeight
    wasWriting.current = busy
  }, [text, busy, failed])
  useEffect(() => {
    if (copy !== "idle") {
      const timer = setTimeout(() => setCopy("idle"), 2000)
      return () => clearTimeout(timer)
    }
  }, [copy])
  return (
    <dialog
      className="year-letter"
      ref={ref}
      aria-labelledby="letter-title"
      onKeyDown={(e) => {
        if (e.key === "Escape") e.stopPropagation()
      }}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center justify-between pb-3">
          <h2 id="letter-title" className="text-sm font-medium">
            {zh ? "2026 给自己的一封信" : "2026 · A letter to myself"}
          </h2>
          <button type="button" aria-label={zh ? "关闭" : "Close"} onClick={close}>
            <X size={17} />
          </button>
        </header>
        <article
          className="letter-paper"
          ref={paper}
          aria-busy={busy}
          onScroll={({ currentTarget: page }) => {
            if (busy) follow.current = page.scrollHeight - page.clientHeight - page.scrollTop <= 12
          }}
        >
          {busy && !text ? (
            <div role="status" className="flex h-full flex-col items-center justify-center gap-4 text-sm">
              <div className="letter-writing">
                <SharkPixels shape="white" preview />
                <Pencil size={19} aria-hidden="true" />
              </div>
              {zh ? "正在回忆与你度过的 2026 年…" : "Thinking back on our year together…"}
            </div>
          ) : (
            <>
              {failed && (
                <p role="alert" className="mb-4 text-sm text-red-700">
                  {zh
                    ? "这次写信未完成，请检查连接后重新生成。"
                    : "Could not finish the letter. Check your connection and try again."}
                </p>
              )}
              <div className="whitespace-pre-wrap break-words">
                {text}
                {busy && (
                  <span className="letter-pen" aria-hidden="true">
                    <Pencil size={17} />
                  </span>
                )}
              </div>
            </>
          )}
        </article>
        <footer className="flex items-center justify-end gap-3 pt-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setCopy("idle")
              paper.current?.scrollTo(0, 0)
              start(zh)
            }}
          >
            <RefreshCw size={14} className={busy ? "animate-spin" : ""} />
            {zh ? "重新生成" : "Regenerate"}
          </button>
          <button
            type="button"
            disabled={!text || busy}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text)
                setCopy("ok")
              } catch {
                setCopy("error")
              }
            }}
          >
            {copy === "ok" ? <Check size={14} /> : <Copy size={14} />}
            {copy === "ok"
              ? zh
                ? "已复制"
                : "Copied"
              : copy === "error"
                ? zh
                  ? "复制失败"
                  : "Copy failed"
                : zh
                  ? "复制全文"
                  : "Copy letter"}
          </button>
        </footer>
      </div>
    </dialog>
  )
}
