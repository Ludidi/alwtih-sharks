import { Fragment, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react"
import { groupColors, type TabGroup } from "@alwith/module-browser/core"
import { ChevronDown, Globe, LoaderCircle, Plus, X } from "lucide-react"
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from "@/components/ui/context-menu"
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover"
import { PanelSize } from "./panel-size"
import type { WorkbenchState } from "./pane"
import {
  addBrowserTab,
  blankTab,
  groupTab,
  newGroup,
  reorder,
  reopenTab,
  selectTab,
  toggleGroup,
  togglePin,
  type Tab,
  type Tabs,
} from "./browser-state"

const colors = ["#3976d4", "#008771", "#aa4fc5", "#bb6612", "#d04867"]
const action = "mb-1 grid size-7 shrink-0 place-items-center rounded-full hover:bg-foreground/10"
type Props = {
  tabs: Tabs
  setTabs: Dispatch<SetStateAction<Tabs>>
  close: (ids: string[]) => void
  add: () => void
  w: WorkbenchState
  search: boolean
  setSearch: (open: boolean) => void
}

function SiteIcon({ tab }: { tab: Tab }) {
  const [failed, setFailed] = useState("")
  if (tab.loading) return <LoaderCircle className="size-4 shrink-0 animate-spin" />
  const icon = /^https?:\/\//i.test(tab.url) ? new URL("/favicon.ico", tab.url).href : ""
  return icon && failed !== icon ? (
    <img
      className="size-4 shrink-0"
      src={icon}
      alt=""
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setFailed(icon)}
    />
  ) : (
    <Globe className="size-4 shrink-0" />
  )
}

