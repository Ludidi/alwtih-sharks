import { useLayoutEffect, useState, type RefObject } from "react"
import { VoiceActions } from "./voice/controls"
import { NATIVE_MODEL_GROUP } from "@alwith/module-chat/client"
import {
  useComposer,
  type ComposerDraftPort,
  ModelMenu,
  type ModelMenuGroup,
} from "@alwith/module-chat/conversation"
import {
  DesktopComposer,
  ModelSettingsAction,
  presentModelCatalog,
  type DesktopComposerProps,
} from "@alwith/module-chat/desktop"
import { useProviders } from "@alwith/module-chat/settings"
import { useTranslation } from "react-i18next"
import { configuredModels, sessionCatalog, unavailableModel } from "./model-catalog"
import { providers } from "./providers"
import { useInputSuggestions } from "./input-suggestions"

function DraftAccess({ port }: { port: RefObject<ComposerDraftPort | null> }) {
  const { draft } = useComposer()
  useLayoutEffect(() => {
    port.current = draft
    return () => {
      port.current = null
    }
  }, [port, draft])
  return null
}

export function ChatComposer({
  visible,
  draftPort,
  ...props
}: DesktopComposerProps & { visible: boolean; draftPort?: RefObject<ComposerDraftPort | null> }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const [calling, setCalling] = useState(false)
  const predictions = useInputSuggestions()
  const { session } = props
  const { i18n } = useTranslation()
  const zh = i18n.language.startsWith("zh")
  const snapshot = useProviders(providers)
  const configured = configuredModels(snapshot)
  const model = session.configOptions.find((o) => o.category === "model" && o.type === "select")
  const missing = typeof model?.currentValue === "string" && unavailableModel(model.currentValue, configured)
  const menu = {
    defaultGroup: NATIVE_MODEL_GROUP,
    headerAction: <ModelSettingsAction />,
    catalog: (groups: ModelMenuGroup[]) => presentModelCatalog(sessionCatalog(groups, configured)),
  }
  // Keep the selector operable while the composer cannot submit. The runtime
  // retains the original value until the user explicitly picks a replacement.
  const selector = missing ? (
    <ModelMenu
      {...menu}
      sessionId={session.id}
      options={session.configOptions.map((o) =>
        o === model ? { ...o, currentValue: zh ? "请选择模型" : "Select model" } : o,
      )}
      disabled={!session.attached || session.restoring || session.readOnly || !!props.disabled}
    />
  ) : undefined
  return (
    <>
      <div ref={setHost} className="mx-auto w-full max-w-3xl shrink-0 px-6 text-sm" />
      <DesktopComposer
        {...props}
        predictions={predictions}
        actions={
          <>
            {draftPort && <DraftAccess port={draftPort} />}
            <VoiceActions host={host} visible={visible && !missing} setCalling={setCalling} />
          </>
        }
        providers={providers}
        modelMenu={menu}
        disabled={calling || missing || props.disabled}
        modelSelector={selector ?? props.modelSelector}
        inputHeader={
          missing ? (
            <>
              {props.inputHeader}
              <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
                {zh
                  ? "原模型不可用，请选择其他模型后再发送。"
                  : "The previous model is unavailable. Choose another model to send."}
              </p>
            </>
          ) : (
            props.inputHeader
          )
        }
      />
    </>
  )
}
