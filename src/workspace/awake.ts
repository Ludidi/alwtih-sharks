import { notifyCompletion } from "../layout/task-completion"
import { useEffect } from "react"
import { invoke } from "@tauri-apps/api/core"
import type { TerminalSnapshot } from "@alwith/module-terminal"
import { terminalClient } from "@alwith/module-terminal/tauri"
import { client } from "../client"
import { updateTerminal } from "../layout/lock-state"
import { cliActivity } from "./codex-cli"
import { awakeKey, createTaskPower, hasRuntimeWork } from "./task-power"
import { report } from "./shared"

const power = createTaskPower((active) => invoke<void>("set_task_awake", { active }), report)

export function useDiscussionPower(running: boolean) {
  useEffect(() => {
    void power.task("discussion", running)
    return () => {
      void power.task("discussion", false)
    }
  }, [running])
}

export function useTaskPower(view: TerminalSnapshot | undefined, id: string | undefined) {
  useEffect(() => {
    const sync = () => void power.enable(localStorage.getItem(awakeKey) !== "false")
    const release = () => void power.enable(false)
    const runtime = () =>
      void power.task(
        "runtime",
        client.state.connection === "ready" && hasRuntimeWork(client.state.runStates),
      )
    const off = client.store.subscribe((next, prev) => {
      if (next.connection !== prev.connection || next.runStates !== prev.runStates) runtime()
    })
    runtime()
    sync()
    window.addEventListener("storage", sync)
    window.addEventListener("pagehide", release)
    window.addEventListener("pageshow", sync)
    return () => {
      off()
      window.removeEventListener("storage", sync)
      window.removeEventListener("pagehide", release)
      window.removeEventListener("pageshow", sync)
      release()
    }
  }, [])
  useEffect(() => {
    if (!view || !id) return
    let disposed = false
    let working = false
    let pending = false
    const receive = (snapshot: TerminalSnapshot) => {
      if (disposed) return
      const signal = cliActivity(snapshot)
      if (signal === undefined) return
      if (signal === "idle" && pending) notifyCompletion()
      if (signal !== "requires_action") pending = signal === "running"
      updateTerminal(id, signal)
      const next = signal === "running"
      if (next === working) return
      working = next
      void power.task("term", working)
    }
    receive(view)
    const off = terminalClient.subscribe(view.sessionId, view.terminalId, receive, (error) => {
      if (disposed) return
      pending = false
      updateTerminal(id, null)
      void power.task("term", false)
      report(error)
    })
    return () => {
      disposed = true
      off()
      updateTerminal(id, null)
      void power.task("term", false)
    }
  }, [view, id])
}
