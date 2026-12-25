import { openUrl } from "@tauri-apps/plugin-opener"
import { errorMessage } from "./error-message"
import { X } from "lucide-react"
import { PanelSize } from "./workspace/panel-size"
import { sessionNavigation, type OpenIntent, type Panel } from "./workspace/layout"
import { webAddress } from "./workspace/browser-state"
import { BrowserPanel } from "./workspace/browser"
import { DeviceWorkspace, useDeviceReveal } from "./workspace/device"
import { screenProps, WorkspaceOverlays } from "./workspace/screens"
import { useSideChats } from "./side-chat/panel"
import { screenLocked } from "./layout/screen-lock"
import { useWorkspaceShutdown } from "./workspace/files"
import { useTaskPower } from "./workspace/awake"
import { type DesktopScreen, DesktopHeader, useDesktopZoom, ZoomFeedback } from "@alwith/module-desktop-shell/react"
import { modeKey } from "./workspace/codex-cli"
import { useChatMode } from "./workspace/chat-mode"
import { ModeLoading, TerminalPanel } from "./workspace/terminal"
import { RetainedTool, Workbench, WorkspaceTools, WorkspaceNavigation, useWorkbench } from "./workspace/pane"
import { Lounge } from "./layout/lounge"
import {initializeVibemonMain, updateMainVibemonSurface, requestVibemon} from "./auth/vibemon"
import { openDesktopSettings } from "@alwith/module-desktop-shell/native"
import app from "../alwith.app.json"
import { onDesktopMenu, onDesktopNewChat } from "@alwith/module-desktop-shell/native"
import { ActionCard, ConnectionNotice, ConversationProvider, ConversationView, DraftProjectPicker, drafts, importDraft, ElicitationForm, isFormAction } from "@alwith/module-chat/conversation"
import { ChatComposer } from "./chat-composer"
import { applyProvidersWhenIdle, codexSettingsBridge, serveSettingsBridge } from "@alwith/module-chat/settings"
import { emitTo, listen } from "@tauri-apps/api/event"
import { open as openFileDialog } from "@tauri-apps/plugin-dialog"
import { CollectionHostProvider, CollectionProvider } from "@alwith/module-chat/collections"
import { type SessionSummary, SessionListProvider } from "@alwith/module-chat/session-list"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { useTranslation } from "react-i18next"

import { useChatHost } from "./chat-host"
import { client, sidebarClient, useClient, useSession, watchRunStates } from "./client"
import { collections } from "./collections"
import { providers } from "./providers"
import { usePlatformAuth } from "./auth/store"
import { readMenuOrder } from "./layout/subscription-pages"
import { LeadingScreen, type LeadingPage } from "./layout/leading"
import { Navigation } from "./layout/navigation"
import { Shell } from "./layout/shell"
import { ChatPresence } from "./layout/chat-presence"

/** Attachments are picked as native paths, so local files reach Codex without being copied through the webview, as in U. */
const pickFilePaths = async (): Promise<string[]> => (await openFileDialog({ multiple: true })) ?? []

/** The session shown when the webview comes back; the Runtime keeps it alive across reloads. */
const SESSION_KEY = `${app.identifier}.session`

if (typeof window !== "undefined") {
  window.addEventListener("error", (event) => console.error("[window error]", event.message, event.error?.stack))
  window.addEventListener("unhandledrejection", (event) =>
    console.error("[unhandled rejection]", (event.reason as Error)?.message, (event.reason as Error)?.stack)
  )
}

