import { LiveSettings } from "./live"
import { LiveIcon } from "../voice/live-icon"
import { WeatherSettings } from "./weather"
import { AquariumSettings } from "./aquarium"
import { errorMessage } from "../error-message"
import { TrackpadSettings } from "./trackpad"
import { ModeSetting } from "./select"
import { Switch } from "@nyssance/shadcn/vega/components/ui/switch"
import { awakeKey } from "../workspace/task-power"
import { setInputSuggestions, useInputSuggestions } from "../input-suggestions"
import { EditorSettings } from "./editor"
import {WorkspaceSettings} from "./workspace"
import {TerminalSettings} from "./terminal"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { CloudSunIcon, FishIcon, TouchpadIcon, CodeXmlIcon, PanelsTopLeftIcon, SquareTerminalIcon, ContrastIcon, CpuIcon, InfoIcon, LogOutIcon, SlidersHorizontalIcon, UserIcon } from "lucide-react"
import {
  AboutSection,
  AppearanceSection,
  GeneralSection,
  SettingGroup,
  SettingLabel,
  SettingRow,
  SettingsLayout,
  type SettingsSectionItem,
  useHideOnClose,
  useSettingsSection
} from "@alwith/module-desktop-shell/settings"
import { ConversationProvider } from "@alwith/module-chat/conversation"
import { ProviderSection } from "@alwith/module-chat/settings"
import { ExtensionMount, ExtensionSettingsContent, ExtensionSettingsNavigation, ExtensionsHostProvider, useExtensions } from "@alwith/module-extension/react"
import { ask } from "@tauri-apps/plugin-dialog"
import { openUrl } from "@tauri-apps/plugin-opener"
import { toast } from "sonner"
import { desktopSettingsLabels } from "@alwith/module-desktop-shell/react"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { logoutPlatform, usePlatformAuth } from "../auth/store"
import { useChatHost } from "../chat-host"
import { extensions } from "../extensions"
import { client } from "../client"
import { providers } from "../providers"
import { settingsBridge } from "../settings-bridge"
import { changeLanguage, LANGUAGES } from "../i18n"
import "@alwith/module-desktop-shell/settings.css"

