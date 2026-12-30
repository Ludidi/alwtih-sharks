import { LiveIcon } from "./live-icon"
import { livePreferences } from "./live-preferences"
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { invoke } from "@tauri-apps/api/core"
import { openPath } from "@tauri-apps/plugin-opener"
import { Monitor, Mic, MousePointer2, Check, RefreshCw, ArrowUpRight } from "lucide-react"
import { toast } from "sonner"

type Permission = "microphone" | "screen" | "accessibility"
type Display = { id: number; name: string; width: number; height: number; primary: boolean }
type Access = Record<Permission, boolean> & { displays: Display[] }

export function LiveConsent({
  zh,
  cancel,
  begin,
  account,
}: {
  account: string
  zh: boolean
  cancel: () => void
  begin: (save: boolean, display: number, proactive: boolean) => void
}) {
  const [access, setAccess] = useState<Access>()
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState<Permission | "check" | null>(null)
  const sequence = useRef(0)
  const [proactive, setProactive] = useState(true)
  const [remember, setRemember] = useState(false)
  const [saving, setSaving] = useState(false)
  const ready =
    access && access.displays.length > 0 && access.microphone && access.screen && access.accessibility
  async function check(request: Permission | "check" = "check") {
    const id = ++sequence.current
    setPending(request)
    try {
      const value = await invoke<Access>("live_permissions", { request })
      if (id !== sequence.current) return
      setAccess(value)
      setFailed(false)
    } catch {
      if (id === sequence.current) {
        setAccess(undefined)
        setFailed(true)
      }
    } finally {
      if (id === sequence.current) setPending(null)
    }
  }
  useEffect(() => {
    const refresh = () => void check()
    refresh()
    window.addEventListener("focus", refresh)
    return () => {
      sequence.current++
      window.removeEventListener("focus", refresh)
    }
  }, [])

  const [allowed, setAllowed] = useState(false)
  const [save, setSave] = useState(false)
  const [folder, setFolder] = useState<string | null>(null)
  const [clear, setClear] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const l = (cn: string, en: string) => (zh ? cn : en)
  const error = () => toast.error(l("无法访问已保存的画面", "Cannot access saved images"))
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    void invoke<string | null>("live_history", { account, clear: false }).then(setFolder).catch(error)
    return () => el.close()
  }, [])
  return createPortal(
    <dialog
      ref={dialog}
      onCancel={cancel}
      aria-labelledby="live-title"
      className="m-auto max-h-[90vh] w-[min(432px,92vw)] overflow-y-auto rounded-2xl border bg-popover p-5 text-sm text-popover-foreground shadow-xl backdrop:bg-black/30"
    >
      <header className="mb-4 flex items-center gap-2 font-semibold">
        <LiveIcon size={19} className="text-blue-500" />
        <h2 id="live-title">Sharks Live · {l("操控电脑", "Computer control")}</h2>
        <button
          className="ms-auto inline-flex items-center gap-1 text-xs font-normal text-muted-foreground hover:text-foreground"
          disabled={!!pending}
          onClick={() => void check()}
        >
          <RefreshCw size={13} className={pending ? "animate-spin" : ""} />
          {l("重新检测", "Check again")}
        </button>
      </header>
      <div className="divide-y border-y">
        {(
          [
            ["microphone", Mic, l("麦克风", "Microphone"), l("接收你的语音指令", "Hear your voice commands")],
            [
              "screen",
              Monitor,
              l("屏幕录制", "Screen Recording"),
              l("查看屏幕并核对操作结果", "See the screen and verify results"),
            ],
            [
              "accessibility",
              MousePointer2,
              l("辅助功能", "Accessibility"),
              l("控制鼠标和键盘", "Control the mouse and keyboard"),
            ],
          ] as const
        ).map(([id, Icon, name, detail]) => (
          <div key={id} className="flex items-center gap-3 py-3">
            <Icon size={17} />
            <div className="flex-1">
              <div className="font-medium">{name}</div>
              <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
            </div>
            {access?.[id] ? (
              <span className="inline-flex items-center gap-1 text-xs text-emerald-600">
                <Check size={14} />
                {l("已允许", "Allowed")}
              </span>
            ) : (
              <button
                disabled={!!pending}
                className="inline-flex items-center gap-1 rounded-md bg-blue-500/10 px-2 py-1.5 text-xs text-blue-600 disabled:opacity-50"
                onClick={() => void check(id)}
              >
                {pending === id || (!access && pending) ? l("检测中", "Checking") : l("去授权", "Allow")}
                <ArrowUpRight size={13} />
              </button>
            )}
          </div>
        ))}
      </div>
      <div role="status" className="mt-3 space-y-1 text-xs leading-relaxed text-muted-foreground">
        {failed && (
          <p className="text-destructive">
            {l(
              "无法检测权限，请检查系统设置后重新检测。",
              "Could not check permissions. Check System Settings and refresh.",
            )}
          </p>
        )}
        {access && (!access.microphone || !access.screen || !access.accessibility) && (
          <p>
            {l(
              "在「系统设置 → 隐私与安全性」中开启 ALwith Sharks。返回后会自动检测，如录屏权限未生效，请退出并重新打开应用。",
              "Enable ALwith Sharks in System Settings → Privacy & Security. Permissions refresh on return. Relaunch if Screen Recording hasn’t taken effect.",
            )}
          </p>
        )}
      </div>
      <p className="mt-3 text-[13px] leading-relaxed font-medium">
        {l(
          "默认共享鼠标所在的屏幕。鼠标跨屏时，共享和操控会一起切换。可在悬浮条的设置中固定屏幕。",
          "Sharing and control follow the pointer across displays. Pin one screen in the floating bar settings.",
        )}
      </p>
      <label className="mt-3 flex gap-2 text-[13px]">
        <input
          type="checkbox"
          checked={proactive}
          onChange={(e) => {
            setProactive(e.target.checked)
            setAllowed(false)
          }}
        />
        {l("画面明显变化时主动分析并提醒", "Analyze significant changes and show alerts")}
      </label>
      <p className="mt-3 text-[13px] leading-relaxed">
        {l(
          "本机持续检测画面变化。语音、任务截图及开启主动分析后的变化画面会发送给 OpenAI，消耗账号额度。请隐藏密码、通知和支付信息。",
          "Changes are detected locally. Voice, task screenshots and significant changes when alerts are on go to OpenAI and count toward usage. Hide secrets, notifications and payment details.",
        )}
      </p>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        {l(
          "AI 可操作应用和键鼠。敏感或不明确的操作需要确认。Esc 中断当前任务，双按 Esc 停止共享。",
          "AI can operate apps, keyboard and mouse. Sensitive or unclear actions require approval. Esc interrupts, double Esc stops sharing.",
        )}
      </p>
      <label className="mt-4 flex items-center gap-2 text-[13px] font-medium">
        <input
          type="checkbox"
          checked={allowed}
          className="accent-blue-500"
          onChange={(e) => setAllowed(e.target.checked)}
        />
        {l("允许 Sharks Live 操控电脑", "Allow Sharks Live to control this computer")}
      </label>
      <label className="mt-2 flex items-center gap-2 text-[13px]">
        <input
          type="checkbox"
          className="accent-blue-500"
          checked={remember}
          onChange={(e) => setRemember(e.target.checked)}
        />
        {l("下次点击时直接开启，不再询问", "Skip this prompt when I click Live again")}
      </label>
      {remember && (
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          {l(
            "下次点击会立即开启麦克风、屏幕共享和操控，并沿用主动分析设置。可在设置 → Sharks Live 撤销。",
            "Clicking Live will start the microphone, sharing and control with this analysis preference. Revoke in Settings → Sharks Live.",
          )}
        </p>
      )}
      <div className="mt-4 border-t pt-3">
        <label className="flex items-center gap-2 text-[13px]">
          <input
            type="checkbox"
            checked={save}
            className="accent-blue-500"
            onChange={(e) => setSave(e.target.checked)}
          />
          {l("将本次发送的画面保存到这台电脑", "Keep a local copy of images sent during this call")}
        </label>
        {save && (
          <p className="mt-2 text-xs leading-relaxed text-amber-600 dark:text-amber-400">
            {l(
              "图片以未加密的 JPG 保存在应用数据目录的 Sharks Live 文件夹，直到手动清除。仅本次生效。",
              "Unencrypted JPEGs remain in the Sharks Live folder under app data until deleted. Applies to this call only.",
            )}
          </p>
        )}
        {folder && (
          <div className="mt-2 flex gap-4 text-xs">
            <button onClick={() => void openPath(folder).catch(error)}>
              {l("查看已存画面", "View images")}
            </button>
            <button
              className="text-destructive"
              onClick={() => {
                if (!clear) {
                  setClear(true)
                  return
                }
                void invoke("live_history", { account, clear: true })
                  .then(() => setFolder(null))
                  .catch(error)
              }}
            >
              {clear
                ? l("确认永久删除全部画面", "Confirm permanent deletion")
                : l("清除已存画面", "Clear images")}
            </button>
          </div>
        )}
      </div>
      <footer className="mt-5 flex justify-end gap-2">
        <button type="button" className="rounded-lg px-3 py-2 hover:bg-muted" onClick={cancel}>
          {l("取消", "Cancel")}
        </button>
        <button
          type="button"
          className="rounded-lg bg-blue-600 px-3 py-2 text-white hover:bg-blue-700 disabled:opacity-40"
          disabled={!ready || !allowed || !!pending || saving}
          onClick={async () => {
            if (remember) {
              setSaving(true)
              try {
                await livePreferences(account, proactive ? "remember" : "rememberQuiet")
              } catch {
                setSaving(false)
                toast.error(l("无法保存授权", "Could not remember permission"))
                return
              }
              if (!dialog.current?.open) return
            }
            begin(save, 0, proactive)
          }}
        >
          {l("开始共享并操控", "Start sharing and control")}
        </button>
      </footer>
    </dialog>,
    document.body,
  )
}
