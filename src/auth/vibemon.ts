import {configureVibemonApplication, initializeVibemonMain, updateMainVibemonSurface, requestVibemon} from "@alwith/module-auth/vibemon/tauri"
import {getCurrentWebviewWindow} from "@tauri-apps/api/webviewWindow"
import {openUrl} from "@tauri-apps/plugin-opener"
import {petRunStates} from "./vibemon-state"
import {client} from "../client"
import {runtimePort, CODEX_AGENT_ID} from "../runtime"
import {openStore} from "../store"
import i18n from "../i18n"
import {authClient, API_BASE_URL, platformApiRequest, usePlatformAuth} from "./store"

// Restrict the presentation change to the pet. Calls still use the original client.
const petClient = new Proxy(client, {
  get(target, key) {
    if (key === "state") {
      const state = target.state
      const runStates = petRunStates(state.runStates, state.actions)
      return runStates === state.runStates ? state : {...state, runStates}
    }
    const member = Reflect.get(target, key, target)
    return typeof member === "function" ? member.bind(target) : member
  }
})

configureVibemonApplication({
  auth: usePlatformAuth,
  apiBaseUrl: API_BASE_URL,
  storage: openStore("vibemon"),
  request: platformApiRequest,
  client: petClient,
  runtime: runtimePort,
  agentId: CODEX_AGENT_ID,
  markRead: id => runtimePort().markRead(id, client.state.runStates[id]?.version ?? null),
  async openChat(id) {
    window.dispatchEvent(new CustomEvent("vibemon:open-chat", {detail: id}))
    const main = getCurrentWebviewWindow()
    await main.show()
    await main.setFocus()
  },
  async openAccount() {
    const {otp} = await authClient.getSsoOtp()
    const url = new URL("/sso", "https://www.alwith.ai")
    url.searchParams.set("otp", otp)
    url.searchParams.set("redirect", "/account")
    await openUrl(url.href)
  },
  translate: (key, options) => String(i18n.t(key, options as never)),
  onError: error => window.dispatchEvent(new CustomEvent("vibemon:error", {detail: error instanceof Error ? error.message : String(error)}))
})
export {initializeVibemonMain, updateMainVibemonSurface, requestVibemon}
