import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react"
import {
  appendComposerDraft,
  importDraft,
  type ComposerDraftPort,
  ConversationView,
  type ConversationHost,
} from "@alwith/module-chat/conversation"
import { nativeTurnId, type Session } from "@alwith/module-chat/client"
import { useTranslation } from "react-i18next"
import {
  ArrowLeftToLine,
  Clock3,
  LoaderCircle,
  MessageSquarePlus,
  PanelRightOpen,
  Plus,
  Trash2,
  X,
} from "lucide-react"
import { ask } from "@tauri-apps/plugin-dialog"
import { toast } from "sonner"
import { client, useClient, useSession } from "../client"
import { ChatComposer } from "../chat-composer"
import { screenLocked } from "../layout/screen-lock"
import type { SideRow, SideStorage } from "./client"
import "./panel.css"

const icon =
  "inline-grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-foreground/10 hover:text-foreground disabled:opacity-35"
type Group = {
  rows: SideRow[]
  selected?: string
  open: boolean
  loading?: boolean
  error?: string
  loaded?: boolean
}
const empty: Group = { rows: [], open: false }

function focusInput(root: HTMLElement | null) {
  root?.querySelector<HTMLElement>('[contenteditable="true"],textarea')?.focus()
}

export function useSideChats(session: Session | null, visible: boolean, term: boolean) {
  const { i18n } = useTranslation()
  const zh = i18n.language.startsWith("zh")
  const id = session?.id ?? ""
  const draftPort = useRef<ComposerDraftPort | null>(null)
  const main = useRef<HTMLDivElement>(null)
  const side = useRef<HTMLElement>(null)
  const [groups, setGroups] = useState<Record<string, Group>>({})
  const group = groups[id] ?? empty
  const running = useRef(new Set<string>())
  const [quote, setQuote] = useState<{ id: string; text: string; x: number; y: number } | null>(null)
  const open = group.open && !term && !!id
  const eligible =
    !!session?.attached &&
    !session.subagent &&
    !session.readOnly &&
    !session.restoring &&
    session.items.some((item) => item.kind === "user")
  const update = useCallback(
    (patch: Partial<Group>) => {
      setGroups((prev) => ({ ...prev, [id]: { ...(prev[id] ?? empty), ...patch } }))
    },
    [id],
  )

  async function operate(action: () => Promise<void>) {
    if (running.current.has(id)) return
    running.current.add(id)
    update({ loading: true, error: undefined })
    try {
      await action()
    } catch (error) {
      update({ error: error instanceof Error ? error.message : String(error) })
    } finally {
      running.current.delete(id)
      update({ loading: false })
    }
  }

  async function activate(row: SideRow) {
    if (!client.state.sessions[row.id]?.attached) {
      if (row.storage === "temporary") throw Error(zh ? "临时侧聊已结束" : "This temporary chat has ended")
      await client.open(row.id, row.cwd, {})
    }
    update({ selected: row.id })
  }

  async function load(storage?: SideStorage, question?: string, accepted?: () => void) {
    if (!session || term) return
    update({ open: true })
    if (!eligible) return
    await operate(async () => {
      const saved = await client.listSides(id, session.cwd)
      const temporary = group.rows.filter((r) => r.storage === "temporary" && client.state.sessions[r.id])
      const rows = [...temporary, ...saved]
      update({ rows, loaded: true })
      if (storage) {
        const row = await client.createSide(id, session.cwd, storage)
        update({ rows: [row, ...rows], selected: row.id })
        if (question) importDraft(row.id, { text: question, attachments: [], mentions: [], modelId: null })
      } else {
        const row = rows.find((r) => r.id === group.selected) ?? rows[0]
        if (row) await activate(row)
        else update({ selected: undefined })
      }
      accepted?.()
    })
  }

  function hide() {
    update({ open: false })
    focusInput(main.current)
  }
  function toggle() {
    if (open) hide()
    else void load()
  }
  useEffect(() => {
    if (open && eligible && !group.loaded && !group.loading && !group.error) void load()
  }, [open, eligible, group.loaded, group.loading, group.error, id])

  useEffect(() => {
    if (!visible || term || !session) return
    const handle = (event: globalThis.KeyboardEvent) => {
      if (
        event.repeat ||
        event.isComposing ||
        screenLocked() ||
        document.querySelector('[role="dialog"],dialog[open]')
      )
        return
      if ((event.metaKey || event.ctrlKey) && event.altKey && event.code === "KeyS") {
        event.preventDefault()
        event.stopImmediatePropagation()
        toggle()
      } else if (event.ctrlKey && event.code === "Slash" && open) {
        event.preventDefault()
        event.stopImmediatePropagation()
        const fromSide = side.current?.contains(document.activeElement)
        if (fromSide && side.current && getComputedStyle(side.current).position === "absolute") hide()
        else focusInput(fromSide ? main.current : side.current)
      }
    }
    window.addEventListener("keydown", handle, true)
    return () => window.removeEventListener("keydown", handle, true)
  })

  function onKeyDownCapture(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || !(e.target instanceof HTMLElement))
      return
    const input = e.target.closest<HTMLElement>('[contenteditable="true"]')
    if (!input) return
    const port = draftPort.current
    const draft = port?.read()
    if (!port || !draft) return
    const match = /^\/(?:side|btw)(?:\s+([\s\S]*))?$/.exec(draft.text.trim())
    if (!match) return
    e.preventDefault()
    e.stopPropagation()
    if (!eligible) {
      void load()
      return
    }
    if (group.loading) return
    const question = match[1]?.trim()
    void load(question ? "attached" : undefined, question, () => {
      if (draftPort.current === port) port.compareAndSet(draft, "", [0, 0])
    })
  }

  function selection(e: MouseEvent<HTMLDivElement>) {
    if (
      term ||
      !eligible ||
      !(e.target instanceof HTMLElement) ||
      e.target.closest('input,textarea,[contenteditable="true"]')
    )
      return
    const selected = window.getSelection()
    const text = selected?.toString().trim()
    if (
      !text ||
      !selected?.rangeCount ||
      !main.current?.contains(selected.getRangeAt(0).commonAncestorContainer)
    )
      return
    e.preventDefault()
    const rect = main.current.getBoundingClientRect()
    setQuote({
      id,
      text,
      x: Math.max(4, Math.min(e.clientX - rect.left, rect.width - 170)),
      y: Math.max(4, Math.min(e.clientY - rect.top, rect.height - 44)),
    })
  }

  const indicator = useClient((state) => {
    const states = group.rows.map((row) => state.runStates[row.id]?.state)
    return states.includes("requires_action")
      ? "bg-red-500"
      : states.includes("running")
        ? "bg-yellow-500"
        : states.includes("done")
          ? "bg-blue-500"
          : null
  })
  const title = zh ? "侧聊" : "Side Chat"
  const trigger = !term && session && (
    <button
      type="button"
      aria-label={title}
      aria-pressed={open}
      title={title + " · ⌘⌥S"}
      className={icon + " relative aria-pressed:text-blue-500"}
      onClick={toggle}
    >
      <PanelRightOpen size={16} />
      {!open && indicator && (
        <span
          aria-hidden="true"
          className={"absolute right-0.5 top-0.5 size-1.5 rounded-full " + indicator}
        />
      )}
    </button>
  )
  const menu = quote?.id === id && (
    <button
      type="button"
      className="absolute z-30 flex items-center gap-2 rounded-lg border bg-popover px-3 py-2 text-sm shadow-md hover:bg-accent"
      style={{ left: quote.x, top: quote.y }}
      autoFocus
      onBlur={() => setQuote(null)}
      onKeyDown={(e) => {
        if (e.key === "Escape") setQuote(null)
      }}
      onClick={() => {
        setQuote(null)
        void load(
          "attached",
          quote.text
            .split("\n")
            .map((line) => "> " + line)
            .join("\n") + "\n\n",
        )
      }}
    >
      <MessageSquarePlus size={15} />
      {zh ? "在侧聊中提问" : "Ask in side chat"}
    </button>
  )

  return {
    open,
    draftPort,
    main,
    trigger,
    menu,
    selection,
    onKeyDownCapture,
    panel: (host: ConversationHost, pick: () => Promise<string[]>) => {
      if (!session || !open) return null
      const selected = group.rows.find((row) => row.id === group.selected)
      return (
        <aside ref={side} className="didi-side-panel" aria-label={title}>
          <header className="desktop-shell-chat-header">
            <span className="flex-1 truncate text-sm font-medium">{title}</span>
            <button
              type="button"
              className={icon}
              disabled={!eligible || group.loading}
              title={zh ? "新建持久侧聊" : "New saved side chat"}
              aria-label={zh ? "新建持久侧聊" : "New saved side chat"}
              onClick={() => void load("attached")}
            >
              <Plus size={16} />
            </button>
            <button
              type="button"
              className={icon}
              disabled={!eligible || group.loading}
              title={zh ? "新建临时侧聊" : "New temporary side chat"}
              aria-label={zh ? "新建临时侧聊" : "New temporary side chat"}
              onClick={() => void load("temporary")}
            >
              <Clock3 size={15} />
            </button>
            <button
              type="button"
              className={icon}
              aria-label={zh ? "收起侧聊" : "Hide side chat"}
              onClick={hide}
            >
              <X size={16} />
            </button>
          </header>
          {group.rows.length > 0 && (
            <div className="flex items-center gap-1 overflow-x-auto border-b px-2 py-1">
              {group.rows.map((row, i) => (
                <SideTab
                  key={row.id}
                  row={row}
                  zh={zh}
                  index={group.rows.length - i}
                  selected={row.id === selected?.id}
                  disabled={!!group.loading}
                  select={() => void operate(() => activate(row))}
                />
              ))}
            </div>
          )}
          {group.error && (
            <div role="alert" className="mx-3 mt-2 break-words text-xs text-destructive">
              {group.error}
              <button className="ml-2 underline" onClick={() => void load()}>
                {zh ? "重新加载" : "Reload"}
              </button>
            </div>
          )}
          {group.loading ? (
            <div className="grid flex-1 place-items-center" role="status">
              <LoaderCircle className="size-5 animate-spin text-muted-foreground" />
            </div>
          ) : selected ? (
            <SideConversation
              key={selected.id}
              row={selected}
              visible={visible}
              host={host}
              zh={zh}
              pick={pick}
              hide={hide}
              remove={() =>
                void operate(async () => {
                  const temp = selected.storage === "temporary"
                  const msg = temp
                    ? zh
                      ? "结束临时侧聊？关闭后无法恢复。"
                      : "End this temporary side chat? It cannot be restored."
                    : zh
                      ? "删除这条侧聊及其历史？主会话不会被删除。"
                      : "Delete this side chat and its history? The main chat will remain."
                  if (!(await ask(msg, { kind: "warning" }))) return
                  if (client.state.sessions[selected.id]?.state !== "idle")
                    throw Error(zh ? "请先结束当前任务" : "Finish this task first")
                  if (temp) await client.close(selected.id)
                  else await client.delete(selected.id)
                  client.sideRows.delete(selected.id)
                  const rows = group.rows.filter((r) => r.id !== selected.id)
                  update({ rows, selected: undefined })
                  if (rows[0]) await activate(rows[0])
                })
              }
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-sm">
              <MessageSquarePlus className="size-6 text-muted-foreground" />
              <p className="max-w-72 text-muted-foreground">
                {eligible
                  ? zh
                    ? "沿用主会话上下文，单独讨论一个问题。"
                    : "Ask a separate question with the main chat’s context."
                  : zh
                    ? "先在主会话发送一条消息，再开始侧聊。"
                    : "Send a message in the main chat first."}
              </p>
              {eligible && (
                <>
                  <button
                    type="button"
                    className="rounded-lg bg-foreground px-4 py-2 text-background"
                    onClick={() => void load("attached")}
                  >
                    {zh ? "新建侧聊" : "New side chat"}
                  </button>
                  <button
                    type="button"
                    className="text-xs text-muted-foreground hover:underline"
                    onClick={() => void load("temporary")}
                  >
                    {zh ? "使用临时侧聊" : "Start a temporary side chat"}
                  </button>
                </>
              )}
            </div>
          )}
        </aside>
      )
    },
  }
}

