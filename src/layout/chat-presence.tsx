import { useDesktopCanvas } from "@alwith/module-desktop-shell/react"
import { useEffect, useRef } from "react"

/** Keep selection and visibility tied to the canvas, including when a custom page is showing. */
export function ChatPresence({
  request,
  main,
  onVisible,
  initialPanel,
}: {
  initialPanel: string
  request: number
  main: boolean
  onVisible: (visible: boolean) => void
}) {
  const canvas = useDesktopCanvas()
  const navigate = canvas?.navigate
  const handled = useRef(0)
  useEffect(() => {
    if (!navigate || request <= handled.current) return
    // Let Atlas finish its leading-to-main transition setup and measure the
    // selected session's layout before selecting a possibly later page.
    const frame = requestAnimationFrame(() => {
      handled.current = request
      navigate(initialPanel)
    })
    return () => cancelAnimationFrame(frame)
  }, [navigate, request, initialPanel])
  const visible = main && (canvas?.visibleRegions.includes("chat") ?? false)
  useEffect(() => {
    onVisible(visible)
  }, [visible, onVisible])
  return null
}
