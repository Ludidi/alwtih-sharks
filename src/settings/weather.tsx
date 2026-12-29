import { useEffect, useRef, useState } from "react"
import { SettingGroup, SettingRow } from "@alwith/module-desktop-shell/settings"
import { Switch } from "@nyssance/shadcn/vega/components/ui/switch"
import { Button } from "@/components/ui/button"
import { ask } from "@tauri-apps/plugin-dialog"
import { toast } from "sonner"
import { weatherPreferences, type WeatherStatus } from "../layout/weather-preferences"

export function WeatherSettings({ zh }: { zh: boolean }) {
  const [status, setStatus] = useState<WeatherStatus>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const input = useRef<HTMLInputElement>(null)
  const title = zh ? "显示天气" : "Show weather"
  const failure = zh ? "无法读写本机天气设置" : "Could not access local weather settings"
  const local = status?.source === "local"
  useEffect(() => {
    let live = true
    void weatherPreferences()
      .then((value) => {
        if (live) setStatus(value)
      })
      .catch(() => {
        if (live) setError(failure)
      })
    return () => {
      live = false
    }
  }, [failure])
  async function update(action: NonNullable<Parameters<typeof weatherPreferences>[0]>) {
    setBusy(true)
    setError("")
    try {
      if (
        action.kind === "remove" &&
        !(await ask(
          zh ? "移除这台设备上保存的 OpenWeather 密钥？" : "Remove the OpenWeather key saved on this device?",
          { kind: "warning" },
        ))
      )
        return
      setStatus(await weatherPreferences(action))
      if (action.kind === "save" || action.kind === "remove") {
        if (input.current) input.current.value = ""
        toast.success(
          action.kind === "save"
            ? zh
              ? "密钥已保存到本机"
              : "Key saved on this device"
            : zh
              ? "已移除本机密钥"
              : "Local key removed",
        )
      }
    } catch (e) {
      setError(
        e === "invalid"
          ? zh
            ? "请输入 32 位十六进制 OpenWeather API Key。"
            : "Enter a 32-character hexadecimal OpenWeather API key."
          : failure,
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <SettingGroup>
      <SettingRow
        title={title}
        desc={
          zh
            ? "在右下角显示温度和湿度，点击查看未来 5 天预报。"
            : "Show temperature and humidity in the status bar. Click for a five-day forecast."
        }
      >
        <Switch
          data-weather-toggle=""
          aria-label={title}
          checked={status?.enabled ?? false}
          disabled={!status || busy}
          className="data-checked:bg-blue-500"
          onCheckedChange={(enabled) => void update({ kind: "toggle", enabled })}
        />
      </SettingRow>
      <form
        data-weather-settings=""
        className="flex flex-col gap-3 py-4 text-sm"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault()
          if (input.current && !busy) void update({ kind: "save", key: input.current.value.trim() })
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="weather-key" className="font-medium">
            OpenWeather API Key
          </label>
          {status && (
            <span className="text-xs text-muted-foreground">
              {local
                ? zh
                  ? "本机已配置"
                  : "Saved locally"
                : status.source === "environment"
                  ? zh
                    ? "使用环境变量"
                    : "Using environment variable"
                  : zh
                    ? "未配置"
                    : "Not configured"}
            </span>
          )}
        </div>
        <div className="flex gap-2">
          <input
            id="weather-key"
            type="password"
            ref={input}
            required
            disabled={busy || !status}
            spellCheck={false}
            autoComplete="new-password"
            autoCapitalize="off"
            placeholder={
              local
                ? zh
                  ? "输入新密钥以替换"
                  : "Enter a replacement key"
                : zh
                  ? "输入 API Key"
                  : "Enter API key"
            }
            className="h-9 min-w-0 flex-1 rounded-md border bg-transparent px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          />
          <Button type="submit" disabled={busy || !status}>
            {zh ? "保存" : "Save"}
          </Button>
        </div>
        <div className="flex items-start justify-between gap-3 text-xs text-muted-foreground">
          <span>
            {zh
              ? "密钥仅保存在本机，用于向 OpenWeather 查询天气。"
              : "The key is stored on this device and sent only to OpenWeather."}
          </span>
          {local && (
            <button
              type="button"
              disabled={busy}
              className="shrink-0 cursor-pointer hover:text-destructive"
              onClick={() => void update({ kind: "remove" })}
            >
              {zh ? "移除密钥" : "Remove key"}
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </form>
    </SettingGroup>
  )
}