// Connect once per webview (StrictMode runs effects twice; the client itself is idempotent): hold
// the agent, list what Codex has, then show the remembered session or start a new one.
let booting: Promise<string> | null = null
function boot(): Promise<string> {
  booting ??= (async () => {
    await client.connect()
    // Saved provider keys reach Codex before any model choice is restored; a failure shows in Settings, nothing repeats.
    await applyProvidersWhenIdle(providers).catch((error: unknown) => console.warn("provider application failed", error))
    void watchRunStates().catch((error: unknown) => console.warn("run states unavailable", error))
    await client.listSessions().catch((error: unknown) => console.warn("session list unavailable", error))
    const remembered = sessionStorage.getItem(SESSION_KEY)
    const row = remembered ? client.state.sessionList.find((item) => item.sessionId === remembered) : undefined
    const running = remembered ? client.state.runStates[remembered] : undefined
    // A remembered draft never carried a message: it cannot be reopened, so it goes and a new one starts.
    if (remembered && running?.reusableDraft) {
      await client.delete(remembered).catch((error: unknown) => console.warn("discarding the remembered draft failed", error))
    } else if (remembered && (row?.cwd ?? running?.cwd)) {
      try {
        await client.open(remembered, row?.cwd ?? running!.cwd)
        return remembered
      } catch (error) {
        console.warn("reopening the remembered session failed, starting a new one", error)
      }
    }
    return client.prepareDraft("main", undefined)
  })().catch((error: unknown) => {
    booting = null
    throw error
  })
  return booting
}
/** After a failed or dropped connection: connect again and show the remembered or a new session. */
function reboot(): Promise<string> {
  booting = null
  return boot()
}

