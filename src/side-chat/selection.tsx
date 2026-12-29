import { useEffect, useRef, type RefObject } from "react"
import { MessageSquarePlus } from "lucide-react"

type Quote = { text: string; source?: string; x: number; y: number }

function turnOf(node: Node | null) {
  const element = node instanceof Element ? node : node?.parentElement
  if (element?.closest('input, textarea, [contenteditable="true"]')) return null
  return element?.closest<HTMLElement>("[data-codex-turn]")
}

function selectedQuote(root: HTMLElement): Quote | null {
  const selection = window.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return null
  const turn = turnOf(selection.anchorNode)
  const end = turnOf(selection.focusNode)
  if (!turn || !end || !root.contains(turn) || !root.contains(end)) return null
  const text = selection.toString().trim()
  if (!text) return null
  const range = selection.getRangeAt(0)
  const bounds = root.getBoundingClientRect()
  const viewport = turn.closest("[data-chat-scroll]")?.getBoundingClientRect() ?? bounds
  const lines = Array.from(range.getClientRects()).filter(
    (rect) => rect.width && rect.height && rect.bottom > viewport.top && rect.top < viewport.bottom,
  )
  if (!lines.length) return null
  const backwards = selection.anchorNode === range.endContainer && selection.anchorOffset === range.endOffset
  const line = backwards ? lines[0] : lines[lines.length - 1]
  const above = line.top - 46
  const below = line.bottom + 8
  const top = below + 38 > viewport.bottom || (backwards && above >= viewport.top) ? above : below
  return {
    source:
      turn.querySelector<HTMLElement>("[data-side-origin]")?.dataset.sideOrigin ?? turn.dataset.codexTurn,
    text,
    x: Math.max(6, Math.min((backwards ? line.left : line.right) - bounds.left - 80, bounds.width - 172)),
    y: Math.max(4, Math.min(top - bounds.top, bounds.height - 44)),
  }
}

export function SelectionPrompt({
  main,
  zh,
  discuss,
}: {
  main: RefObject<HTMLDivElement | null>
  zh: boolean
  discuss: (text: string, source?: string) => void
}) {
  const quote = useRef<Quote | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const root = main.current
    const prompt = button.current
    if (!root || !prompt) return
    // Keep one node outside the selectable text. Updating a selection must not
    // rerender the conversation or restore a stale WebKit selection.
    const show = (next: Quote | null) => {
      quote.current = next
      prompt.hidden = !next
      if (next) {
        prompt.style.left = next.x + "px"
        prompt.style.top = next.y + "px"
      }
    }
    let dragging = false
    let changed = false
    function clear() {
      changed = false
      show(null)
    }
    const refresh = () => {
      if (dragging) {
        changed = true
        return
      }
      show(selectedQuote(root))
    }
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || button.current?.contains(e.target as Node)) return
      dragging = root.contains(e.target as Node)
      clear()
    }
    function up() {
      if (!dragging) return
      dragging = false
      // A plain click can leave the previous selection intact in WebKit.
      if (changed) refresh()
    }
    function cancel() {
      dragging = false
      clear()
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") clear()
    }
    const context = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest("[data-codex-turn]")) return
      const next = selectedQuote(root)
      if (!next) return
      e.preventDefault()
      show(next)
    }
    const controller = new AbortController()
    const opts = { capture: true, signal: controller.signal }
    document.addEventListener("selectionchange", refresh, opts)
    document.addEventListener("pointerdown", down, opts)
    window.addEventListener("pointerup", up, opts)
    window.addEventListener("pointercancel", cancel, opts)
    window.addEventListener("keydown", key, opts)
    window.addEventListener("blur", cancel, { signal: controller.signal })
    window.addEventListener("resize", clear, opts)
    root.addEventListener("scroll", clear, opts)
    root.addEventListener("contextmenu", context, opts)
    return () => {
      controller.abort()
      show(null)
    }
  }, [main])
  return (
    <button
      ref={button}
      data-side-selection=""
      hidden
      type="button"
      className="absolute z-10 [&:not([hidden])]:flex select-none items-center gap-2 whitespace-nowrap rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md hover:bg-accent"
      onMouseDown={(e) => e.preventDefault()}
      onClick={(event) => {
        const selected = quote.current
        if (!selected) return
        event.stopPropagation()
        quote.current = null
        event.currentTarget.hidden = true
        window.getSelection()?.removeAllRanges()
        discuss(selected.text, selected.source)
      }}
    >
      <MessageSquarePlus size={15} />
      {zh ? "在侧聊中提问" : "Ask in side chat"}
    </button>
  )
}