function SideTab({
  row,
  index,
  selected,
  select,
  disabled,
  zh,
}: {
  row: SideRow
  index: number
  selected: boolean
  select: () => void
  disabled: boolean
  zh: boolean
}) {
  const state = useClient((s) => s.runStates[row.id]?.state)
  const title = useClient((s) => s.sessions[row.id]?.title)
  const firstQuestion = useClient((s) =>
    s.sessions[row.id]?.items.find((item) => item.kind === "user" && !item.replayed),
  )
  const question =
    firstQuestion?.kind === "user"
      ? firstQuestion.content
          .flatMap((b) => (b.type === "text" ? [b.text] : []))
          .join(" ")
          .slice(0, 60)
      : ""
  const name =
    row.storage === "temporary"
      ? (zh ? "临时 " : "Temp ") + index
      : title || row.title || question || (zh ? "侧聊 " : "Side ") + index
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      onClick={select}
      title={name}
      className="flex h-7 max-w-40 shrink-0 items-center gap-1 rounded-md px-2 text-xs hover:bg-muted aria-pressed:bg-muted aria-pressed:text-blue-500"
    >
      {state && state !== "idle" && (
        <span
          className={
            "size-1.5 shrink-0 rounded-full " +
            (state === "running" ? "bg-yellow-500" : state === "done" ? "bg-blue-500" : "bg-red-500")
          }
        />
      )}
      <span className="truncate">{name}</span>
    </button>
  )
}

