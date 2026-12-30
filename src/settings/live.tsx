import { useEffect, useRef, useState } from "react"
import { SettingGroup, SettingRow } from "@alwith/module-desktop-shell/settings"
import { Button } from "@/components/ui/button"
import { toast } from "sonner"
import {
  liveActive,
  livePreferences,
  permissionValue,
  type Operation,
  type Scope,
} from "../voice/live-preferences"
import { SettingSelect } from "./select"

export function LiveSettings({ account, zh }: { account: string; zh: boolean }) {
  const l = (cn: string, en: string) => (zh ? cn : en)
  const [flags, setFlags] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [confirm, setConfirm] = useState<{ operation: Operation; message: string } | null>(null)
  const seq = useRef(0)
  async function update(op: Operation = "read") {
    const id = ++seq.current
    if (op !== "read") setConfirm(null)
    setBusy(true)
    try {
      const next = await livePreferences(account, op)
      if (id !== seq.current) return
      setFlags(next)
      setFailed(false)
      if (op === "routine")
        toast.success(
          l("已撤销常规操作授权，启动设置未更改", "Routine grants cleared. Startup settings kept."),
        )
      else if (op === "reset") toast.success(l("已撤销全部授权", "All grants revoked"))
    } catch {
      if (id === seq.current) setFailed(true)
    } finally {
      if (id === seq.current) setBusy(false)
    }
  }
  useEffect(() => {
    const refresh = () => void update()
    refresh()
    window.addEventListener("focus", refresh)
    return () => {
      seq.current++
      window.removeEventListener("focus", refresh)
    }
  }, [account])
  const titles: Record<Scope, string> = {
    startup: l("启动 Sharks Live", "Start Sharks Live"),
    routine: l("常规操作", "Routine actions"),
    launch: l("打开已安装的应用", "Launch installed apps"),
    website: l("打开 HTTPS 网站首页", "Open HTTPS home pages"),
    mouse: l("鼠标操作", "Mouse control"),
    keyboard: l("键盘操作", "Keyboard control"),
  }
  function choose(scope: Scope, value: string) {
    if (flags === undefined || busy || value === permissionValue(flags, scope)) return
    if (value === "ask") return void update(scope)
    if (scope === "startup") {
      if (value === "remember" || value === "rememberQuiet")
        setConfirm({
          operation: value,
          message: l(
            "下次点击 Sharks Live 将立即开启麦克风、屏幕共享和操控，默认跟随鼠标，不保存画面。",
            "Clicking Live will start the microphone, screen sharing and control, following your pointer. No screenshots are saved.",
          ),
        })
    } else if (value === "always") {
      const message =
        scope === "routine"
          ? l(
              "允许所有常规操作后，AI 可直接打开已安装的应用和 HTTPS 网站首页、操作鼠标和键盘，直到你撤销。启动设置保持不变。",
              "AI can launch installed apps, open HTTPS home pages and use your mouse and keyboard until revoked. Startup settings stay unchanged.",
            )
          : l(
              `始终允许「${titles[scope]}」？此设置对之后的通话也生效，直到你撤销。`,
              `Always allow “${titles[scope]}” for current and future calls until revoked?`,
            )
      setConfirm({ operation: `always:${scope}`, message })
    } else if (value === "call" && (scope === "mouse" || scope === "keyboard")) void update(`call:${scope}`)
  }
  function row(scope: Scope, desc?: string) {
    if (flags === undefined) return null
    const value = permissionValue(flags, scope)
    const input = scope === "mouse" || scope === "keyboard"
    const items =
      scope === "startup"
        ? [
            { value: "ask", label: l("每次确认", "Ask every time") },
            { value: "rememberQuiet", label: l("直接开启", "Start directly") },
            { value: "remember", label: l("直接开启并主动分析", "Start with alerts") },
          ]
        : [
            { value: "ask", label: l("每次询问", "Ask every time") },
            ...(value === "mixed" ? [{ value: "mixed", label: l("自定义", "Custom"), disabled: true }] : []),
            ...(input && flags & liveActive
              ? [{ value: "call", label: l("仅本次通话", "This call only") }]
              : []),
            { value: "always", label: l("始终允许", "Always allow") },
          ]
    return (
      <SettingRow title={titles[scope]} desc={desc} aligned>
        <SettingSelect
          disabled={busy || failed || !!confirm}
          title={titles[scope]}
          items={items}
          value={value}
          change={(v) => choose(scope, v)}
        />
      </SettingRow>
    )
  }
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-medium">{l("Sharks Live 权限", "Sharks Live permissions")}</h2>
        <Button
          variant="outline"
          size="sm"
          disabled={busy || !!confirm || !flags || !(flags & ~liveActive)}
          onClick={() => void update("reset")}
        >
          {l("全部撤销", "Revoke all")}
        </Button>
      </div>
      {failed && (
        <button className="text-destructive" onClick={() => void update()}>
          {l("权限更新失败，点击刷新", "Could not update permissions. Refresh")}
        </button>
      )}
      <SettingGroup>
        {row("startup", l("默认跟随鼠标所在的屏幕。", "Follows the pointer by default."))}
        {row(
          "routine",
          l(
            "统一设置下方四项。选择「每次询问」可批量撤销。",
            "Choose Ask every time to revoke the four grants below.",
          ),
        )}
      </SettingGroup>
      {confirm ? (
        <div role="alert" className="space-y-2 rounded-lg bg-destructive/5 p-3 text-sm">
          <p className="text-destructive">{confirm.message}</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setConfirm(null)}>
              {l("取消", "Cancel")}
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={() => void update(confirm.operation)}
            >
              {l("确认允许", "Confirm")}
            </Button>
          </div>
        </div>
      ) : (
        flags !== undefined &&
        permissionValue(flags, "routine") === "always" && (
          <p className="text-xs text-destructive">
            {l(
              "已始终允许以下四类常规操作，授权持续有效，直到你撤销。",
              "All four routine actions are allowed until revoked.",
            )}
          </p>
        )
      )}
      <SettingGroup>
        {row(
          "launch",
          l("终端等高风险应用仍需单独确认。", "Terminals and other high-risk apps require confirmation."),
        )}
        {row("website")}
        {row("mouse", l("单击、双击、右键和拖拽。", "Clicks, double-clicks, right-clicks and drags."))}
        {row("keyboard", l("普通文字输入和快捷键。", "Typing and keyboard shortcuts."))}
      </SettingGroup>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {l(
          "设置仅对本机当前账号生效。敏感或无法识别的操作仍需单独确认。麦克风、录屏和辅助功能请在 macOS 系统设置中管理。",
          "These settings apply to this account on this Mac. Sensitive or unknown actions require confirmation. Manage system permissions in macOS settings.",
        )}
      </p>
    </div>
  )
}
