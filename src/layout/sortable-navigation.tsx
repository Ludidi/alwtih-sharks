import type { LeadingNavigationItem } from "@alwith/module-desktop-shell/react"
import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Sortable, SortableItem, SortableItemHandle } from "@/components/reui/sortable"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { menuKey, readMenuOrder, type MenuPage } from "./subscription-pages"

export function SortableNavigation({ account, items, activePage, children }: {
  account?: string
  items: LeadingNavigationItem[]
  activePage: string | null
  children: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const [order, setOrder] = useState(() => readMenuOrder(account))
  const [dragging, setDragging] = useState(false)
  function reorder(next: MenuPage[]) {
    if (!account) return
    try {
      localStorage.setItem(menuKey(account), JSON.stringify(next))
      setOrder(next)
    } catch {
      toast.error(i18n.language.startsWith("zh") ? "无法保存菜单顺序" : "Could not save menu order")
    }
  }
  return (
    <nav className="leading-navigation" aria-label={t("leadingNavigation")}>
      <Sortable value={order} getItemValue={id => id} onValueChange={reorder}
        className="flex flex-col gap-2" onDragStart={() => setDragging(true)}
        onDragEnd={() => setDragging(false)} onDragCancel={() => setDragging(false)}>
        {order.map(id => {
          const item = items.find(entry => entry.id === id)
          if (!item) return null
          const Icon = item.icon
          return (
            <SortableItem key={id} value={id} role="presentation" tabIndex={-1} className="relative size-9">
              <Tooltip disabled={dragging}>
                <SortableItemHandle cursor={false} className={dragging ? "cursor-grabbing!" : "cursor-pointer!"} render={
                  <TooltipTrigger render={
                    <Button size="icon" variant="ghost" aria-label={item.label}
                      aria-current={activePage === id ? "page" : undefined} onClick={item.onClick}
                      className="size-9 touch-none rounded-[10px] text-muted-foreground hover:text-foreground aria-[current=page]:bg-foreground/5 aria-[current=page]:text-foreground">
                      <Icon aria-hidden="true" className="size-[18px]" />
                    </Button>
                  } />
                } />
                <TooltipContent side="inline-end">{item.label}</TooltipContent>
              </Tooltip>
            </SortableItem>
          )
        })}
      </Sortable>
      {children}
    </nav>
  )
}
