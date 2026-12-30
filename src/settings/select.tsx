import { useState } from "react"
import { SettingRow } from "@alwith/module-desktop-shell/settings"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@nyssance/shadcn/vega/components/ui/select"
import { defaultModeKey, preferredMode } from "../workspace/codex-cli"
import { report } from "../workspace/shared"

export function SettingSelect({
  title,
  items,
  value,
  change,
  disabled,
}: {
  title: string
  items: { value: string; label: string; disabled?: boolean }[]
  disabled?: boolean
  value: string
  change: (value: string) => void
}) {
  return (
    <Select
      disabled={disabled}
      items={items}
      value={value}
      onValueChange={(v) => {
        if (v) change(v)
      }}
    >
      <SelectTrigger className="w-full" aria-label={title}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent
        align="start"
        alignItemWithTrigger={false}
        sideOffset={6}
        className="max-w-(--available-width) min-w-0 p-1"
      >
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value} disabled={item.disabled}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

export function ModeSetting({ zh }: { zh: boolean }) {
  const [mode, setMode] = useState(() => preferredMode(null, localStorage.getItem(defaultModeKey)))
  const title = zh ? "默认对话展示类型" : "Default conversation mode"
  return (
    <SettingRow title={title} aligned>
      <SettingSelect
        title={title}
        items={[
          { value: "chat", label: "Chat" },
          { value: "term", label: "Term" },
        ]}
        value={mode}
        change={(value) => {
          try {
            localStorage.setItem(defaultModeKey, value)
            setMode(preferredMode(null, value))
          } catch (error) {
            report(error)
          }
        }}
      />
    </SettingRow>
  )
}