/** Default settings window: U's sections from the shell; application authors may replace this whole page. */
export function SettingsPage() {
  const { i18n, t } = useTranslation()
  const labels = desktopSettingsLabels(i18n.language)
  const suggestions = useInputSuggestions()
  const suggestionsTitle = i18n.language.startsWith("zh") ? "显示输入建议" : "Show input suggestions"
  const [awake, setAwake] = useState(() => localStorage.getItem(awakeKey) !== "false")
  const awakeTitle = i18n.language.startsWith("zh") ? "任务运行时防止休眠" : "Prevent sleep while tasks are running"
  const user = usePlatformAuth(state => state.user)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const host = useChatHost(setError)
  useHideOnClose(error => setError(errorMessage(error, i18n.language)))
  const sections: SettingsSectionItem[] = [
    { id: "account", label: labels.account, icon: UserIcon },
    { id: "general", label: labels.general, icon: SlidersHorizontalIcon },
    { id: "provider", label: i18n.t("settings.provider", { ns: "alwithChat" }), icon: CpuIcon },
    { id: "appearance", label: labels.appearance, icon: ContrastIcon },
    { id: "workspace", label: i18n.language.startsWith("zh") ? "面板布局" : "Panel layout", icon: PanelsTopLeftIcon },
    { id: "editor", label: i18n.language.startsWith("zh") ? "编辑器" : "Editor", icon: CodeXmlIcon },
    { id: "terminal", label: i18n.language.startsWith("zh") ? "终端" : "Terminal", icon: SquareTerminalIcon },
    { id: "trackpad", label: i18n.language.startsWith("zh") ? "触控板" : "Trackpad", icon: TouchpadIcon },
    ...(/Mac/.test(navigator.platform) ? [{ id: "sharks-live", label: "Sharks Live", icon: LiveIcon }] : []),
    { id: "weather", label: i18n.language.startsWith("zh") ? "天气" : "Weather", icon: CloudSunIcon },
    { id: "aquarium", label: i18n.language.startsWith("zh") ? "像素鱼缸" : "Aquarium", icon: FishIcon },
    { id: "about", label: labels.about, icon: InfoIcon }
  ]
  const [extensionSection, setExtensionSection] = useState<string | null>(null)
  const [section, setSection] = useSettingsSection(sections, "general", () => setExtensionSection(null))
  // Extensions contribute settings pages below the sections (U: the same rows in this window).
  const reportError = (error: unknown) => setError(errorMessage(error, i18n.language))
  const ext = useExtensions(extensions.getRuntime(), extensions.start, reportError)
  async function signOut() {
    setBusy(true); setError(null)
    try { await logoutPlatform() } catch (error) { setError(errorMessage(error, i18n.language)) } finally { setBusy(false) }
  }
  const content = (() => {
    if (extensionSection !== null) {
      return (
        <ExtensionSettingsContent
          id={extensionSection}
          views={ext.host.views}
          renderView={(view) => <ExtensionMount key={view.id} runtime={ext.runtime} id={view.id} />}
        />
      )
    }
    switch (section) {
      case "account":
        return user ? (
          <SettingGroup>
            <SettingRow title={user.nickname || user.login_email} desc={user.login_email}>
              <Button className="rounded-sm" variant="outline" disabled={busy} onClick={() => void signOut()}><LogOutIcon data-icon="inline-start"/>{t("signOut")}</Button>
            </SettingRow>
          </SettingGroup>
        ) : null
      case "appearance":
        return <AppearanceSection language={i18n.language} />
      case "sharks-live":
        return <LiveSettings key={user?.user_uuid} account={user?.user_uuid ?? "local"} zh={i18n.language.startsWith("zh")} />
      case "weather":
        return <WeatherSettings zh={i18n.language.startsWith("zh")} />
      case "aquarium":
        return <AquariumSettings zh={i18n.language.startsWith("zh")} />
      case "editor":
        return <EditorSettings zh={i18n.language.startsWith("zh")} />
      case "workspace":
        return <WorkspaceSettings zh={i18n.language.startsWith("zh")} />
      case "trackpad":
        return <TrackpadSettings zh={i18n.language.startsWith("zh")} />
      case "terminal":
        return <TerminalSettings zh={i18n.language.startsWith("zh")} />
      case "provider":
        // U's models section: the Codex account over the main window's bridge, then the provider keys held by the native plugin.
        return (
          <ConversationProvider host={host} client={client}>
            <ProviderSection port={providers} bridge={settingsBridge} group={SettingGroup} label={SettingLabel} />
          </ConversationProvider>
        )
      case "about":
        return (
          <AboutSection language={i18n.language}>
            <SettingRow title={t("licensesTitle")} desc={t("licenses")} />
          </AboutSection>
        )
      default:
        return (
          <GeneralSection language={i18n.language} languages={LANGUAGES} onLanguageChange={changeLanguage}>
            <ModeSetting zh={i18n.language.startsWith("zh")} />
            <SettingRow title={suggestionsTitle} desc={i18n.language.startsWith("zh")
              ? "回复结束后，在空白的 Chat 输入框中显示下一句建议。"
              : "Show a suggested follow-up in the empty Chat input after a reply."}>
              <Switch aria-label={suggestionsTitle} checked={suggestions} className="data-checked:bg-blue-500"
                onCheckedChange={value => {
                  try { setInputSuggestions(value) } catch (error) { reportError(error) }
                }} />
            </SettingRow>
            <SettingRow title={awakeTitle} desc={i18n.language.startsWith("zh")
              ? "任务结束后恢复系统休眠设置，屏幕仍可正常关闭。"
              : "Allow idle sleep again when tasks finish. The display can still turn off."}>
              <Switch aria-label={awakeTitle} checked={awake} className="data-checked:bg-blue-500"
                onCheckedChange={value => {
                  try {
                    localStorage.setItem(awakeKey, String(value))
                    setAwake(value)
                  } catch (error) { reportError(error) }
                }} />
            </SettingRow>
          </GeneralSection>
        )
    }
  })()
  return (
    <ExtensionsHostProvider
      value={{
        i18n: { language: i18n.language },
        openLink: (url) => void openUrl(url),
        reportError,
        confirm: (message, title) => ask(message, { title, kind: "warning" }),
        notify: (message) => void toast.success(message)
      }}
    >
      <SettingsLayout
        sections={sections}
        active={extensionSection === null ? section : null}
        onSelect={(id) => { setExtensionSection(null); setSection(id) }}
        label={labels.title}
        navigation={
          <ExtensionSettingsNavigation
            views={ext.host.views}
            manifests={ext.state.native?.installations.map((item) => item.manifest) ?? []}
            activeId={extensionSection}
            onSelect={setExtensionSection}
          />
        }
      >
        {content}
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      </SettingsLayout>
    </ExtensionsHostProvider>
  )
}
