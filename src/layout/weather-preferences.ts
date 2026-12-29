import { invoke } from "@tauri-apps/api/core"

export type WeatherStatus = {
  enabled: boolean
  source: "local" | "environment" | "none"
}

type Action =
  | { kind: "status" }
  | { kind: "toggle"; enabled: boolean }
  | { kind: "save"; key: string }
  | { kind: "remove" }

export const weatherPreferences = (action: Action = { kind: "status" }) =>
  invoke<WeatherStatus>("weather_preferences", { action })
