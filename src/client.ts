import { completedTurns, notifyCompletion } from "./layout/task-completion"
import { DidiClient } from "./side-chat/client"
import { observeRunStates } from "@alwith/api"
// The app-wide Codex client and its React bindings. Everything about holding the agent, routing
// updates by session, replaying on open, prompting with a receipt and answering permissions lives in
// `@alwith/module-chat/client`; API supplies Runtime transport and state observation.
import type { Session } from "@alwith/module-chat/client";
import { type CodexClientState } from "@alwith/module-chat/client"
import { createStore } from "@alwith/api/client"
import { sessionNavigationStore, type SessionListClient } from "@alwith/module-chat/session-list"
import { launchActivity } from "./layout/activity-order"
import { useStore } from "zustand"

import app from "../alwith.app.json"
import { CODEX_AGENT_ID, runtimePort } from "./runtime"

export const client = new DidiClient(() => Promise.resolve(runtimePort()), {
  agentId: CODEX_AGENT_ID,
  sessionContext: async () => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return {}
    const { deviceSessionContext } = await import("@alwith/module-device/tauri")
    return deviceSessionContext()
  },
  revokeSessionAccess: async id => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return
    const { commands } = await import("@alwith/module-device/commands")
    await commands.stopSession(id)
  },
  launch: { engine: "codex" },
  info: { name: app.name, version: app.version }
})

export function useClient<T>(selector: (state: CodexClientState) => T): T {
  return useStore(client.store, selector)
}

export function useSession(id: string | null): Session | null {
  return useStore(client.store, (state) => (id === null ? null : (state.sessions[id] ?? null)))
}

let activity: readonly string[] = []
let stopWatching: (() => void) | undefined

// SessionRow reads runStates directly, independently of the Activity tab's order.
// Project only this launch's statuses into the sidebar. The conversation, task
// controls and Runtime still use the complete client state.
const sidebarStore = createStore<CodexClientState>({ ...client.state, runStates: {} })
client.store.subscribe((state, previous) => {
  let runStates = sidebarStore.getState().runStates
  if (state.runStates !== previous.runStates) {
    runStates = Object.fromEntries(
      activity.filter(id => state.runStates[id]).map(id => [id, state.runStates[id]])
    )
  }
  sidebarStore.setState({ ...state, runStates }, true)
})

export const sidebarClient: SessionListClient = {
  store: sidebarStore,
  get state() { return sidebarStore.getState() },
  listSessions: options => client.listSessions(options),
  listArchived: options => client.listArchived(options),
  renameSession: (id, name) => client.renameSession(id, name),
  fork: (id, cwd) => client.fork(id, cwd),
  archive: id => client.archive(id),
  unarchive: id => client.unarchive(id),
  delete: id => client.delete(id),
  stopSession: id => client.stopSession(id),
  activityReply: id => client.activityReply(id),
  projectPath: cwd => client.projectPath(cwd),
}

/** Mirrors the Runtime's run states into the client store for the lifetime of the app. */
export async function watchRunStates(): Promise<() => void> {
  const port = runtimePort()
  stopWatching?.()
  const navigation = sessionNavigationStore(sidebarClient)
  const watcher = observeRunStates(port, (sessions, source) => {
    activity = launchActivity(activity, sessions.filter(s => !client.sideRows.has(s.sessionId) && !client.letterSessions.has(s.sessionId)), performance.timeOrigin)
    const completed = source === "event" ? completedTurns(client.state.runStates, sessions, performance.timeOrigin) : 0
    client.applyRunStates(sessions, source)
    notifyCompletion(completed)
    // Keep the list, keyboard shortcuts and notification dot on the same order.
    if (navigation.get().activityOrder !== activity) navigation.set({ activityOrder: activity })
  })
  stopWatching = watcher.dispose
  await watcher.ready
  return watcher.dispose
}
