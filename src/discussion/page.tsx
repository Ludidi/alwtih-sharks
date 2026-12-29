import { notifyCompletion } from "../layout/task-completion"
import { Control } from "./control"
import { useDiscussionPower } from "../workspace/awake"
import { RoleCenter } from "./center"
import { Transcript } from "./transcript"
import { openStore } from "../store"
import { ask } from "@tauri-apps/plugin-dialog"
import { reviewCount, modeLabel, tally } from "./modes"
import { priorContext, executionPrompt, type DiscussionDoc, type Exchange } from "./history"
import type { Role } from "./teams"
import { useStore } from "zustand"
import { openDesktopSettings } from "@alwith/module-desktop-shell/native"
import { useProviders } from "@alwith/module-chat/settings"
import { providers } from "../providers"
import { discussionModels } from "./models"
import { Topic } from "./topic"
import type { Attachment } from "./attachments"
import type { Session } from "@alwith/module-chat/client"
import { LoaderCircleIcon, PlayIcon, SquareIcon, PlusIcon, ArrowUpRightIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { client } from "../client"
import { choices, discuss, speaker, type Speech } from "./run"
import { initialLibrary, restoreLibrary, issue, type Library, type Copy } from "./teams"
import { Editor } from "./editor"

export function Discussion({
  execute,
  createSpeaker = speaker,
  session,
  active,
  account,
}: {
  createSpeaker?: typeof speaker
  execute: (prompt: string) => Promise<void>
  session: Session | null
  active: boolean
  account: string
}) {
  const { i18n, t } = useTranslation()
  const l: Copy = (cn, en) => (i18n.language.startsWith("zh") ? cn : en)
  const snapshot = useProviders(providers)
  const native = useStore(client.store, (state) => state.nativeModels)
  const models = discussionModels(
    [...native.map((m) => ({ id: m.id, name: m.label || m.id })), ...choices(session)],
    snapshot,
  )
  const [files, setFiles] = useState<Attachment[]>([])
  const [busy, setBusy] = useState(false)
  const ids = models.map((m) => m.id)
  const storageKey = "discussion.teams.v1." + account
  const [library, setLibrary] = useState<Library | null>(() => {
    try {
      return restoreLibrary(localStorage.getItem(storageKey))
    } catch {
      return null
    }
  })
  const current = library ?? initialLibrary(l, ids)
  const team = current.teams.find((t) => t.id === current.selected)!
  const [unsaved, setUnsaved] = useState(false)
  function save(next: Library) {
    setLibrary(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setUnsaved(false)
    } catch {
      setUnsaved(true)
    }
  }
  const [topic, setTopic] = useState("")
  const [tab, changeTab] = useState<"panel" | "history" | "roles">("panel")
  const [custom, setCustom] = useState<Role[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("roles." + storageKey) ?? "[]")
      return Array.isArray(saved) ? saved : []
    } catch {
      return []
    }
  })
  function saveCustom(roles: Role[]) {
    try {
      localStorage.setItem("roles." + storageKey, JSON.stringify(roles))
      setCustom(roles)
      toast.success(l("角色库已更新", "Library updated"))
    } catch {
      toast.error(l("角色库保存失败", "Could not save library"))
    }
  }
  const [doc, setDoc] = useState<DiscussionDoc | null>(null)
  const [history, setHistory] = useState<DiscussionDoc[]>([])
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(false)
  const [follow, setFollow] = useState("")
  const [target, setTarget] = useState("")
  const [sending, setSending] = useState(false)
  const [note, setNote] = useState("")
  const [paused, setPaused] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [queued, setQueued] = useState<string[]>([])
  const [running, setRunning] = useState(false)
  useDiscussionPower(running && !waiting)
  const controller = useRef<AbortController | null>(null)
  const gate = useRef<Control | null>(null)
  const prefix = "v1." + account + "."
  const store = () => openStore("discussion")
  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    if (tab !== "history" || !active) return
    let alive = true
    setLoading(true)
    store()
      .entries<DiscussionDoc>()
      .then(
        (rows) => {
          if (alive)
            setHistory(
              rows
                .filter(([key]) => key.startsWith(prefix))
                .map(([, v]) => v)
                .sort((a, b) => b.updated - a.updated),
            )
        },
        () => {
          if (alive) toast.error(l("历史加载失败", "Could not load history"))
        },
      )
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [tab, active, prefix])
  if (!active) return null
  const panel = doc?.team ?? team
  const roles = panel.roles.filter((r) => r.enabled)
  const recipient = roles.find((r) => r.id === target)
  const error =
    doc && recipient && !running
      ? ids.includes(recipient.model)
        ? ""
        : l("该角色的模型当前不可用", "This role’s model is unavailable")
      : issue(panel, ids, l)
  const calls = roles.length * (reviewCount(panel) + 1) + 1
  const latest = doc?.turns.at(-1)
  const final = latest?.entries.find((e) => e.phase === "final")
  const frozen = running || sending || busy
  function openDocument(value: DiscussionDoc | null) {
    setDoc(value)
    setTarget("")
    setFollow("")
    setNote("")
    changeTab("panel")
  }
  async function persist(value: DiscussionDoc) {
    try {
      await store().set(prefix + value.id, value)
    } catch {
      toast.error(l("讨论记录保存失败，请先复制结果", "History save failed. Copy your result."))
    }
  }
  async function start() {
    const input = (doc ? follow : topic).trim()
    const selected = doc ? target : ""
    if (!input || error || frozen || controller.current) return
    const c = new AbortController()
    controller.current = c
    const control = new Control(setWaiting, () => setQueued([]))
    gate.current = control
    const base: DiscussionDoc = doc ?? { id: crypto.randomUUID(), team, files, turns: [], updated: Date.now() }
    const turn: Exchange = { question: input, target: selected, entries: [], status: "running" }
    function snapshotDoc(): DiscussionDoc {
      return { ...base, updated: Date.now(), turns: [...base.turns, { ...turn }] }
    }
    setDoc(snapshotDoc())
    setRunning(true)
    setNote("")
    setFollow("")
    setTarget("")
    if (!doc) {
      save(current)
      setTopic("")
      setFiles([])
    }
    try {
      await persist(snapshotDoc())
      const report = (entry: Speech) => {
        const rows = turn.entries.slice()
        const idx = rows.findIndex((r) => r.key === entry.key)
        if (idx < 0) rows.push(entry)
        else rows[idx] = entry
        turn.entries = rows
        setDoc(snapshotDoc())
      }
      const success = await discuss(input, panel, c.signal, createSpeaker(client, c.signal, base.files), report, {
        control,
        target: selected,
        context: doc ? priorContext(doc) : undefined,
        saveRound: () => persist(snapshotDoc()),
      })
      turn.status = success ? "done" : "failed"
      if (success) notifyCompletion()
    } catch (e) {
      turn.status = c.signal.aborted ? "stopped" : "failed"
      if (!c.signal.aborted) setNote(String(e))
    } finally {
      turn.entries = turn.entries.map((e) =>
        e.answer || e.error ? e : { ...e, error: [e.partial, l("已停止", "Stopped")].filter(Boolean).join("\n") },
      )
      const result = snapshotDoc()
      setDoc(result)
      await persist(result)
      controller.current = null
      gate.current = null
      setRunning(false)
      setWaiting(false)
      setPaused(false)
      setQueued([])
    }
  }
  const canIntervene = running && !final && !latest?.target
  function intervene() {
    const control = gate.current
    if (!control || !canIntervene || !follow.trim()) return
    control.pending.push({ target, text: follow.trim() })
    setQueued((prev) => [
      ...prev,
      "@" + (roles.find((r) => r.id === target)?.name ?? l("全体", "All")) + " " + follow.trim(),
    ])
    setFollow("")
  }
  async function handoff() {
    if (!doc || sending || !latest || latest.handed) return
    setSending(true)
    try {
      await execute(executionPrompt(doc))
      const updated = { ...doc, turns: [...doc.turns.slice(0, -1), { ...latest, handed: true }] }
      setDoc(updated)
      await persist(updated)
    } catch (e) {
      toast.error(l("转交失败，请检查主聊天", "Check main chat for handoff failure") + " · " + String(e))
    } finally {
      setSending(false)
    }
  }
  return (
    <section aria-label={t("discussion")} className="min-h-0 flex-1 overflow-y-auto text-sm">
      <div className="mx-auto max-w-4xl px-6 py-7">
        <div className="flex items-center gap-1.5 flex-wrap mb-5">
          <h1 className="text-xl font-semibold me-3">{t("discussion")}</h1>
          {(["panel", "history", "roles"] as const).map((key, i) => (
            <Button
              key={key}
              size="sm"
              aria-pressed={tab === key}
              variant={tab === key ? "secondary" : "ghost"}
              disabled={frozen}
              onClick={() => changeTab(key)}
            >
              {[l("讨论室", "Room"), l("历史", "History"), l("角色中心", "Roles")][i]}
            </Button>
          ))}
          <Button
            size="sm"
            variant="ghost"
            className="ms-auto"
            onClick={() => void openDesktopSettings(t("settings")).catch((e) => toast.error(String(e)))}
          >
            {l("模型设置", "Models")}
          </Button>
          {doc && (
            <Button disabled={frozen} variant="outline" size="sm" onClick={() => openDocument(null)}>
              <PlusIcon />
              {l("新讨论", "New")}
            </Button>
          )}
        </div>
        {tab === "roles" ? (
          <RoleCenter
            team={team}
            models={models}
            custom={custom}
            save={saveCustom}
            l={l}
            add={(role) => {
              const next = { ...team, roles: [...team.roles, role] }
              save({ ...current, teams: current.teams.map((t) => (t === team ? next : t)) })
              openDocument(null)
            }}
          />
        ) : tab === "history" ? (
          <>
            <input
              className="mb-3 w-full rounded-lg border p-2"
              placeholder={l("搜索主题、讨论组或发言…", "Search topics, panels or replies…")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {loading
              ? l("加载中…", "Loading…")
              : !history.length
                ? l("暂无讨论记录", "No discussions yet")
                : history
                    .filter((item) =>
                      [
                        item.team.name,
                        ...item.turns.flatMap((t) => [
                          t.question,
                          ...t.entries.flatMap((e) => [e.answer, e.question]),
                        ]),
                      ]
                        .join(" ")
                        .toLowerCase()
                        .includes(search.toLowerCase()),
                    )
                    .map((item) => (
                      <div key={item.id} className="flex items-center gap-3 border-b py-3">
                        <button className="min-w-0 flex-1 text-start" onClick={() => openDocument(item)}>
                          <span className="block truncate font-medium">{item.turns[0].question}</span>
                          <span className="text-xs text-muted-foreground">
                            {item.team.name} · {modeLabel(item.team.mode ?? "roundtable", l)} · {item.turns.length}
                            {l(" 轮", " turns")} · {new Date(item.updated).toLocaleString()}
                          </span>
                        </button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={async () => {
                            if (
                              !(await ask(
                                l(
                                  "删除本地讨论记录及附件？原始聊天仍会保留。",
                                  "Remove this discussion and attachments? Original chats will remain.",
                                ),
                              ))
                            )
                              return
                            try {
                              await store().delete(prefix + item.id)
                              setHistory((prev) => prev.filter((d) => d.id !== item.id))
                              if (doc?.id === item.id) setDoc(null)
                            } catch {
                              toast.error(l("删除失败", "Delete failed"))
                            }
                          }}
                        >
                          {l("删除", "Delete")}
                        </Button>
                      </div>
                    ))}
          </>
        ) : !doc ? (
          <>
            <Topic {...{ topic, setTopic, files, setFiles, busy, setBusy, running, l }} />
            {snapshot && ["pending", "failed"].includes(snapshot.status) && (
              <p className="mb-3 text-xs text-muted-foreground">
                {l("第三方配置尚未生效，请在模型设置中检查连接。", "Check your provider settings.")}
              </p>
            )}
            <Editor
              key={team.id}
              library={current}
              models={models}
              team={team}
              save={save}
              saveRole={(r) => saveCustom([{ ...r, id: crypto.randomUUID() }, ...custom])}
              l={l}
            />
            <div className="flex items-center gap-3 mt-4">
              <div role="status" className="text-xs text-muted-foreground">
                {error ||
                  l(
                    roles.length + " 个角色 · 预计 " + calls + " 次模型调用",
                    roles.length + " roles · " + calls + " planned calls",
                  )}
              </div>
              <Button className="ms-auto" disabled={busy || !topic.trim() || !!error} onClick={() => void start()}>
                <PlayIcon />
                {l("开始讨论", "Start discussion")}
              </Button>
            </div>
            <p className="mt-3 text-xs leading-5 text-muted-foreground">
              {unsaved ? l("配置保存失败。", "Settings not saved. ") : ""}
              {l(
                "问题和附件会发给参与角色及汇总模型。角色使用独立只读聊天，互评时共享编号观点。记录和附件内容保存在本机。",
                "Questions and files are sent to all participants and the chair. Read-only chats share numbered replies. History and attachments stay on this device.",
              )}
            </p>
          </>
        ) : (
          <>
            <div className="border-y py-3 space-y-2">
              <details>
                <summary className="cursor-pointer font-medium">
                  {panel.name} · {modeLabel(panel.mode ?? "roundtable", l)} · {roles.length}
                  {l(" 位成员", " members")}
                </summary>
                {roles.map((r) => (
                  <p key={r.id} className="mt-2 text-xs">
                    {r.name} · {r.method} · {r.model}
                    <br />
                    {r.goal} {r.evidence} {r.challenge}
                  </p>
                ))}
                <p className="mt-2 text-xs">
                  {panel.chair} · {panel.brief}
                </p>
              </details>
              {doc.files.length > 0 && (
                <p className="text-xs text-muted-foreground wrap-anywhere">
                  {l("续聊会再次发送附件 · ", "Files included on continuation · ") +
                    doc.files.map((f) => f.name).join(", ")}
                </p>
              )}
            </div>
            <div className="my-4 space-y-3">
              {running && (
                <div className="flex items-center gap-2">
                  <LoaderCircleIcon className="size-4 animate-spin" />
                  <span role="status">
                    {waiting
                      ? l("已暂停", "Paused")
                      : paused
                        ? l("本轮结束后暂停", "Pausing after round")
                        : final
                          ? l("汇总中", "Summarizing")
                          : l("发言中", "Responding")}
                  </span>
                  {canIntervene && (
                    <Button
                      className="ms-auto"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const g = gate.current
                        if (!g) return
                        if (paused) g.resume()
                        else g.paused = true
                        setPaused(!paused)
                      }}
                    >
                      {paused ? l("继续", "Resume") : l("暂停", "Pause")}
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => controller.current?.abort()}>
                    <SquareIcon />
                    {l("停止", "Stop")}
                  </Button>
                </div>
              )}
              {(!running || canIntervene) && (
                <>
                  <div className="flex items-center gap-2 flex-wrap">
                    <select
                      aria-label={l("追问对象", "Recipient")}
                      value={target}
                      className="max-w-44 rounded-lg border bg-background p-2"
                      onChange={(e) => setTarget(e.target.value)}
                    >
                      <option value="">@{l("全体", "Everyone")}</option>
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          @{r.name}
                        </option>
                      ))}
                    </select>
                    <input
                      className="flex-1 min-w-36 border rounded-lg p-2"
                      value={follow}
                      placeholder={
                        running
                          ? l("补充信息或纠正方向…", "Add a correction…")
                          : l("继续讨论，或选择 @角色 单独追问…", "Continue or ask one role…")
                      }
                      onChange={(e) => {
                        const text = e.target.value
                        const match = roles.find(
                          (r) => text.startsWith("@" + r.name + " ") || text.startsWith("@" + r.name + "："),
                        )
                        if (match) {
                          setTarget(match.id)
                          setFollow(text.slice(match.name.length + 2))
                        } else setFollow(text)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                          if (running) intervene()
                          else void start()
                        }
                      }}
                    />
                    <Button
                      size="sm"
                      disabled={!follow.trim() || !!error || sending}
                      onClick={() => (running ? intervene() : void start())}
                    >
                      {running
                        ? l("加入追问", "Queue")
                        : target
                          ? l("单独追问", "Ask role")
                          : l("继续讨论", "Continue")}
                    </Button>
                  </div>
                  {running && (
                    <p className="text-xs text-muted-foreground">
                      {l(
                        "追问在当前轮结束或恢复后发送，回答会交给主持人。",
                        "Queued questions run between rounds or after resume and reach the chair.",
                      )}
                    </p>
                  )}
                  {queued.map((q, i) => (
                    <p className="text-xs wrap-anywhere" key={i}>
                      {l("待发送 · ", "Queued · ")}
                      {q}
                    </p>
                  ))}
                </>
              )}
              {note || error ? <p role="alert">{note || error}</p> : null}
              {latest?.status === "done" && final?.answer && (
                <div className="flex items-center flex-wrap gap-2">
                  <Button size="sm" disabled={frozen || latest.handed} onClick={() => void handoff()}>
                    <ArrowUpRightIcon />
                    {latest.handed ? l("已转交", "Sent") : l("转交主聊天执行", "Execute in chat")}
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    {l(
                      "在新聊天中发送问题、补充和结论，不附带文件。",
                      "Sends questions and conclusion to a new chat without files.",
                    )}
                  </span>
                </div>
              )}
            </div>
            {[...doc.turns].reverse().map((turn, i) => (
              <article className="border-t mt-5 pt-4" key={doc.turns.length - i}>
                <h2 className="font-semibold wrap-anywhere">
                  {turn.target && "@" + roles.find((r) => r.id === turn.target)?.name + " "}
                  {turn.question}
                </h2>
                {turn.status === "failed" && (
                  <p className="text-destructive">
                    {l("本次未完成，请查看角色反馈。", "Incomplete. Check role feedback.")}
                  </p>
                )}
                {(turn.status === "stopped" || (turn.status === "running" && (!running || i > 0))) && (
                  <p>{l("已中断", "Interrupted")}</p>
                )}
                {panel.mode === "vote" && turn.entries.some((e) => e.phase === "final") && (
                  <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-xs">
                    {l("有效票", "Votes")} ·{" "}
                    {Object.entries(tally(turn.entries).votes)
                      .map(([k, n]) => k + " × " + n)
                      .join("　")}
                    　{l("无效票", "Invalid")} × {tally(turn.entries).invalid}
                  </p>
                )}
                <Transcript entries={turn.entries} l={l} />
              </article>
            ))}
          </>
        )}
      </div>
    </section>
  )
}
