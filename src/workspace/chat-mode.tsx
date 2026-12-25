import { useEffect, useRef, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { platform } from "@tauri-apps/plugin-os"
import type { TerminalSnapshot } from "@alwith/module-terminal"
import { terminalClient as pty } from "@alwith/module-terminal/tauri"
import { drafts, importDraft } from "@alwith/module-chat/conversation"
import type { Session } from "@alwith/module-chat/client"
import { client } from "../client"
import { collections } from "../collections"
import {
  cliPrefix,
  codexLaunch,
  exitThread,
  emptyCliExit,
  finishCli,
  finished,
  waitForCli,
  modeKey,
  preferredMode,
  defaultModeKey,
} from "./codex-cli"
import { preferences } from "./terminal"
import { releaseComposerFocus } from "./defaults"
import { report } from "./shared"

type Active = { id: string; draft: boolean; view: TerminalSnapshot }

async function adoptDraft(from: string, id: string) {
  const input = drafts.get(from)
  if (input) importDraft(id, input)
  await preferences.adopt(from, id).catch(report)
  for (const group of Object.values(collections.getState().collections)) {
    if (group.sessionIds.includes(from))
      await collections
        .dispatch([
          { type: "add", collectionId: group.id, sessionId: id },
          { type: "remove", collectionId: group.id, sessionId: from },
        ])
        .catch(report)
  }
  if (client.state.draftSessions[from] === "main") await client.discardDraft("main")
}

export function useChatMode(
  session: Session | null,
  visible: boolean,
  show: (id: string) => void,
  adoptLayout: (id: string) => void,
  zh: boolean,
) {
  const [active, setActive] = useState<Active | null>(null)
  const [pending, setPending] = useState(false)
  const [switching, setSwitching] = useState(false)
  const locked = useRef(false)
  const restored = useRef<string | null>(null)
  const [fallback, setFallback] = useState(() => localStorage.getItem(defaultModeKey))
  useEffect(() => {
    function change(e: StorageEvent) {
      if (e.key === defaultModeKey) {
        restored.current = null
        setFallback(e.newValue)
      }
    }
    window.addEventListener("storage", change)
    return () => window.removeEventListener("storage", change)
  }, [])
  const id = session?.id
  const canStart =
    session?.state === "idle" &&
    !session.restoring &&
    session.attached &&
    !session.readOnly &&
    !session.subagent
  async function exclusive<T>(operation: () => Promise<T>, switchingMode = true) {
    if (locked.current) throw Error(zh ? "正在切换会话模式" : "Switching modes")
    locked.current = true
    setPending(true)
    setSwitching(switchingMode)
    try {
      return await operation()
    } finally {
      locked.current = false
      setPending(false)
      setSwitching(false)
    }
  }

  async function start(manual = true) {
    if (!session || active || !canStart) return
    const { id, cwd } = session
    const draft = !!client.state.drafts[id]
    releaseComposerFocus()
    await exclusive(async () => {
      const path = await invoke<string>("codex_terminal_path")
      const launch = codexLaunch(path, id, cwd, draft, platform() === "windows")
      const terminals = (await pty.list(launch.sessionId)).filter((s) => s.terminalId.startsWith(cliPrefix))
      for (const stale of terminals.filter(finished)) await pty.close(stale)
      const existing = terminals.find((s) => !finished(s))
      const live = client.state.sessions[id]
      if (
        !live?.attached ||
        live.state !== "idle" ||
        live.restoring ||
        live.readOnly ||
        !!client.state.drafts[id] !== draft ||
        client.state.actions.some((a) => a.sessionId === id)
      )
        throw Error(zh ? "请等待当前任务结束" : "Wait for the current task to finish")
      // An empty draft is a placeholder only. stopSession would delete it;
      // the CLI creates a distinct thread on its first turn.
      if (!draft) await client.stopSession(id)
      let started: TerminalSnapshot | undefined
      try {
        started = existing ?? (await pty.start(launch, true))
        const view = await waitForCli(pty, started, zh)
        await pty.activate(view.sessionId, view.terminalId)
        setActive({ id, draft, view })
      } catch (error) {
        if (started && !existing) await pty.close(started)
        if (
          !draft &&
          (!existing || finished((await pty.snapshot(existing.sessionId, existing.terminalId)) ?? existing))
        )
          await client.open(id, cwd)
        throw error
      }
      if (manual) localStorage.setItem(modeKey(id), "term")
    })
  }

  async function leave(remember: boolean) {
    if (!active) return
    const { id, draft, view } = active
    const done = await finishCli(pty, view, zh)
    let target = id
    if (draft) {
      const thread = exitThread(done)
      const saved = thread?.saved
      if (saved) await client.listSessions({ reset: true })
      const row = saved ? await client.readSessionSummary(thread.id) : null
      // The CLI also prints an ID for empty sessions. They have no history
      // and must return to the original, still usable Chat draft.
      if (row && row.cwd === view.cwd) {
        target = row.sessionId
        await client.open(target, row.cwd)
        adoptLayout(target)
        await adoptDraft(id, target)
      } else if ((!thread && !emptyCliExit(done)) || saved) {
        report(
          zh ? "无法确认新会话，请从历史记录打开。" : "Could not verify this thread. Open it from history.",
        )
      }
    } else {
      await client.open(id, view.cwd)
    }
    await pty.close(done).catch(report)
    if (target !== id) await pty.adoptSession(view.sessionId, "didi-cli-" + target).catch(report)
    setActive(null)
    if (remember && draft && target === id) localStorage.removeItem(modeKey(id))
    else if (!remember) localStorage.setItem(modeKey(target), "chat")
    else if (target !== id && localStorage.getItem(modeKey(id)) === "term")
      localStorage.setItem(modeKey(target), "term")
    if (target !== id) localStorage.removeItem(modeKey(id))
    restored.current = target
    if (target !== id) show(target)
  }

  // Serialize sidebar navigation with the handoff so discarding a draft
  // never leaves its CLI running in an inaccessible pane.
  const latestLeave = useRef(leave)
  const hasTerm = useRef(false)
  hasTerm.current = !!active
  latestLeave.current = leave
  function navigate<T>(operation: () => Promise<T>) {
    return exclusive(async () => {
      await latestLeave.current(true)
      return operation()
    }, hasTerm.current)
  }

  useEffect(() => {
    if (!id || !visible || pending || restored.current === id || (!active && !canStart)) return
    const mode = preferredMode(localStorage.getItem(modeKey(id)), fallback)
    restored.current = id
    if (mode === "term" && !active) void start(false).catch(report)
    if (mode === "chat" && active) void exclusive(() => leave(true)).catch(report)
  }, [id, visible, pending, active, canStart, fallback])

  const toggle = session && (
    <div
      role="group"
      aria-label={zh ? "会话模式" : "Conversation mode"}
      className="inline-flex shrink-0 rounded-lg bg-muted p-0.5 text-xs"
    >
      {["Chat", "Term"].map((label, index) => {
        const term = index === 1
        const selected = term === !!active
        return (
          <button
            type="button"
            key={label}
            aria-pressed={selected}
            disabled={pending || (!selected && term && !canStart)}
            title={term ? "Codex CLI · " + session.cwd : label}
            className="rounded-md px-2 py-1 font-medium text-muted-foreground hover:text-foreground aria-pressed:bg-background aria-pressed:text-blue-500 aria-pressed:shadow-xs disabled:opacity-50"
            onClick={() => {
              if (!selected) void (term ? start() : exclusive(() => leave(false))).catch(report)
            }}
          >
            {label}
          </button>
        )
      })}
    </div>
  )
  return {
    active,
    pending,
    switching,
    toggle,
    navigate,
    close: () => exclusive(() => leave(false)),
    beforeClose: active || pending ? () => exclusive(() => leave(true)) : undefined,
  }
}
