import {
  groupColors,
  insertAfter,
  joinGroup,
  leaveGroup,
  loadTabs,
  moveTab,
  pinTab,
  resolveAddress,
  saveTabs,
  settleGroup,
  usedGroups,
  type TabGroup,
} from "@alwith/module-browser/core"

export function webAddress(input: string, zh = false) {
  const invalid = zh ? "仅支持 HTTP 和 HTTPS 网址" : "Only HTTP and HTTPS addresses are supported"
  const url = new URL(
    resolveAddress(input.trim(), undefined, {
      webOnly: invalid,
      noCredentials: zh ? "网址不能包含登录凭据" : "Remove credentials from the address",
    }),
  )
  if (!validPage(url.href)) throw Error(invalid)
  return url.href
}

export function validPage(url: string) {
  try {
    const page = new URL(url)
    return (
      ["http:", "https:"].includes(page.protocol) &&
      !page.username &&
      !page.password &&
      !["tauri.localhost", "asset.localhost"].includes(page.hostname)
    )
  } catch {
    return false
  }
}

export type Tab = {
  id: string
  url: string
  title: string
  loading?: boolean
  group?: string
  pinned?: boolean
}
export type Tabs = { items: Tab[]; active: string; groups?: TabGroup[]; closed?: Tab[] }
export const blankTab = (url = "", title = ""): Tab => ({ id: crypto.randomUUID(), title, url })

export function readBrowser(session: string, storage: Pick<Storage, "getItem">): Tabs {
  const saved = loadTabs({ getItem: (key) => storage.getItem(key + "." + session) })
  const groups = (saved?.groups ?? []).map((group) => ({ ...group, id: crypto.randomUUID() }))
  const items: Tab[] =
    saved?.tabs.map((tab) => ({
      ...blankTab(validPage(tab.url) ? tab.url : "", tab.title),
      pinned: tab.pinned,
      group: tab.group === undefined ? undefined : groups[tab.group]?.id,
    })) ?? []
  if (!items.length) items.push(blankTab())
  return selectTab({ items, groups, active: items[0].id }, (items[saved?.selected ?? 0] ?? items[0]).id)
}

export function saveBrowser(session: string, tabs: Tabs, storage: Pick<Storage, "setItem" | "removeItem">) {
  saveTabs(
    tabs.items.map((tab) => ({ ...tab, bound: false })),
    tabs.items.findIndex((t) => t.id === tabs.active),
    {
      setItem: (key, value) => storage.setItem(key + "." + session, value),
      removeItem: (key) => storage.removeItem(key + "." + session),
    },
    tabs.groups,
  )
}

export function selectTab(tabs: Tabs, id: string): Tabs {
  const target = tabs.items.find((t) => t.id === id)
  if (!target) return tabs
  const groups = usedGroups(tabs.groups ?? [], tabs.items).map((g) =>
    g.id === target.group && g.collapsed ? { ...g, collapsed: false } : g,
  )
  return { ...tabs, active: id, groups }
}

export function addBrowserTab(tabs: Tabs, tab: Tab, after = tabs.active): Tabs {
  const items = settleGroup(insertAfter(tabs.items, after, tab), tab.id)
  return selectTab({ ...tabs, items }, tab.id)
}

export function closeTabs(tabs: Tabs, ids: string[]): Tabs {
  const removed = new Set(ids)
  const items = tabs.items.filter((t) => !removed.has(t.id))
  if (items.length === tabs.items.length) return tabs
  const closed = [
    ...tabs.items.filter((t) => removed.has(t.id) && t.url).reverse(),
    ...(tabs.closed ?? []),
  ].slice(0, 25)
  const at = tabs.items.findIndex((t) => t.id === tabs.active)
  if (!items.length) items.push(blankTab())
  const next = removed.has(tabs.active) ? items[Math.min(at, items.length - 1)].id : tabs.active
  return selectTab({ ...tabs, items, closed }, next)
}

export function closeBrowserTab(tabs: Tabs, id: string): Tabs {
  return closeTabs(tabs, [id])
}

export function reopenTab(tabs: Tabs, id?: string): Tabs {
  const closed = tabs.closed ?? []
  const found = id ? closed.find((t) => t.id === id) : closed[0]
  if (!found) return tabs
  return addBrowserTab(
    { ...tabs, closed: closed.filter((t) => t !== found) },
    blankTab(found.url, found.title),
  )
}

export function reorder(tabs: Tabs, from: string, to: string): Tabs {
  const items = settleGroup(moveTab(tabs.items, from, to), from)
  return selectTab({ ...tabs, items }, tabs.active)
}

export function togglePin(tabs: Tabs, id: string): Tabs {
  const pinned = !tabs.items.find((t) => t.id === id)?.pinned
  const items = pinTab(leaveGroup(tabs.items, id), id, pinned)
  return selectTab({ ...tabs, items }, tabs.active)
}

export function groupTab(tabs: Tabs, id: string, group?: string): Tabs {
  const items = group ? joinGroup(tabs.items, id, group) : leaveGroup(tabs.items, id)
  return selectTab({ ...tabs, items }, tabs.active)
}

export function newGroup(tabs: Tabs, id: string): Tabs {
  const groups = tabs.groups ?? []
  const group = { id: crypto.randomUUID(), title: "", color: groupColors[groups.length % groupColors.length] }
  return groupTab({ ...tabs, groups: [...groups, group] }, id, group.id)
}

export function toggleGroup(tabs: Tabs, id: string): Tabs {
  const groups = (tabs.groups ?? []).map((g) => (g.id === id ? { ...g, collapsed: !g.collapsed } : g))
  const visible = tabs.items.filter((t) => !groups.some((g) => g.id === t.group && g.collapsed))
  const next = { ...tabs, groups }
  if (!visible.length) return addBrowserTab(next, blankTab(), tabs.items.at(-1)!.id)
  return visible.some((t) => t.id === tabs.active) ? next : { ...next, active: visible[0].id }
}
