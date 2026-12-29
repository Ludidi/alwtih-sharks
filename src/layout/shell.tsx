import { Weather } from "./weather"
import { ScreenLock } from "./screen-lock"
import { QuotaProvider } from "./quota-state"
import { GptQuota } from "./gpt-quota"
import { CliStatus } from "./cli-status"
import { SidebarOverlayContext } from "@alwith/module-chat/session-list"
import { DesktopNavigationOverlayContext, DesktopWorkspace } from "@alwith/module-desktop-shell/react"
import { type ComponentProps, type ReactNode, useContext } from "react"

function NavigationOverlayBridge({ children }: { children: ReactNode }) {
  const retain = useContext(DesktopNavigationOverlayContext)
  return <SidebarOverlayContext.Provider value={retain}>{children}</SidebarOverlayContext.Provider>
}

export function Shell({ navigation, ...props }: ComponentProps<typeof DesktopWorkspace>) {
  return (
    <QuotaProvider>
      <DesktopWorkspace
        statusBar={
          <>
            <div className="min-w-0 flex-1">
              <GptQuota />
            </div>
            <Weather />
            <ScreenLock />
            <CliStatus />
          </>
        }
        {...props}
        trackpad={false}
        navigation={<NavigationOverlayBridge>{navigation}</NavigationOverlayBridge>}
      />
    </QuotaProvider>
  )
}