function SideConversation({
  row,
  host,
  visible,
  pick,
  zh,
  remove,
  hide,
}: {
  row: SideRow
  host: ConversationHost
  visible: boolean
  pick: () => Promise<string[]>
  zh: boolean
  remove: () => void
  hide: () => void
}) {
  const session = useSession(row.id)
  const boundary = useClient((s) => s.forkOrigins[row.id]?.boundaryTurnId)
  if (!session)
    return (
      <p role="status" className="m-auto text-sm text-muted-foreground">
        {zh ? "侧聊已断开，请重新打开" : "Side chat disconnected. Reopen it to continue."}
      </p>
    )
  const cut = boundary ? session.items.findLastIndex((item) => nativeTurnId(item) === boundary) : -1
  const displayed = cut < 0 ? session : { ...session, items: session.items.slice(cut + 1) }
  return (
    <ConversationView
      session={displayed}
      client={client}
      host={host}
      visible={visible}
      search={false}
      header={
        <div className="flex items-center gap-2 px-3 text-xs text-muted-foreground">
          <span className="flex-1 truncate">
            {row.storage === "temporary"
              ? zh
                ? "临时 · 结束后不保留"
                : "Temporary · Not saved"
              : zh
                ? "已关联主会话"
                : "Linked to main chat"}
          </span>
          <button
            className={icon}
            disabled={session.state !== "idle"}
            aria-label={zh ? "删除侧聊" : "Delete side chat"}
            title={zh ? "删除侧聊" : "Delete side chat"}
            onClick={remove}
          >
            <Trash2 size={14} />
          </button>
        </div>
      }
      welcome={
        <p className="m-auto p-5 text-center text-sm text-muted-foreground">
          {zh ? "可以直接追问主会话中的内容。" : "Ask a follow-up about the main chat."}
        </p>
      }
      timeline={{
        answerActions: (turn) => {
          const text = turn.final
            .flatMap((item) => item.content.flatMap((block) => (block.type === "text" ? [block.text] : [])))
            .join("\n")
          if (!text.trim()) return null
          const label = zh ? "引用到主会话" : "Quote in main chat"
          return (
            <button
              type="button"
              className={icon}
              aria-label={label}
              title={label}
              onClick={() => {
                try {
                  appendComposerDraft(
                    row.parent,
                    "\n" +
                      text
                        .split("\n")
                        .map((line) => "> " + line)
                        .join("\n") +
                      "\n",
                  )
                } catch (error) {
                  toast.error(String(error))
                  return
                }
                toast.success(zh ? "已添加到主会话草稿" : "Added to main chat draft")
                hide()
              }}
            >
              <ArrowLeftToLine size={15} />
            </button>
          )
        },
      }}
      composer={
        <ChatComposer
          client={client}
          session={session}
          visible={visible}
          pickFilePaths={pick}
          allowDirectory
          shellCommands={false}
        />
      }
    />
  )
}
