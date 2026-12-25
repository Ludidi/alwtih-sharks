import { VibemonCenter } from "@alwith/module-auth/vibemon/react"
import { useSessionListHost } from "@alwith/module-chat/session-list"
import { Pane, PluginsPage, PluginsProvider, toolboxContentClassName } from "@alwith/module-chat/plugins"
import { DesktopLeading, type LeadingNavigationItem } from "@alwith/module-desktop-shell/react"
import { ExtensionNavigation, ExtensionPage, ExtensionsHostProvider, ExtensionsSection, useExtensions } from "@alwith/module-extension/react"
import { pickLocalExtension } from "@alwith/module-extension/tauri"
import { ask } from "@tauri-apps/plugin-dialog"
import { LayoutGridIcon, PawPrintIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { usePluginsHost } from "../chat-host"
import { Discussion } from "../discussion/page"
import type { Session } from "@alwith/module-chat/client"
import { client } from "../client"
import { usePlatformAuth } from "../auth/store"
import { ModelSubscriptions, useUpdates } from "../subscriptions/updates"
import { ReleasesPage } from "../subscriptions/release-list"
import { SortableNavigation } from "./sortable-navigation"
import { subscriptionPages, type MenuPage } from "./subscription-pages"
import { Subscriptions } from "../subscriptions/page"
import { extensions } from "../extensions"
import { pluginsStore } from "../plugins"
import "@alwith/module-chat/plugins.css"

export type LeadingPage = MenuPage | "extensions"

/** The screen to the left of the chat: U's rail (Vibemon, toolbox, subscriptions, installed extensions), then the page it selected. */
type LeadingProps = {
  session: Session | null
  analyze: (prompt:string)=>Promise<void>
  page: LeadingPage
  onPageChange: (page: LeadingPage) => void
  vibemonReady: boolean
  /** The shown conversation's project; the toolbox lists that project's skills. */
  cwd: string | null
}
export function LeadingScreen(props: LeadingProps) {
  const account = usePlatformAuth(state => state.user?.user_uuid)
  return <AccountLeading key={account} {...props} account={account} />
}

function AccountLeading({session, analyze, page, onPageChange, vibemonReady, cwd, account}: LeadingProps & {account?:string}) {
  const { t, i18n } = useTranslation()
  const updates = useUpdates(account, "news")
  const releases = useUpdates(account, "releases")
  const ai = useUpdates(account, "ai")
  const models = useUpdates(account, "models")
  const images = useUpdates(account, "images")
  const host = useSessionListHost()
  const chat = host.t
  const pluginsHost = usePluginsHost()
  const reportError = (error: unknown) => host.reportError?.(error)
  // The extension runtime belongs to the webview; this screen mirrors its state and starts it once.
  const ext = useExtensions(extensions.getRuntime(), extensions.start, reportError)
  const [selectedExtension, setExtensionView] = useState<string | null>(null)
  const extensionView = page === "extensions" ? selectedExtension : null
  const [toolboxVisited, setToolboxVisited] = useState(false)
  const openToolbox = (next: "plugins" | "extensions") => {
    setExtensionView(null)
    onPageChange(next)
  }
  const openExtension = (id: string) => {
    setExtensionView(id)
    onPageChange("extensions")
  }
  const items: LeadingNavigationItem[] = [
    ...subscriptionPages.map(({ id, icon }) => ({ id, icon, label: t(id), onClick: () => onPageChange(id) })),
    { id: "vibemon", label: t("vibemon"), icon: PawPrintIcon, onClick: () => onPageChange("vibemon") },
    { id: "plugins", label: chat("plugins.catalog.customize"), icon: LayoutGridIcon, onClick: () => openToolbox("plugins") },
  ]
  const toolbox = page === "plugins" || page === "extensions"
  useEffect(() => {
    if (toolbox) setToolboxVisited(true)
  }, [toolbox])
  const navigation = (
    <SortableNavigation
      account={account}
      items={items}
      activePage={extensionView !== null ? null : page === "extensions" ? "plugins" : page}
    >
      <ExtensionNavigation
        host={ext.host}
        manifests={ext.state.native?.installations.map((item) => item.manifest) ?? []}
        activeView={extensionView}
        onOpenSurface={openExtension}
        onError={reportError}
      />
    </SortableNavigation>
  )
  return (
    <ExtensionsHostProvider
      value={{
        i18n: { language: i18n.language },
        openLink: pluginsHost.openLink,
        reportError,
        confirm: (message, title) => ask(message, { title, kind: "warning" }),
        notify: (message) => void toast.success(message)
      }}
    >
      <DesktopLeading navigation={navigation}>
        <div className="main-screen-pane-body" data-atlas-surface="">
          {account && <Discussion execute={analyze} account={account} active={page === "discussion"} session={session} />}
          {page === "subscriptions" && account && <Subscriptions ai={ai} updates={updates} account={account} />}
          {page === "releases" && account && <ReleasesPage updates={releases} visit={pluginsHost.openLink} analyze={analyze} />}
          {page === "modelSubscriptions" && account && (
            <section className="min-h-0 flex-1 overflow-y-auto text-sm">
              <div className="mx-auto max-w-4xl px-6 py-8">
                <h1 className="text-xl font-semibold">{t("modelSubscriptions")}</h1>
                <ModelSubscriptions chat={models} images={images} visit={pluginsHost.openLink} />
              </div>
            </section>
          )}
          {page === "vibemon" && vibemonReady && <VibemonCenter />}
          {(toolbox || toolboxVisited) && (
            <div className={toolbox && extensionView === null ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
              <PluginsProvider host={pluginsHost} client={client} store={pluginsStore}>
                <PluginsPage
                  cwd={cwd}
                  active={page === "plugins"}
                  onOpenCatalog={() => openToolbox("plugins")}
                  extensions={{
                    active: page === "extensions",
                    onOpen: () => openToolbox("extensions"),
                    content: (
                      <Pane className="pe-0" viewportClassName="pe-0">
                        <div className={`${toolboxContentClassName} pt-8`}>
                          <ExtensionsSection runtime={ext.runtime} start={extensions.start} pickLocal={pickLocalExtension} onOpenSurface={openExtension} />
                        </div>
                      </Pane>
                    )
                  }}
                />
              </PluginsProvider>
            </div>
          )}
          {extensionView !== null && <ExtensionPage runtime={ext.runtime} id={extensionView} onClose={() => setExtensionView(null)} />}
        </div>
      </DesktopLeading>
    </ExtensionsHostProvider>
  )
}
