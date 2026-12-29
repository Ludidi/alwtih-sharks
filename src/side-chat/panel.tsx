import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react"
import {
  appendComposerDraft,
  importDraft,
  type ComposerDraftPort,
  ConversationView,
  type ConversationHost,
  type TimelineSlots,
} from "@alwith/module-chat/conversation"
import type { CodexClientState, Session } from "@alwith/module-chat/client"
import { useTranslation } from "react-i18next"
import {
  ArrowLeftToLine,
  MessagesSquare,
  RefreshCw,
  ArrowUpLeft,
  LoaderCircle,
  MessageSquarePlus,
  MessageCircle,
  Check,
  Plus,
  Trash2,
  X,
} from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@nyssance/shadcn/vega/components/ui/dropdown-menu"
import { SelectionPrompt } from "./selection"
import { sideStatus } from "./status"
import { ask } from "@tauri-apps/plugin-dialog"
import { toast } from "sonner"
import { client, useClient, useSession } from "../client"
import { ChatComposer } from "../chat-composer"
import { screenLocked } from "../layout/screen-lock"
import type { SideRow } from "./client"
import { anchor, discussion, label, plain, progress, sideItems, topicName, type Topic } from "./decisions"
import { useDecisions } from "./review"
import "./panel.css"

const icon =
  "inline-grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-foreground/10 hover:text-foreground disabled:opacity-35"
type Group = {
  rows: SideRow[]
  selected?: string
  open: boolean
  loading?: boolean
  deleting?: boolean
  error?: string
  loaded?: boolean
}
const empty: Group = { rows: [], open: false }

function busy(id: string, state: CodexClientState) {
  const session = state.sessions[id]
  const run = state.runStates[id]?.state
  return (
    !!session?.restoring ||
    (!!session?.attached && session.state !== "idle") ||
    run === "running" ||
    run === "requires_action"
  )
}

function focusInput(root: HTMLElement | null) {
  root?.querySelector<HTMLElement>('[contenteditable="true"],textarea')?.focus()
}

