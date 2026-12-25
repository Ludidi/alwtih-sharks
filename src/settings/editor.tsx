import { useState } from "react"
import { SettingGroup, SettingRow } from "@alwith/module-desktop-shell/settings"
import { Switch } from "@nyssance/shadcn/vega/components/ui/switch"
import { MinusIcon, PlusIcon } from "lucide-react"
import { SettingSelect } from "./select"
import { report } from "../workspace/shared"
import {
  useEditorPreferences,
  saveEditorPreferences,
  clampSize,
  iconThemes,
  type EditorPreferences,
} from "../workspace/editor-preferences"

export function EditorSettings({ zh }: { zh: boolean }) {
  const prefs = useEditorPreferences()
  const [text, setText] = useState<string | null>(null)
  const font = zh ? "字号" : "Font size"
  const icons = zh ? "文件图标主题" : "File icon theme"
  const save = (update: Partial<EditorPreferences>) => {
    try {
      saveEditorPreferences(update)
    } catch (error) {
      report(error)
    }
  }
  const commit = () => {
    if (text?.trim() && Number.isFinite(Number(text))) save({ fontSize: clampSize(Number(text)) })
    setText(null)
  }
  return (
    <SettingGroup>
      <SettingRow title={font} aligned>
        <div className="flex h-8 w-full items-center rounded-lg border border-input px-1 text-sm shadow-xs focus-within:ring-2 focus-within:ring-ring/40">
          <input
            className="min-w-0 flex-1 px-1.5 outline-none"
            inputMode="numeric"
            aria-label={font}
            value={text ?? prefs.fontSize}
            onChange={(e) => setText(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur()
              if (e.key === "Escape") setText(null)
            }}
          />
          {([-1, 1] as const).map((step) => (
            <button
              type="button"
              key={step}
              className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-35"
              aria-label={(step < 0 ? "−" : "+") + font}
              disabled={clampSize(prefs.fontSize + step) === prefs.fontSize}
              onClick={() => save({ fontSize: clampSize(prefs.fontSize + step) })}
            >
              {step < 0 ? <MinusIcon size={16} /> : <PlusIcon size={16} />}
            </button>
          ))}
        </div>
      </SettingRow>
      {(
        [
          ["fontLigatures", "字体连字", "Font ligatures"],
          ["wordWrap", "自动换行", "Word wrap"],
          ["minimap", "缩略图", "Minimap"],
          ["lineNumbers", "行号", "Line numbers"],
          ["whitespace", "显示空白字符", "Show whitespace"],
        ] as const
      ).map(([key, cn, en]) => (
        <SettingRow key={key} title={zh ? cn : en}>
          <Switch
            aria-label={zh ? cn : en}
            checked={prefs[key]}
            onCheckedChange={(v) => save({ [key]: v })}
            className="data-checked:bg-blue-500"
          />
        </SettingRow>
      ))}
      <SettingRow title={icons} aligned>
        <SettingSelect
          value={prefs.iconTheme}
          title={icons}
          items={iconThemes.map((value) => ({ value, label: value }))}
          change={(value) => {
            const iconTheme = iconThemes.find((t) => t === value)
            if (iconTheme) save({ iconTheme })
          }}
        />
      </SettingRow>
    </SettingGroup>
  )
}
