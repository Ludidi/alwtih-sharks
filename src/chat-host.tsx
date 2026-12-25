import { errorMessage } from "./error-message"
import { useLockState } from "./layout/lock-state"
// What module-chat's surfaces ask of the application: strings, theme, links, Markdown and error reporting.
// The same object serves the conversation and the session list.
import { commands as fsCommands, events as fsEvents } from "@alwith/module-fs/commands"
import { commands as chatCommands } from "@alwith/module-chat/commands"
import type { ConversationHost, ReportedError } from "@alwith/module-chat/conversation"
import { type PluginsHost, readSkillDocument } from "@alwith/module-chat/plugins"
import { CodexMarkdownRenderer } from "@alwith/module-chat/markdown"
import { PatchView } from "@alwith/module-chat/patch-view"
import { TerminalOutput } from "@alwith/module-chat/terminal-output"
import { chooseFolder, onDesktopMenu, openDesktopSettings } from "@alwith/module-desktop-shell/native"
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow"
import { convertFileSrc } from "@tauri-apps/api/core"
import { openPath, openUrl, revealItemsInDir } from "@tauri-apps/plugin-opener"
import { toast } from "sonner"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"

import { screenLocked } from "./layout/screen-lock"
import { runtimePort } from "./runtime"
import { client } from "./client"
import { useTheme } from "./theme"


const openLink = (url: string) => void openUrl(url)

/** The native Find menu item (Cmd/Ctrl+F) opens the conversation's find bar while it is mounted. */
function subscribeSearch(open: () => void): () => void {
  let disposed = false
  let stop: (() => void) | undefined
  void onDesktopMenu("find", () => { if (!screenLocked()) open() }).then((unlisten) => {
    if (disposed) unlisten()
    else stop = unlisten
  }).catch(console.error)
  return () => {
    disposed = true
    stop?.()
  }
}

/** What every surface asks first: the module's strings in the application's language, the theme and links. */
function useHostBase() {
  const { i18n } = useTranslation()
  const theme = useTheme()
  const language = i18n.language
  return useMemo(
    () => ({
      t: (key: string, values?: Record<string, unknown>) => i18n.t(key, { ns: "alwithChat", ...values }),
      i18n: { language },
      theme,
      openLink
    }),
    [i18n, language, theme]
  )
}

export function useChatHost(report: (message: string) => void, openSession?: (id: string, title: string) => void, openPage: (url: string) => void = openLink): ConversationHost {
  const { i18n } = useTranslation()
  const base = useHostBase()
  const theme = base.theme
  const locked = useLockState(state => state.locked)
  return useMemo<ConversationHost>(
    () => ({
      ...base,
      capacityRetryMode: "manual",
      filePatchOperation: ({ root, operationId, patches, reverse }) =>
        fsCommands.workspacePatchOperation(root, operationId, patches, reverse),
      // Another window's undo is a workspace change with no subscriber of its own.
      watchFilePatches: listener =>
        fsEvents.workspaceChange.listen(({ payload }) => {
          if (payload.subscriptionIds === null) listener()
        }),
      acknowledgeRead: locked ? undefined : (id, version) => runtimePort().markRead(id, version),
      windowFocus: {
        current: () => getCurrentWebviewWindow().isFocused(),
        subscribe: listener => getCurrentWebviewWindow().onFocusChanged(({ payload }) => listener(payload))
      },
      saveFile: async (name, data) => { await chatCommands.saveFile(name, data) },
      writeTextAttachment: (name, text) => chatCommands.writeTextAttachment(name, text),
      openSession,
      openImage: openLink,
      chooseFolder,
      subscribeSearch,
      openSettings: (section) => openDesktopSettings(i18n.t("settings"), section),
      Output: TerminalOutput,
      Patch: ({ patch }) => <PatchView patch={patch} theme={theme} />,
      Markdown: ({ text, streaming }) => (
        <CodexMarkdownRenderer text={text} streaming={streaming} host={{ theme, copyLabel: i18n.t("copy"), openLink: openPage }} />
      ),
      reportError: (error) => {
        const message = errorMessage(error, i18n.language)
        const description = (error as ReportedError | null)?.description
        report(description ? `${message}: ${description}` : message)
      }
    }),
    [base, i18n, theme, report, openSession, locked, openPage]
  )
}

/** What the toolbox (plugins and skills catalog) asks of the application. */
export function usePluginsHost(): PluginsHost {
  const base = useHostBase()
  return useMemo<PluginsHost>(
    () => ({
      ...base,
      assetUrl: convertFileSrc,
      // SKILL.md through module-chat's plugin: the Codex home plus the skill folders of known projects.
      readFile: (path) => readSkillDocument(path, [...new Set(client.state.sessionList.map((row) => row.cwd))]),
      openPath,
      revealPath: revealItemsInDir,
      copyText: (text) => navigator.clipboard.writeText(text),
      notify: (message) => void toast.success(message),
      reportError: (error) => void toast.error(errorMessage(error, base.i18n.language))
    }),
    [base]
  )
}
