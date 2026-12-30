import { invoke } from "@tauri-apps/api/core"
export const grants = { startup: 1, launch: 4, website: 8, mouse: 128, keyboard: 512 }
export const routineMask = grants.launch | grants.website | grants.mouse | grants.keyboard
export const callMask = (grants.mouse | grants.keyboard) << 1
export function temporaryGrant(flags: number, id: Grant) {
  return !!(flags & callMask & (grants[id] << 1))
}
export type Grant = keyof typeof grants
export const liveActive = 2048
export type Scope = Grant | "routine"
export type Operation =
  | Scope
  | "read"
  | "reset"
  | "remember"
  | "rememberQuiet"
  | `always:${Exclude<Scope, "startup">}`
  | "call:keyboard"
  | "call:mouse"
export function permissionValue(flags: number, id: Scope) {
  if (id === "startup") return flags & grants.startup ? (flags & 2 ? "remember" : "rememberQuiet") : "ask"
  if (id === "routine") {
    if ((flags & routineMask) === routineMask) return "always"
    return flags & (routineMask | callMask) ? "mixed" : "ask"
  }
  return temporaryGrant(flags, id) ? "call" : flags & grants[id] ? "always" : "ask"
}
export function livePreferences(account: string, operation: Operation = "read") {
  return invoke<number>("live_preferences", { account, operation })
}
export function quickStart(
  flags: number,
  access: { microphone: boolean; screen: boolean; accessibility: boolean; displays: unknown[] },
) {
  if (
    !(flags & grants.startup) ||
    !access.microphone ||
    !access.screen ||
    !access.accessibility ||
    !access.displays.length
  )
    return null
  return { save: false, display: 0, proactive: !!(flags & 2) }
}