export function App() {
  const { t, i18n } = useTranslation()
  const connection = useClient((state) => state.connection)
  // The page zoom (View → Zoom In / Zoom Out / Actual Size) reaches the shell for its native-sized chrome.
  const { level: zoom } = useDesktopZoom()
  const connectionError = useClient((state) => state.connectionError)
  const [screen, setScreen] = useState<DesktopScreen>("main")
  const [region, setRegion] = useState("chat")
  const account = usePlatformAuth(state => state.user?.user_uuid)
  const [leadingPage, setLeadingPage] = useState<LeadingPage>(() => readMenuOrder(account)[0])
  const [vibemonReady, setVibemonReady] = useState(false)
  const [chatRequest, setChatRequest] = useState({ seq: 0, target: null as Panel | null })
  const [chatVisible, setChatVisible] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const session = useSession(selected)
  const workbench = useWorkbench(session?.id ?? null,screen==="main")
  // Only explicit chat navigation opens a missing panel. Startup and project
  // changes respect layouts without Chat, even after an earlier chat request.
  const handledChat = useRef(0)
  useLayoutEffect(() => {
    if (!session || handledChat.current === chatRequest.seq) return
    handledChat.current = chatRequest.seq
    if (chatRequest.target === "chat" && !workbench.visible("chat")) workbench.reveal("chat")
  }, [chatRequest, session, workbench])
  // Requests outside any conversation (a provider sign-in elicitation) render as cards above the chat, as in U.
  useDeviceReveal(session?.id, workbench)
  const globalActions = useClient(useShallow((state) => state.actions.filter((action) => action.sessionId === null)))
  const globalForms = globalActions.filter(isFormAction)
  const globalInlineActions = globalActions.filter((action) => !globalForms.some((form) => form.id === action.id))

  function switchScreen(next: DesktopScreen, page?: LeadingPage) {
    if (next === "leading") setLeadingPage(page ?? readMenuOrder(account)[0])
    setScreen(next)
  }

  // Retain the last mounted workspace while the runtime retires the previous draft.
  const currentWorkspace = useRef<{
    cwd: string
    layout: typeof workbench.layout
    region: string
    adopt: typeof workbench.adoptLayout
  } | null>(null)
  useLayoutEffect(() => {
    if (session) currentWorkspace.current = {
      cwd: session.cwd, layout: workbench.layout, region, adopt: workbench.adoptLayout,
    }
  })

  const show = useCallback((id: string, intent: OpenIntent = "chat") => {
    const current = currentWorkspace.current
    const { layout, target } = sessionNavigation(intent, current, client.state.sessions[id]?.cwd)
    if (layout) current?.adopt(id, layout)
    sessionStorage.setItem(SESSION_KEY, id)
    setSelected(id)
    setScreen("main")
    setChatRequest(value => ({ seq: value.seq + 1, target }))
    setError(null)
  }, [])
  const mode = useChatMode(session, chatVisible, show, workbench.adoptLayout, workbench.zh)
  useTaskPower(mode.active?.view, mode.active?.id)
  useWorkspaceShutdown(mode.beforeClose)
  const report = (caught: unknown) => setError(errorMessage(caught, workbench.zh ? "zh" : "en"))

  useEffect(() => {
    let cancelled = false
    boot().then(
      (id) => {
        if (!cancelled) show(id, "startup")
      },
      (caught: unknown) => {
        console.error("connect failed", caught)
        report(caught)
      }
    )
    return () => {
      cancelled = true
    }
  }, [show])

  useEffect(() => {
    let active = true
    const onOpen = (event: Event) => {
      if (screenLocked()) return
      const id = (event as CustomEvent<string | null>).detail
      if (id === null) void newChat()
      else {
        const row = client.state.sessionList.find(row => row.sessionId === id)
        if (row) void select(row)
        else if (client.state.sessions[id]) void mode.navigate(async () => show(id, "history")).catch(report)
        else report(new Error("Conversation unavailable"))
      }
    }
    const onError = (event: Event) => report((event as CustomEvent).detail)
    window.addEventListener("vibemon:open-chat", onOpen)
    window.addEventListener("vibemon:error", onError)
    void initializeVibemonMain().then(() => { if (active) setVibemonReady(true) }).catch(report)
    return () => { active = false; window.removeEventListener("vibemon:open-chat", onOpen); window.removeEventListener("vibemon:error", onError) }
  }, [show])
  useEffect(() => {
    if (vibemonReady) void updateMainVibemonSurface(selected, chatVisible).catch(report)
  }, [vibemonReady, selected, chatVisible])

  // The settings window shows the Codex account and signs in or out through this window's connection.
  useEffect(() => serveSettingsBridge(codexSettingsBridge(client), { listen, emitTo }), [])

  // A new chat is a draft until its first message, as in U: it runs in the Runtime's quick-chat
  // directory or the chosen project, and an empty draft is discarded when another replaces it.
  async function newChat(cwd?: string, collectionId?: string) {
    await mode.navigate(async () => {
      await client.discardDraft("main")
      const id = await client.prepareDraft("main", cwd)
      show(id)
      // Started from a 收藏 group: the draft joins it right away, as in U.
      if (collectionId !== undefined) await collections.dispatch({ type: "add", collectionId, sessionId: id })
    }).catch(report)
  }

  async function sendToMainChat(text: string) {
    const id = await mode.navigate(async () => {
      const next = await client.createQuickChat()
      show(next)
      return next
    })
    await client.prompt(id, [{type: "text", text}])
  }

  const draft = useClient((state) => (selected !== null ? state.drafts[selected] === true : false))
  async function changeProject(cwd: string | null) {
    const previous = selected
    await mode.navigate(async () => {
      // The shared owner prepares the replacement before retiring the previous draft.
      // A failed project change must leave its input and current session intact.
      const next = await client.prepareDraft("main", cwd ?? undefined)
      if (mode.active?.draft) localStorage.setItem(modeKey(next), "term")
      if (draft && previous !== null && previous !== next) {
        const input = drafts.get(previous)
        if (input) importDraft(next, input)
      }
      show(next, "project")
    }).catch(report)
  }

  // The native menu owns the shortcuts (New Chat ⌘N, Preferences ⌘,); the page answers its actions.
  useEffect(() => {
    let disposed = false
    const stops: (() => void)[] = []
    const subscribe = (listen: Promise<() => void>) =>
      listen.then((unlisten) => {
        if (disposed) unlisten()
        else stops.push(unlisten)
      }).catch(report)
    void subscribe(onDesktopNewChat(() => { if (!screenLocked()) void newChat() }))
    void subscribe(onDesktopMenu("settings", () => { if (!screenLocked()) void openDesktopSettings(t("settings")).catch(report) }))
    return () => { disposed = true; for (const stop of stops) stop() }
  }, [show])

  async function select(row: SessionSummary) {
    // Re-selecting the open conversation only changes the visible Atlas page.
    // In Term mode a full handoff here would close the currently attached CLI.
    if (session?.id === row.sessionId) {
      show(row.sessionId, "history")
      return
    }
    await mode.navigate(async () => {
      if (client.state.draftSessions[row.sessionId] !== "main") await client.discardDraft("main")
      await client.open(row.sessionId, row.cwd)
      show(row.sessionId, "history")
    }).catch(report)
  }

  const openRelatedSession = useCallback((id: string) => {
    const known = client.state.sessionList.find(row => row.sessionId === id)
    void mode.navigate(async () => {
      const row = known ?? await client.readSessionSummary(id)
      if (!row) throw new Error("Conversation unavailable")
      await client.open(row.sessionId, row.cwd)
      show(row.sessionId, "history")
    }).catch(report)
  }, [show])
  const [pageRequest, setPageRequest] = useState<{session: string; url: string} | null>(null)
  const revealPage = useRef(workbench.reveal)
  revealPage.current = workbench.reveal
  const openPage = useCallback((url: string) => {
    if (!session || !/^https?:\/\//i.test(url)) {
      void openUrl(url).catch(report)
      return
    }
    try {
      setPageRequest({session: session.id, url: webAddress(url, i18n.language.startsWith("zh"))})
      revealPage.current("browser")
    } catch (error) { report(error) }
  }, [session?.id, i18n.language])
  const host = useChatHost(setError, openRelatedSession, openPage)

  const side = useSideChats(session, chatVisible, !!mode.active || mode.switching)
  const status = connection === "ready" ? null : connection === "connecting" ? t("connecting") : connection
  const hideChat = workbench.zh ? "隐藏聊天框" : "Hide chat"
  const header = (
    <DesktopHeader title={session ? (session.title ?? t("untitled")) : null} status={status} error={error ?? connectionError}>
      {side.trigger}{mode.toggle}
      <PanelSize panel="chat" w={workbench} />
      {workbench.layout.panes.length > 1 && (
        <button type="button" title={hideChat} aria-label={hideChat}
          className="alwith-tab-action grid shrink-0 place-items-center" onClick={() => workbench.close("chat")}>
          <X size={16} />
        </button>
      )}
    </DesktopHeader>
  )

  return (
    <SessionListProvider host={host} client={sidebarClient}>
      <CollectionHostProvider host={{ emojibaseUrl: "/emojibase" }}>
      <CollectionProvider store={collections}>
      <Shell
        overlays={<WorkspaceOverlays w={workbench} />}
        toolbar={<WorkspaceTools workbench={workbench} enabled={!!session} openProject={changeProject} />}
        leading={<LeadingScreen session={session} analyze={sendToMainChat} page={leadingPage} onPageChange={setLeadingPage} vibemonReady={vibemonReady} cwd={session?.cwd ?? null} />}
        navigation={<Navigation selectedId={selected} screen={screen} onOpenMenu={() => switchScreen("leading")} onSwitchScreen={() => switchScreen("main")} onNew={() => void newChat()} onNewInCollection={(collectionId) => void newChat(undefined, collectionId)} onSelect={(row) => void select(row)} onSettings={() => { void openDesktopSettings(t("settings")).catch(report) }} onShowVibemon={() => { void requestVibemon("open-vibemon").then(result => { if (result === "unavailable") { setLeadingPage("vibemon"); setScreen("leading") } }).catch(report) }} vibemonReady={vibemonReady} />}
        panes={[
          {
            id: "chat",
            ...screenProps(workbench, "chat"),
            hidden: !workbench.visible("chat"),
            title: t("chat"),
            children: (
              <div className="main-chat-surface flex min-h-0 flex-1 flex-col">
              <WorkspaceNavigation workbench={workbench} />
              <ChatPresence initialPanel={chatRequest.target ?? workbench.initialPanel} request={session && (chatRequest.target !== "chat" || workbench.visible("chat")) ? chatRequest.seq : 0} main={screen === "main" && workbench.visible("chat")} onVisible={setChatVisible} />
              <ConversationProvider host={host} client={client}>
                <ConnectionNotice connection={connection} error={connectionError} onReconnect={() => { mode.navigate(async () => show(await reboot())).catch(report) }} />
                {globalInlineActions.length > 0 && (
                  <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 pt-12">
                    {globalInlineActions.map((action) => <ActionCard key={action.id} action={action} />)}
                  </div>
                )}
                {globalForms[0] !== undefined && <ElicitationForm action={globalForms[0]} total={globalForms.length} />}
              </ConversationProvider>
              <div className="didi-conversation">
              <div className="relative flex min-h-0 min-w-0 flex-1 flex-col" ref={side.main} onKeyDownCapture={side.onKeyDownCapture} onContextMenuCapture={side.selection}>
              {side.menu}
              {mode.switching ? (
                <>
                  {header}
                  <ModeLoading zh={workbench.zh} />
                </>
              ) : mode.active ? (
                <TerminalPanel key={mode.active.view.sessionId} id={mode.active.view.sessionId}
                  cwd={mode.active.view.cwd} workbench={workbench}
                  cli={{ header, close: mode.close }} />
              ) : session ? (
                <ConversationView
                  {...{ visible: chatVisible }}
                  key={session.id}
                  session={session}
                  client={client}
                  host={host}
                  header={header}
                  composer={
                    <ChatComposer
                      draftPort={side.draftPort}
                      disabled={mode.pending}
                      visible={chatVisible}
                      client={client}
                      allowDirectory
                      pickFilePaths={pickFilePaths}
                      session={session}
                      inputHeader={
                        draft ? <DraftProjectPicker cwd={session.cwd} onChange={(cwd) => void changeProject(cwd)} /> : undefined
                      }
                    />
                  }
                />
              ) : (
                header
              )}
              </div>
              {side.panel(host, pickFilePaths)}
              </div>
              </div>
            )
          },
          {
            id: "files",
            ...screenProps(workbench, "files"),
            title: workbench.zh ? "工作区" : "Workspace",
            hidden: !workbench.visible("files"),
            children: session && (
              <RetainedTool key={session.id} open={workbench.visible("files")}>
                <Workbench cwd={session.cwd} workbench={workbench} />
              </RetainedTool>
            )
          },
          {
            id:"terminal",
            ...screenProps(workbench, "terminal"),
            title:workbench.zh?"终端":"Terminal",
            hidden:!workbench.visible("terminal"),
            children: session && (
              <RetainedTool key={session.id} open={workbench.visible("terminal")}>
                <TerminalPanel id={session.id} cwd={session.cwd} workbench={workbench} />
              </RetainedTool>
            )
          },
          {
            id: "browser",
            ...screenProps(workbench, "browser"),
            title: workbench.zh ? "浏览器" : "Browser",
            hidden: !workbench.visible("browser"),
            children: session && workbench.visible("browser") && (
              <BrowserPanel key={session.id} sessionId={session.id} w={workbench} main={screen === "main"}
                request={pageRequest?.session === session.id ? pageRequest : null} consumed={setPageRequest} />
            ),
          },
          {
            id: "device",
            ...screenProps(workbench, "device"),
            title: workbench.zh ? "设备" : "Device",
            hidden: !workbench.visible("device"),
            children: session && workbench.visible("device") && (
              <DeviceWorkspace key={session.id} sessionId={session.id} w={workbench} main={screen === "main"} />
            ),
          },
        ].sort((a,b)=>workbench.order.indexOf(a.id as typeof workbench.order[number])-workbench.order.indexOf(b.id as typeof workbench.order[number]))}
        trailing={vibemonReady && <Lounge active={region === "trailing"} onOpenCenter={() => { setLeadingPage("vibemon"); setScreen("leading") }} onSend={async (vibemonId, dropCenter) => { await requestVibemon("open-from-lounge", {vibemonId, dropCenter}) }} />}
        screen={screen}
        onScreenChange={switchScreen}
        onRegionChange={setRegion}
        zoom={zoom}
      />
      <ZoomFeedback language={i18n.language} onError={report} />
      </CollectionProvider>
      </CollectionHostProvider>
    </SessionListProvider>
  )
}