export function BrowserTabs({ tabs, setTabs, close, add, w, search, setSearch }: Props) {
  const bar = useRef<HTMLDivElement>(null)
  const dragged = useRef<string | null>(null)
  const [over, setOver] = useState("")
  const [query, setQuery] = useState("")
  const l = (cn: string, en: string) => (w.zh ? cn : en)
  const blank = l("新标签页", "New tab")
  const groups = tabs.groups ?? []
  const groupName = (g: TabGroup) => g.title || l("未命名组", "Unnamed group")
  const select = (id: string) => setTabs((t) => selectTab(t, id))
  const updateGroup = (id: string, values: Partial<Pick<TabGroup, "title" | "color">>) =>
    setTabs((t) => ({ ...t, groups: t.groups?.map((g) => (g.id === id ? { ...g, ...values } : g)) }))
  const selectedIndex = tabs.items.findIndex((t) => t.id === tabs.active)
  useLayoutEffect(() => {
    const list = bar.current
    const selected = list?.querySelector<HTMLElement>("[aria-selected=true]")
    if (!list || !selected) return
    const rect = selected.getBoundingClientRect(),
      frame = list.getBoundingClientRect()
    if (rect.left < frame.left) list.scrollLeft += rect.left - frame.left
    else if (rect.right > frame.right) list.scrollLeft += rect.right - frame.right
  }, [tabs.active, selectedIndex, tabs.items.length, groups])
  const match = (t: Tab) => (t.title + " " + t.url).toLowerCase().includes(query.trim().toLowerCase())
  const sections = [
    { label: l("已打开", "Open tabs"), items: tabs.items.filter(match), choose: select },
    {
      label: l("最近关闭", "Recently closed"),
      items: (tabs.closed ?? []).filter(match),
      choose: (id: string) => setTabs((t) => reopenTab(t, id)),
    },
  ]
  return (
    <header className="flex h-10 min-w-0 shrink-0 items-end gap-1 bg-muted px-2">
      <div
        ref={bar}
        role="tablist"
        aria-label={l("浏览器标签页", "Browser tabs")}
        className="flex min-w-0 shrink items-center gap-0.5 overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none]"
      >
        {tabs.items.map((tab, index) => {
          const group = groups.find((g) => g.id === tab.group)
          const current = tab.id === tabs.active
          const label = tab.title || tab.url || blank
          const eligible = !tab.pinned
          return (
            <Fragment key={tab.id}>
              {group && tabs.items[index - 1]?.group !== group.id && (
                <ContextMenu>
                  <ContextMenuTrigger
                    render={
                      <button
                        type="button"
                        className="mx-1 max-w-32 shrink-0 truncate rounded-md px-2 py-0.5 text-xs font-medium text-white"
                        data-browser-tab-group={group.id}
                        style={{ background: colors[group.color - 1] }}
                        aria-expanded={!group.collapsed}
                        onClick={() => setTabs((t) => toggleGroup(t, group.id))}
                      />
                    }
                  >
                    {groupName(group)}
                  </ContextMenuTrigger>
                  <ContextMenuContent className="w-52">
                    <input
                      className="mb-1 w-full rounded-md border p-1.5 text-sm"
                      aria-label={l("组名", "Group name")}
                      placeholder={l("组名", "Group name")}
                      value={group.title}
                      onChange={(e) => updateGroup(group.id, { title: e.target.value })}
                      onKeyDown={(e) => e.stopPropagation()}
                    />
                    <div className="flex gap-2 p-2">
                      {groupColors.map((color) => (
                        <button
                          type="button"
                          key={color}
                          aria-label={l("颜色", "Color") + " " + color}
                          aria-pressed={group.color === color}
                          className="size-5 rounded-full aria-pressed:ring-2 aria-pressed:ring-ring aria-pressed:ring-offset-2"
                          style={{ background: colors[color - 1] }}
                          onClick={() => updateGroup(group.id, { color })}
                        />
                      ))}
                    </div>
                    <ContextMenuItem
                      onClick={() =>
                        setTabs((t) => ({
                          ...t,
                          groups: t.groups?.filter((g) => g.id !== group.id),
                          items: t.items.map((item) =>
                            item.group === group.id ? { ...item, group: undefined } : item,
                          ),
                        }))
                      }
                    >
                      {l("取消分组", "Ungroup")}
                    </ContextMenuItem>
                    <ContextMenuItem
                      onClick={() => close(tabs.items.filter((t) => t.group === group.id).map((t) => t.id))}
                    >
                      {l("关闭组", "Close group")}
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              )}
              {!group?.collapsed && (
                <ContextMenu>
                  <ContextMenuTrigger
                    render={
                      <div
                        role="tab"
                        tabIndex={current ? 0 : -1}
                        aria-selected={current}
                        aria-label={label}
                        title={label}
                        data-browser-tab={tab.id}
                        className={`group/tab flex h-[34px] select-none items-center gap-1.5 rounded-t-lg text-xs text-muted-foreground hover:text-foreground ${tab.pinned ? "shrink-0 px-2.5" : "w-52 min-w-24 flex-[0_1_13rem] ps-2.5 pe-1.5"} ${current ? "bg-background text-foreground" : "hover:bg-background/50"} ${over === tab.id ? "ring-2 ring-inset ring-blue-500" : ""}`}
                        style={
                          group
                            ? {
                                borderTop: "2px solid " + colors[group.color - 1],
                                borderBottom: "2px solid transparent",
                              }
                            : undefined
                        }
                        onClick={() => select(tab.id)}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return
                          if (e.key === "Enter" || e.key === " ") select(tab.id)
                          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                            e.preventDefault()
                            const nodes = Array.from(
                              bar.current!.querySelectorAll<HTMLElement>("[data-browser-tab]"),
                            )
                            const next =
                              nodes[
                                (nodes.indexOf(e.currentTarget) +
                                  (e.key === "ArrowLeft" ? -1 : 1) +
                                  nodes.length) %
                                  nodes.length
                              ]
                            select(next.dataset.browserTab!)
                            next.focus()
                          }
                        }}
                        onAuxClick={(e) => {
                          if (e.button === 1 && eligible) close([tab.id])
                        }}
                        draggable
                        onDragStart={(e) => {
                          dragged.current = tab.id
                          e.dataTransfer.effectAllowed = "move"
                          e.dataTransfer.setData("text/plain", tab.id)
                        }}
                        onDragOver={(e) => {
                          const moving = tabs.items.find((t) => t.id === dragged.current)
                          if (moving && moving !== tab && !!moving.pinned === !!tab.pinned) {
                            e.preventDefault()
                            setOver(tab.id)
                          }
                        }}
                        onDragLeave={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver("")
                        }}
                        onDrop={(e) => {
                          e.preventDefault()
                          const moved = dragged.current
                          if (moved) setTabs((t) => reorder(t, moved, tab.id))
                          setOver("")
                          dragged.current = null
                        }}
                        onDragEnd={() => {
                          dragged.current = null
                          setOver("")
                        }}
                      />
                    }
                  >
                    <SiteIcon tab={tab} />
                    {eligible && (
                      <>
                        <span className="min-w-0 flex-1 truncate">{label}</span>
                        <button
                          type="button"
                          className={`grid size-5 shrink-0 place-items-center rounded-full hover:bg-foreground/10 ${current ? "" : "opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100"}`}
                          aria-label={l("关闭标签页", "Close tab") + " " + label}
                          onClick={(e) => {
                            e.stopPropagation()
                            close([tab.id])
                          }}
                        >
                          <X size={14} />
                        </button>
                      </>
                    )}
                  </ContextMenuTrigger>
                  <ContextMenuContent className="min-w-44">
                    <ContextMenuItem
                      onClick={() => setTabs((t) => addBrowserTab(t, blankTab(tab.url, tab.title), tab.id))}
                    >
                      {l("复制标签页", "Duplicate tab")}
                    </ContextMenuItem>
                    <ContextMenuItem onClick={() => setTabs((t) => togglePin(t, tab.id))}>
                      {tab.pinned ? l("取消固定", "Unpin tab") : l("固定标签页", "Pin tab")}
                    </ContextMenuItem>
                    {eligible && (
                      <>
                        <ContextMenuSeparator />
                        <ContextMenuItem onClick={() => setTabs((t) => newGroup(t, tab.id))}>
                          {l("添加到新组", "Add to new group")}
                        </ContextMenuItem>
                        {groups
                          .filter((g) => g.id !== tab.group)
                          .map((g) => (
                            <ContextMenuItem
                              key={g.id}
                              onClick={() => setTabs((t) => groupTab(t, tab.id, g.id))}
                            >
                              {l("添加到", "Add to") + " " + groupName(g)}
                            </ContextMenuItem>
                          ))}
                        {group && (
                          <ContextMenuItem onClick={() => setTabs((t) => groupTab(t, tab.id))}>
                            {l("移出组", "Remove from group")}
                          </ContextMenuItem>
                        )}
                      </>
                    )}
                    <ContextMenuSeparator />
                    <ContextMenuItem onClick={() => close([tab.id])}>
                      {l("关闭标签页", "Close tab")}
                    </ContextMenuItem>
                    <ContextMenuItem
                      disabled={tabs.items.length === 1}
                      onClick={() => close(tabs.items.filter((t) => t.id !== tab.id).map((t) => t.id))}
                    >
                      {l("关闭其他标签页", "Close other tabs")}
                    </ContextMenuItem>
                    <ContextMenuItem
                      disabled={index === tabs.items.length - 1}
                      onClick={() => close(tabs.items.slice(index + 1).map((t) => t.id))}
                    >
                      {l("关闭右侧标签页", "Close tabs to the right")}
                    </ContextMenuItem>
                    <ContextMenuItem onClick={() => close(tabs.items.map((t) => t.id))}>
                      {l("关闭所有标签页", "Close all tabs")}
                    </ContextMenuItem>
                    <ContextMenuItem
                      disabled={!tabs.closed?.length}
                      onClick={() => setTabs((t) => reopenTab(t))}
                    >
                      {l("重新打开关闭的标签页", "Reopen closed tab")}
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              )}
            </Fragment>
          )
        })}
      </div>
      <button type="button" className={action} aria-label={blank} title={blank} onClick={add}>
        <Plus size={16} />
      </button>
      <Popover
        open={search}
        onOpenChange={(open) => {
          setSearch(open)
          setQuery("")
        }}
      >
        <PopoverTrigger
          className={action}
          aria-label={l("搜索标签页", "Search tabs")}
          title={l("搜索标签页", "Search tabs")}
        >
          <ChevronDown size={16} />
        </PopoverTrigger>
        <PopoverContent data-browser-popup="" align="end" className="max-h-96 w-80 overflow-y-auto p-2">
          <input
            autoFocus
            className="w-full rounded-md border p-2 text-sm"
            placeholder={l("搜索标签页", "Search tabs")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {sections.every((s) => !s.items.length) && (
            <p className="p-3 text-sm text-muted-foreground">{l("无匹配标签页", "No matching tabs")}</p>
          )}
          {sections.map(
            (s) =>
              s.items.length > 0 && (
                <div key={s.label}>
                  <p className="p-2 text-xs text-muted-foreground">{s.label}</p>
                  {s.items.map((t) => (
                    <button
                      className="flex w-full items-center gap-2 rounded-md p-2 text-left text-sm hover:bg-muted"
                      key={t.id}
                      onClick={() => {
                        s.choose(t.id)
                        setSearch(false)
                        setQuery("")
                      }}
                    >
                      <SiteIcon tab={t} />
                      <span className="min-w-0 truncate">{t.title || t.url || blank}</span>
                    </button>
                  ))}
                </div>
              ),
          )}
        </PopoverContent>
      </Popover>
      <div className="flex-1" />
      <div className="mb-1 flex shrink-0 items-center gap-1">
        <PanelSize w={w} panel="browser" />
        <button
          className={action + " mb-0!"}
          aria-label={l("关闭浏览器", "Close browser")}
          title={l("关闭浏览器", "Close browser")}
          onClick={() => w.close("browser")}
        >
          <X size={16} />
        </button>
      </div>
    </header>
  )
}