export function useSideChats(session: Session | null, visible: boolean, term: boolean) {
  const { i18n } = useTranslation()
  const zh = i18n.language.startsWith("zh")
  const id = session?.id ?? ""
  const decisions = useDecisions(id, zh)
  const { index, pending } = decisions
  const draftPort = useRef<ComposerDraftPort | null>(null)
  const main = useRef<HTMLDivElement>(null)
  const side = useRef<HTMLElement>(null)
  const [groups, setGroups] = useState<Record<string, Group>>({})
  const group = groups[id] ?? empty
  const running = useRef(new Set<string>())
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

  // Discover saved threads without resuming them or taking focus from the main composer.
  const discover = visible && eligible && !term && !open && !group.loading && !group.loaded
  const cwd = session?.cwd
  useEffect(() => {
    if (!discover || cwd === undefined) return
    let active = true
    const start = setTimeout(() => {
      void client
        .listSides(id, cwd)
        .then((rows) => {
          if (active && !running.current.has(id)) update({ rows, loaded: true })
        })
        .catch((error) => {
          if (active) console.warn("Could not list side chats", error)
        })
    }, 0)
    return () => {
      active = false
      clearTimeout(start)
    }
  }, [discover, id, cwd, update])

  async function operate(action: () => Promise<void>, deleting = false) {
    if (running.current.has(id)) return
    running.current.add(id)
    update({ loading: true, deleting, error: undefined })
    try {
      await action()
    } catch (error) {
      update({ error: error instanceof Error ? error.message : String(error) })
    } finally {
      running.current.delete(id)
      update({ loading: false, deleting: false })
    }
  }

  async function activate(row: SideRow) {
    if (!client.state.sessions[row.id]?.attached) {
      if (row.storage === "temporary") throw Error(zh ? "临时侧聊已结束" : "This temporary chat has ended")
      await client.open(row.id, row.cwd, {})
    }
    update({ selected: row.id })
  }

  function remove(row: SideRow, name: string) {
    if (pending || busy(row.id, client.state)) return
    void operate(async () => {
      const msg = zh
        ? `删除侧聊「${name}」及其历史？主会话不会被删除。`
        : `Delete “${name}” and its history? The main chat will remain.`
      if (!(await ask(msg, { kind: "warning" }))) return
      if (busy(row.id, client.state)) throw Error(zh ? "请先结束当前任务" : "Finish this task first")
      if (row.storage === "temporary") await client.close(row.id)
      else await client.delete(row.id)
      client.sideRows.delete(row.id)
      decisions.save((prev) => {
        const topics = { ...prev.topics }
        delete topics[row.id]
        return {
          topics,
          links: prev.links
            .map((l) => ({ ...l, sides: l.sides.filter((i) => i !== row.id) }))
            .filter((l) => l.sides.length),
        }
      })
      const rows = group.rows.filter((r) => r.id !== row.id)
      if (group.selected !== row.id) {
        update({ rows })
        return
      }
      update({ rows, selected: undefined })
      const next = rows[group.rows.indexOf(row)] ?? rows.at(-1)
      if (next) await activate(next)
    }, true)
  }

  async function load({
    create,
    question,
    accepted,
    origin,
    target,
  }: {
    create?: boolean
    question?: string
    accepted?: () => void
    origin?: { text: string; source?: string }
    target?: string
  } = {}) {
    if (!session || term) return
    update({ open: true })
    if (!eligible) return
    await operate(async () => {
      const saved = await client.listSides(id, session.cwd)
      const temporary = group.rows.filter((r) => r.storage === "temporary" && client.state.sessions[r.id])
      const rows = [...temporary, ...saved]
      update({ rows, loaded: true })
      if (create) {
        const row = await client.createSide(id, session.cwd, "attached")
        const topic = label(origin?.text ?? question ?? "")
        if (topic)
          decisions.save((prev) => ({
            ...prev,
            topics: { ...prev.topics, [row.id]: { label: topic, source: origin?.source } },
          }))
        update({ rows: [row, ...rows], selected: row.id })
        if (question) importDraft(row.id, { text: question, attachments: [], mentions: [], modelId: null })
      } else {
        const row = target
          ? rows.find((r) => r.id === target)
          : (rows.find((r) => r.id === group.selected) ?? rows[0])
        if (target && !row) throw Error(zh ? "该侧聊已删除或不可用" : "Side chat no longer available")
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
    void load({
      create: !!question,
      question,
      accepted: () => {
        if (draftPort.current === port) port.compareAndSet(draft, "", [0, 0])
      },
    })
  }

  const indicator = useClient((s) => sideStatus(group.rows, s.runStates))
  const title = zh ? "侧聊" : "Side Chat"
  const count = group.rows.length
  const trigger = !term && eligible && count > 0 && (
    <DropdownMenu key={id} modal={false}>
      <DropdownMenuTrigger
        aria-label={zh ? `查看 ${count} 个侧聊` : `View ${count} side chat${count === 1 ? "" : "s"}`}
        title={title + " · " + count}
        disabled={group.loading}
        className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs font-normal tabular-nums text-muted-foreground hover:bg-foreground/10 hover:text-foreground aria-expanded:bg-foreground/10 [-webkit-app-region:no-drag]"
      >
        <MessageCircle size={14} />
        {count}
        {indicator && <span aria-hidden="true" className={"size-1.5 rounded-full " + indicator} />}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={5}
        data-overlay=""
        className="w-60 max-w-[85vw] [-webkit-app-region:no-drag]"
      >
        {group.rows.map((row, i) => (
          <DropdownMenuItem
            key={row.id}
            onClick={() => {
              update({ open: true })
              void operate(() => activate(row))
            }}
          >
            <SideLabel row={row} topic={index.topics[row.id]} index={count - i} zh={zh} />
            {open && group.selected === row.id && <Check className="ms-auto size-4 shrink-0 text-blue-500" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
  function discuss(text: string, source?: string) {
    void load({
      create: true,
      question:
        text
          .split("\n")
          .map((line) => "> " + line)
          .join("\n") + "\n\n",
      origin: { text, source },
    })
  }
  const timeline: TimelineSlots = {
    answerActions: (turn) => {
      const text = turn.final.map(plain).join("\n").trim()
      if (!eligible || !text) return null
      const source = turn.user ? anchor(turn.user) : turn.key
      const title = zh ? "在侧聊中讨论" : "Discuss in side chat"
      return (
        <button
          type="button"
          className={icon}
          title={title}
          aria-label={title}
          disabled={group.loading}
          data-side-origin={source}
          onClick={() => discuss(text, source)}
        >
          <MessageSquarePlus size={15} />
        </button>
      )
    },
    afterTurn: (turn) => {
      const user = turn.user
      const link = user && index.links.find((l) => l.receipt === user.id || l.turn === anchor(user))
      const linked = Object.entries(index.topics).filter(
        ([, topic]) => topic.source === turn.key || (user && topic.source === anchor(user)),
      )
      if (!link && !linked.length) return null
      const jump = (target: string, source: boolean) => (
        <button
          key={target}
          type="button"
          disabled={group.loading || !eligible}
          onClick={() => void load({ target })}
          className="inline-flex max-w-full items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          {source ? <ArrowUpLeft size={13} /> : <MessagesSquare size={13} />}
          <span className="truncate">
            {source ? (zh ? "来自侧聊 · " : "From side chat · ") : ""}
            {index.topics[target]?.label || title}
          </span>
        </button>
      )
      return (
        <>
          {link && (
            <div className="order-first flex flex-wrap justify-end">
              {link.sides.map((target) => jump(target, true))}
            </div>
          )}
          {linked.length > 0 && (
            <div className="flex flex-wrap">{linked.map(([target]) => jump(target, false))}</div>
          )}
        </>
      )
    },
  }
  return {
    open,
    timeline,
    draftPort,
    main,
    trigger,
    menu: visible && eligible && !term && !group.loading && (
      <SelectionPrompt key={id} main={main} zh={zh} discuss={discuss} />
    ),
    onKeyDownCapture,
    panel: (host: ConversationHost, pick: () => Promise<string[]>) => {
      if (!session || !open) return null
      const selected = group.rows.find((row) => row.id === group.selected)
      return (
        <aside ref={side} className="didi-side-panel" aria-label={title}>
          {decisions.dialog}
          <header className="desktop-shell-chat-header">
            <span className="flex-1 truncate text-sm font-medium">{title}</span>
            <button
              type="button"
              className={icon}
              disabled={!eligible || group.loading}
              title={zh ? "新建侧聊" : "New side chat"}
              aria-label={zh ? "新建侧聊" : "New side chat"}
              onClick={() => void load({ create: true })}
            >
              <Plus size={16} />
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
                  topic={index.topics[row.id]}
                  zh={zh}
                  index={group.rows.length - i}
                  selected={row.id === selected?.id}
                  disabled={!!group.loading}
                  select={() => void operate(() => activate(row))}
                  pending={!!pending}
                  remove={(name) => remove(row, name)}
                />
              ))}
            </div>
          )}
          {pending && (
            <div role="status" className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
              <LoaderCircle size={14} className="animate-spin" />
              {pending.sending
                ? zh
                  ? "正在发送"
                  : "Sending"
                : zh
                  ? "等待主会话空闲"
                  : "Waiting for main chat"}
              {!pending.sending && (
                <button className="ml-auto" onClick={() => pending.controller.abort()}>
                  {zh ? "取消排队" : "Cancel queue"}
                </button>
              )}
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
          {group.loading && !group.deleting ? (
            <div className="grid flex-1 place-items-center" role="status">
              <LoaderCircle className="size-5 animate-spin text-muted-foreground" />
            </div>
          ) : selected ? (
            <SideConversation
              key={selected.id}
              row={selected}
              topic={index.topics[selected.id]}
              pending={!!pending || !!group.deleting}
              apply={() => {
                if (!index.topics[selected.id]?.label) {
                  const active = client.session(selected.id)
                  const question = sideItems(
                    active,
                    client.state.forkOrigins[selected.id]?.boundaryTurnId,
                  ).find((i) => i.kind === "user")
                  const name =
                    (question && label(plain(question))) ||
                    topicName(selected, index, zh, group.rows.length - group.rows.indexOf(selected))
                  decisions.save((prev) => ({
                    ...prev,
                    topics: { ...prev.topics, [selected.id]: { ...prev.topics[selected.id], label: name } },
                  }))
                }
                decisions.open(selected, group.rows)
              }}
              sync={() => {
                try {
                  appendComposerDraft(selected.id, progress(session.items, zh))
                  focusInput(side.current)
                  toast.success(
                    zh ? "主会话最近进展已添加到侧聊草稿" : "Latest main chat context added to draft",
                  )
                } catch (e) {
                  toast.error(String(e))
                }
              }}
              visible={visible}
              host={host}
              zh={zh}
              pick={pick}
              hide={hide}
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
                    onClick={() => void load({ create: true })}
                  >
                    {zh ? "新建侧聊" : "New side chat"}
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

type SideLabelProps = { row: SideRow; topic?: Topic; index: number; zh: boolean }

function useSideName({ row, topic, index, zh }: SideLabelProps) {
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
  return row.storage === "temporary"
    ? (zh ? "临时 " : "Temp ") + index
    : topic?.label || question || title || row.title || (zh ? "侧聊 " : "Side ") + index
}

function SideLabel(props: SideLabelProps) {
  const name = useSideName(props)
  return <TabText row={props.row} name={name} />
}

function TabText({ row, name }: { row: SideRow; name: string }) {
  const color = useClient((s) => sideStatus([row], s.runStates))
  return (
    <>
      {color && <span aria-hidden="true" className={"size-1.5 shrink-0 rounded-full " + color} />}
      <span className="truncate" title={name}>
        {name}
      </span>
    </>
  )
}

function SideTab({
  selected,
  select,
  disabled,
  pending,
  remove,
  ...props
}: SideLabelProps & {
  selected: boolean
  select: () => void
  disabled: boolean
  pending: boolean
  remove: (name: string) => void
}) {
  const name = useSideName(props)
  const blocked = useClient((state) => busy(props.row.id, state))
  const action = props.zh ? "删除侧聊" : "Delete side chat"
  return (
    <div
      className={
        "group/tab flex h-7 max-w-44 shrink-0 items-center rounded-md pe-1 text-xs hover:bg-muted focus-within:bg-muted " +
        (selected ? "bg-muted text-blue-500" : "")
      }
    >
      <button
        type="button"
        disabled={disabled}
        aria-pressed={selected}
        onClick={select}
        className="flex h-full min-w-0 items-center gap-1 rounded-md ps-2 pe-1"
      >
        <TabText row={props.row} name={name} />
      </button>
      <button
        type="button"
        aria-label={action + " · " + name}
        title={action}
        disabled={disabled || pending || blocked}
        onClick={() => remove(name)}
        className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground opacity-0 group-hover/tab:opacity-100 group-focus-within/tab:opacity-100 enabled:hover:bg-destructive/10 enabled:hover:text-destructive disabled:cursor-not-allowed disabled:text-muted-foreground/40"
      >
        <Trash2 size={13} />
      </button>
    </div>
  )
}

function SideConversation({
  topic,
  apply,
  sync,
  pending,
  row,
  host,
  visible,
  pick,
  zh,
  hide,
}: {
  row: SideRow
  topic?: Topic
  apply: () => void
  sync: () => void
  pending: boolean
  host: ConversationHost
  visible: boolean
  pick: () => Promise<string[]>
  zh: boolean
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
  const items = sideItems(session, boundary)
  const displayed = { ...session, items }
  const delta = discussion(items, topic?.applied)
  const status = !topic?.applied
    ? zh
      ? "讨论中"
      : "Discussing"
    : delta.end === topic.applied
      ? zh
        ? "已应用"
        : "Applied"
      : zh
        ? "有新讨论"
        : "New discussion"
  const syncLabel = zh ? "引用主会话最近进展" : "Quote recent main chat progress"
  return (
    <ConversationView
      session={displayed}
      client={client}
      host={host}
      visible={visible}
      search={false}
      header={
        <div className="flex shrink-0 items-center px-3 py-1.5 text-xs text-muted-foreground">
          <span className="flex-1 truncate">{status}</span>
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
        <>
          <div className="flex shrink-0 items-center justify-end gap-1 px-3 py-1">
            <button
              type="button"
              className="inline-flex whitespace-nowrap text-xs text-muted-foreground py-1.5 items-center gap-1 rounded-md px-2 hover:bg-muted hover:text-foreground"
              onClick={sync}
              title={syncLabel}
              aria-label={syncLabel}
            >
              <RefreshCw size={13} />
              {zh ? "引用主聊进展" : "Quote progress"}
            </button>

            <button
              type="button"
              disabled={
                pending ||
                session.state !== "idle" ||
                !delta.ready ||
                !!session.error ||
                session.lastStopReason === "cancelled" ||
                session.restoring ||
                !session.attached
              }
              onClick={apply}
              className="flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-blue-500 hover:bg-blue-500/10 disabled:text-muted-foreground disabled:opacity-50"
            >
              <ArrowLeftToLine size={14} />
              {zh ? "应用到主会话" : "Apply to main chat"}
            </button>
          </div>
          <ChatComposer
            client={client}
            session={session}
            visible={visible}
            pickFilePaths={pick}
            allowDirectory
            shellCommands={false}
          />
        </>
      }
    />
  )
}
