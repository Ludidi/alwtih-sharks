import { platform } from "@tauri-apps/plugin-os"
import { SettingGroup, SettingRow } from "@alwith/module-desktop-shell/settings"
import { RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SharkPixels } from "../workspace/swipe-shark"
import { SettingSelect } from "./select"
import {
  setSharkShape,
  useSharkShape,
  setSwipeMode,
  useSwipeMode,
  setSwipeDistances,
  useSwipeDistances,
} from "../workspace/defaults"
import { sharkShapes, defaultDistances, minBuffer, maxAppear, maxSwitch } from "../workspace/swipe"

export function TrackpadSettings({ zh }: { zh: boolean }) {
  const swipe = useSwipeMode()
  const shape = useSharkShape()
  const names = zh
    ? { white: "大白鲨", hammerhead: "锤头鲨", whale: "鲸鲨" }
    : { white: "Great white", hammerhead: "Hammerhead", whale: "Whale shark" }
  const modifier = platform() === "macos" ? "⌥" : "Alt"
  const swipeLabel = zh ? "横滑切屏" : "Swipe to switch screens"
  const distances = useSwipeDistances()
  const { appear, switchAt } = distances
  return (
    <SettingGroup>
      <SettingRow title={swipeLabel} aligned>
        <SettingSelect
          title={swipeLabel}
          value={swipe}
          change={setSwipeMode}
          items={[
            { value: "two", label: zh ? "双指横滑" : "Two-finger swipe" },
            { value: "alt", label: modifier + (zh ? " + 双指横滑" : " + two-finger swipe") },
            { value: "off", label: zh ? "关闭" : "Off" },
          ]}
        />
      </SettingRow>
      <SettingRow
        title={zh ? "上下滑动" : "Vertical swipe"}
        desc={
          zh
            ? "按住 " + modifier + " 双指上滑进入二楼，下滑进入 MiniMap。反向滑动或按 Esc 返回。"
            : "Hold " +
              modifier +
              " and swipe up for the second floor or down for MiniMap. Reverse the gesture or press Esc to return."
        }
      />
      {swipe !== "off" && (
        <>
          <fieldset className="min-w-0 py-4">
            <legend className="float-left mb-3 w-full text-sm font-medium">
              {zh ? "切屏图案" : "Swipe indicator"}
            </legend>
            <div className="clear-both grid grid-cols-3 gap-2">
              {sharkShapes.map((item) => (
                <label key={item} className="relative cursor-pointer">
                  <input
                    className="peer sr-only"
                    type="radio"
                    name="swipe-shape"
                    value={item}
                    checked={shape === item}
                    onChange={() => setSharkShape(item)}
                  />
                  <span className="flex flex-col items-center gap-1 rounded-lg border border-border py-2 text-xs text-muted-foreground transition-colors hover:bg-muted/50 peer-checked:border-blue-500/60 peer-checked:bg-blue-500/10 peer-checked:text-blue-500 peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                    <SharkPixels shape={item} preview />
                    {names[item]}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {(
            [
              [
                "appear",
                zh ? "提示出现距离" : "Gesture preview distance",
                4,
                Math.min(maxAppear, switchAt - minBuffer),
              ],
              ["switchAt", zh ? "切屏距离" : "Switch distance", appear + minBuffer, maxSwitch],
            ] as const
          ).map(([key, title, min, max]) => (
            <SettingRow key={key} title={title} aligned>
              <div className="flex w-full items-center gap-3">
                <input
                  type="range"
                  min={min}
                  max={max}
                  value={distances[key]}
                  aria-label={title}
                  aria-valuetext={distances[key] + " px"}
                  className="min-w-0 flex-1 cursor-pointer accent-blue-500"
                  onChange={(event) =>
                    setSwipeDistances({ ...distances, [key]: event.currentTarget.valueAsNumber })
                  }
                />
                <span className="w-14 text-end text-sm tabular-nums">{distances[key]} px</span>
              </div>
            </SettingRow>
          ))}
          <div className="flex items-center justify-between gap-4 py-3 text-xs text-muted-foreground">
            <span>
              {zh
                ? "达到切屏距离后松手即可切屏，往回滑可取消。"
                : "Release at the switch distance to change screens. Swipe back to cancel."}
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={appear === defaultDistances.appear && switchAt === defaultDistances.switchAt}
              onClick={() => setSwipeDistances(defaultDistances)}
            >
              <RotateCcw className="size-3.5" />
              {zh ? "恢复默认距离" : "Reset distances"}
            </Button>
          </div>
        </>
      )}
    </SettingGroup>
  )
}
