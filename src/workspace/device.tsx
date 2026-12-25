import { useEffect, useMemo, useRef } from "react"
import { DevicePanel } from "@alwith/module-device/preview"
import { deviceBridge } from "@alwith/module-device/tauri"
import {
  appendComposerDraft,
  drafts,
  updateDraftAttachments,
  formatMentionUri,
} from "@alwith/module-chat/conversation"
import { useDesktopCanvas } from "@alwith/module-desktop-shell/react"
import { revealItemsInDir } from "@tauri-apps/plugin-opener"
import { platform } from "@tauri-apps/plugin-os"
import { useLockState } from "../layout/lock-state"
import type { WorkbenchState } from "./pane"
import { client } from "../client"
import { PanelSize } from "./panel-size"
import { X } from "lucide-react"
import { report } from "./shared"

export function useDeviceReveal(sessionId: string | undefined, w: WorkbenchState) {
  const current = useRef(w)
  current.current = w
  const seen = useRef(new Map<string, Set<string>>())
  useEffect(() => {
    if (!sessionId) return
    return deviceBridge(sessionId).subscribe((rows) => {
      const prior = seen.current.get(sessionId)
      const next = new Set(rows.map((row) => row.udid + ":" + row.attachedAt))
      seen.current.set(sessionId, next)
      if (current.current.sessionId === sessionId && [...next].some((key) => !prior?.has(key))) {
        current.current.reveal("device")
      }
    }, report)
  }, [sessionId])
}

export function DeviceWorkspace({
  sessionId,
  w,
  main,
}: {
  sessionId: string
  w: WorkbenchState
  main: boolean
}) {
  const canvas = useDesktopCanvas()
  const locked = useLockState((s) => s.locked)
  const bridge = useMemo(
    () => ({
      ...deviceBridge(sessionId),
      copyText: (text: string) => navigator.clipboard.writeText(text),
      revealCapture: (path: string) => revealItemsInDir([path]),
    }),
    [sessionId],
  )
  const selected = useRef<string | undefined>(undefined)
  if (!main || locked || !canvas?.visibleRegions.includes("device")) return null
  const close = w.zh ? "关闭设备面板" : "Close device panel"
  return (
    <DevicePanel
      bridge={bridge}
      initialDeviceId={selected.current}
      onDeviceChange={(id) => {
        selected.current = id
      }}
      language={w.zh ? "zh-CN" : "en"}
      platform={platform() === "windows" ? "android" : "ios"}
      agentName="Sharks"
      onAddContext={async (text) => {
        appendComposerDraft(sessionId, text)
        w.reveal("chat")
      }}
      onRemark={async ({ text, context, screenshot }) => {
        await client.prompt(sessionId, [
          { type: "text", text },
          { type: "resource", resource: { uri: "device:screen", mimeType: "text/plain", text: context } },
          ...(screenshot ? [{ type: "image" as const, mimeType: "image/png", data: screenshot }] : []),
        ])
      }}
      onAddCapture={async (capture, url) => {
        const image = capture.kind === "image"
        if (!drafts.has(sessionId))
          drafts.set(sessionId, { text: "", attachments: [], mentions: [], modelId: null })
        updateDraftAttachments(sessionId, (items) => [
          ...items,
          {
            id: crypto.randomUUID(),
            type: "file",
            filename: capture.name,
            size: capture.bytes,
            mediaType: image ? "image/png" : capture.name.endsWith(".webm") ? "video/webm" : "video/mp4",
            url: image ? url : formatMentionUri({ kind: "file", absPath: capture.path }),
          },
        ])
        w.reveal("chat")
      }}
      windowGrip={
        <span className="order-last ms-auto flex shrink-0 items-center gap-1">
          <PanelSize w={w} panel="device" />
          <button
            type="button"
            aria-label={close}
            title={close}
            onClick={() => w.close("device")}
            className="grid size-7 place-items-center rounded-md hover:bg-muted"
          >
            <X size={16} />
          </button>
        </span>
      }
      className="h-full min-h-0 min-w-0 flex-1"
    />
  )
}
