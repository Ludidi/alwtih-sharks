import { useSidebarLive } from "../voice/sidebar-live"
import { Aquarium } from "./aquarium"
import { useAquariumVisible } from "./fish-data"
import { sessionGroup } from "@alwith/module-chat/client"
import { Pane } from "@alwith/module-chat/plugins"
import { ScrollArea } from "@base-ui/react/scroll-area"
import { AddToCollectionAction, CollectionPanel, CreateCollectionMenu, useDispatchCollection, useReportCollection } from "@alwith/module-chat/collections"
import {
  AccountLanguageMenu,
  AccountMenu,
  AccountMenuGroup,
  AccountMenuItem,
  ActivityList,
  HoverInfoAction,
  NavigationHeader,
  NavigationScreenSwitch,
  NavigationStack,
  NavigationTabs,
  SessionList,
  SessionListFilter,
  SessionRow,
  type SessionSummary,
  useActivityNotification,
  useNavigationView,
  useSessionNavigationState,
  useSessionListExpansion,
  useSessionListHost
} from "@alwith/module-chat/session-list"
import { openDesktopGuide } from "@alwith/module-desktop-shell/native"
import { DesktopNavigationFooter } from "@alwith/module-desktop-shell/react"
import { ActivityIcon, FolderIcon, FolderMinusIcon, LifeBuoyIcon, PawPrintIcon, PlusIcon, SettingsIcon, StarIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import app from "../../alwith.app.json"
import { logoutPlatform, usePlatformAuth } from "../auth/store"
import { useClient } from "../client"
import { changeLanguage, LANGUAGES } from "../i18n"

/** U's hover-card actions on a session row: 收藏, and inside a group, remove from it. */
function SessionRowActions({ sessionRow, collectionId }: { sessionRow: SessionSummary; collectionId?: string }) {
  const chat = useSessionListHost().t
  const dispatch = useDispatchCollection()
  const report = useReportCollection()
  return (
    <>
      <AddToCollectionAction sessionId={sessionRow.sessionId} allowRemove={collectionId === undefined} />
      {collectionId !== undefined && (
        <HoverInfoAction
          icon={<FolderMinusIcon />}
          label={chat("collection.removeFromGroup")}
          onClick={() => report(dispatch({ type: "remove", collectionId, sessionId: sessionRow.sessionId }))}
        />
      )}
    </>
  )
}

/** The persistent Atlas navigation column: U's header, Collections, Chats and Activity panels and account menu, from module-chat. */
export function Navigation({ selectedId, screen, onOpenMenu, onSwitchScreen, onNew, onNewInCollection, onSelect, onSettings, onShowVibemon, vibemonReady }: {
  onOpenMenu: () => void
  selectedId: string | null
  screen: "main" | "leading"
  onSwitchScreen: () => void
  onNew: () => void
  onNewInCollection: (collectionId: string) => void
  onSelect: (row: SessionSummary) => void
  vibemonReady: boolean
  onShowVibemon: () => void
  onSettings: () => void
}) {
  const { t, i18n } = useTranslation()
  const showAquarium = useAquariumVisible()
  const user = usePlatformAuth((state) => state.user)
  const live = useSidebarLive(user?.user_uuid ?? "local", i18n.language.startsWith("zh"))
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null)
  const expansion = useSessionListExpansion()
  // Chats or Activity, kept per client while the app runs; Activity's dot follows the Runtime's run states.
  const chat = useSessionListHost().t
  const [view, setView] = useNavigationView()
  const activityNotification = useActivityNotification(view)
  // Preparing a blank draft can change the shared navigation order between Runtime events.
  const activityOrder = useSessionNavigationState((state) => state.activityOrder)
  const runStates = useClient((state) => state.runStates)
  const tabs = [
    { key: "collections", title: chat("collection.title"), icon: <StarIcon /> },
    { key: "sessions", title: chat("sessionList.chats"), icon: <FolderIcon /> },
    { key: "activity", title: chat("sessionList.activity"), icon: <ActivityIcon /> }
  ]
  // Groups start closed; open the one holding the shown session once.
  const group = useClient((state) => {
    const row = state.sessionList.find((item) => item.sessionId === selectedId)
    return row && state.projectContext ? sessionGroup(state.projectContext, row).id : null
  })
  const { setOpen } = expansion
  const opened = useRef<string | null>(null)
  useEffect(() => {
    // Only when the shown session moves to another group; a reset (double-clicking Chats) stays closed.
    if (group === null || opened.current === group) return
    opened.current = group
    setOpen(group, true)
  }, [group, setOpen])

  return (
    <>
      {live.overlay}
      <div className="desktop-shell-navigation-header">
        <NavigationHeader
          title={<span className="ps-2">{app.productName}</span>}
          actions={[...(screen === "main" && /Mac/.test(navigator.platform) ? [live.action] : []), { key: "new", icon: <PlusIcon />, label: t("newChat"), shortcut: "CmdOrCtrl+N", onClick: onNew }]}
        />
      </div>
      <NavigationTabs
        tabs={tabs}
        view={view}
        onViewChange={setView}
        onReset={(key) => key === "sessions" && expansion.reset?.()}
        trailing={view === "sessions" ? <SessionListFilter onCollapseAll={() => expansion.reset?.()} /> : view === "collections" ? <CreateCollectionMenu /> : undefined}
        notifications={activityNotification ? new Set(["activity"]) : undefined}
      />
      <Pane className="session-list-scroll" viewportRef={setViewport} viewportClassName="desktop-shell-navigation-list px-0">
        <ScrollArea.Content render={<NavigationStack />} style={{ minWidth: 0 }}>
          {view === "collections" ? (
            <CollectionPanel
              renderRow={(sessionRow, onHoverCardOpenChange, collectionId) => (
                <SessionRow
                  key={sessionRow.sessionId}
                  sessionRow={sessionRow}
                  active={sessionRow.sessionId === selectedId}
                  onSelect={onSelect}
                  onHoverCardOpenChange={onHoverCardOpenChange}
                  actions={<SessionRowActions sessionRow={sessionRow} collectionId={collectionId} />}
                />
              )}
              onSelect={onSelect}
              onNewChat={onNewInCollection}
            />
          ) : view === "activity" ? (
            <ActivityList
              order={activityOrder.filter((id) => !runStates[id]?.reusableDraft)}
              selectedId={selectedId}
              onSelect={onSelect}
              rowActions={(row) => <SessionRowActions sessionRow={row} />}
            />
          ) : (
            <SessionList selectedId={selectedId} onSelect={onSelect} viewport={viewport} expansion={expansion} rowActions={(row) => <SessionRowActions sessionRow={row} />} />
          )}
        </ScrollArea.Content>
      </Pane>
      {showAquarium && <Aquarium />}
      <DesktopNavigationFooter>
        <NavigationScreenSwitch screen={screen} onSwitch={screen === "leading" ? onSwitchScreen : onOpenMenu} />
        <div data-sidebar-footer-row className="flex h-[var(--navigation-row-height)] items-center gap-0.5">
          <div className="min-w-0 flex-1">
            {user && (
              <AccountMenu
                user={{ name: user.nickname?.trim() || user.login_email, email: user.login_email, avatar: user.avatar?.trim() || null }}
                onSignOut={logoutPlatform}
              >
                <AccountMenuGroup>
                  <AccountMenuItem onClick={onSettings}>
                    <SettingsIcon />
                    {t("settings")}
                  </AccountMenuItem>
                  {vibemonReady && <AccountMenuItem onClick={onShowVibemon}><PawPrintIcon />{t("showDesktopVibemon")}</AccountMenuItem>}
                  <AccountMenuItem onClick={() => void openDesktopGuide(t("userGuide")).catch(console.error)}>
                    <LifeBuoyIcon />
                    {t("userGuide")}
                  </AccountMenuItem>
                  <AccountLanguageMenu languages={LANGUAGES} value={i18n.language} onChange={changeLanguage} />
                </AccountMenuGroup>
              </AccountMenu>
            )}
          </div>
        </div>
      </DesktopNavigationFooter>
    </>
  )
}
