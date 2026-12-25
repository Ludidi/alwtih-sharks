// The toolbox's catalog store: Codex owns local plugins and installation, the application reads the
// remote directory over HTTP with the account's plugin-service credentials.
import { createCodexPlugins } from "@alwith/module-chat/plugins"
import { fetch } from "@tauri-apps/plugin-http"

import { client } from "./client"

export const pluginsStore = createCodexPlugins(client, fetch).store
