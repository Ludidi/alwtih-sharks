import { LetterProvider } from "./letter-card"
import { PomodoroProvider } from "./pomodoro-card"
import { usePlatformAuth } from "../auth/store"
import { ChevronDown } from "lucide-react"
import { createPortal } from "react-dom"
import { useEffect, useState, type RefObject } from "react"
import { platform } from "@tauri-apps/plugin-os"
import { SharkTank, type TankActions } from "./shark-tank"

function closeFloor(floor: HTMLDialogElement) {
  floor.dispatchEvent(new Event("return-workspace"))
}

export function SecondFloor({
  element,
  zh,
  actions,
}: {
  element: RefObject<HTMLDialogElement | null>
  zh: boolean
  actions: TankActions
}) {
  const account = usePlatformAuth((s) => s.user?.user_uuid)
  const timerKey = "sharks.pomodoro.v1." + (account ?? "local")
  const modifier = platform() === "macos" ? "⌥" : "Alt"
  const back = zh ? "返回工作台" : "Back to workspace"
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const node = element.current
    if (!node) return
    const update = () => setVisible(node.open)
    const observer = new MutationObserver(update)
    observer.observe(node, { attributes: true, attributeFilter: ["open"] })
    update()
    return () => observer.disconnect()
  }, [element])
  return createPortal(
    <dialog
      ref={element}
      data-second-floor=""
      onCancel={(event) => {
        event.preventDefault()
        closeFloor(event.currentTarget)
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.preventDefault()
        closeFloor(event.currentTarget)
      }}
      aria-label="Shark Tank"
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none overflow-hidden border-none bg-background p-0 text-foreground backdrop:bg-transparent"
    >
      <div className="relative flex h-full flex-col bg-linear-to-b from-blue-500/[0.065] via-muted/45 to-muted/70">
        <div className="h-8 shrink-0" data-tauri-drag-region="" />
        <button
          type="button"
          title={back}
          aria-label={back}
          onClick={() => element.current && closeFloor(element.current)}
          className="absolute bottom-2 left-1/2 flex h-8 -translate-x-1/2 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <ChevronDown size={15} />
          {zh ? modifier + " + 双指下滑返回" : modifier + " + swipe down to return"}
        </button>
        <PomodoroProvider key={timerKey} storageKey={timerKey} zh={zh}>
          <LetterProvider>
            {visible && (
              <SharkTank
                zh={zh}
                actions={actions}
                leave={(action) => {
                  const floor = element.current
                  if (!floor?.open) return
                  floor.addEventListener("close", action, { once: true })
                  closeFloor(floor)
                }}
              />
            )}
          </LetterProvider>
        </PomodoroProvider>
      </div>
    </dialog>,
    document.body,
  )
}
