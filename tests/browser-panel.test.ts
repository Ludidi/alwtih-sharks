import { expect, test } from "bun:test"
import {
  addBrowserTab,
  blankTab,
  closeBrowserTab,
  groupTab,
  newGroup,
  selectTab,
  closeTabs,
  reopenTab,
  toggleGroup,
  togglePin,
  reorder,
  type Tabs,
  readBrowser,
  saveBrowser,
  webAddress,
} from "../src/workspace/browser-state"
import { readDefaults, pagesOf } from "../src/workspace/default-layout"
import { closePanel, openPanel } from "../src/workspace/layout"

test("browser accepts links, local previews and search but never privileged URLs", () => {
  expect(webAddress("example.org")).toBe("https://example.org/")
  expect(webAddress("localhost:5173")).toBe("http://localhost:5173/")
  expect(webAddress("how to test")).toContain("how%20to%20test")
  for (const input of [
    "tauri://localhost",
    "chrome://extensions",
    "javascript:alert(1)",
    "file:///tmp/test",
    "https://user:pwd@host.com",
    "https://asset.localhost/x",
  ]) {
    expect(() => webAddress(input)).toThrow()
  }
})

test("native browser tabs restore per conversation without reusing a native handle", () => {
  const entries = new Map<string, string>()
  const store = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  }
  const first = blankTab("https://example.org/", "One")
  const second = blankTab("https://example.net/", "Two")
  const tabs = addBrowserTab({ items: [first], active: first.id }, second)
  saveBrowser("a", tabs, store)
  const restored = readBrowser("a", store)
  expect(restored.items.map((t) => t.url)).toEqual([first.url, second.url])
  expect(restored.active).toBe(restored.items[1].id)
  expect(restored.active).not.toBe(second.id)
  expect(readBrowser("b", store).items[0].url).toBe("")
  const remaining = closeBrowserTab(tabs, second.id)
  expect(remaining.active).toBe(first.id)
  expect(closeBrowserTab(remaining, first.id).items[0].url).toBe("")
})

test("device and browser are available in saved production layouts", () => {
  const layout = openPanel(openPanel({ panes: ["chat"] }, "device"), "browser")
  expect(pagesOf(readDefaults(JSON.stringify({ ...layout, solo: false })))).toEqual([
    ["chat", "device"],
    ["browser"],
  ])
  expect(closePanel(layout, "device").panes).toEqual(["chat", "browser"])
})

function fixture(): Tabs {
  const items = ["a", "b", "c"].map((t) => blankTab("https://example.org/" + t, t))
  return { items, active: items[0].id }
}

test("pinning and dragging preserve active tabs and respect the pinned boundary", () => {
  const tabs = fixture()
  const [a, b, c] = tabs.items
  const pinned = togglePin(tabs, b.id)
  expect(reorder(pinned, b.id, c.id).items.map((t) => t.title)).toEqual(["b", "a", "c"])
  const moved = reorder(pinned, c.id, a.id)
  expect(moved.active).toBe(a.id)
  expect(moved.items.map((t) => t.title)).toEqual(["b", "c", "a"])
})

test("group collapse, restore and search selection keep the selected tab visible", () => {
  const tabs = fixture()
  const [a, b, c] = tabs.items
  const created = newGroup(tabs, a.id)
  const group = created.groups![0]
  const joined = groupTab(created, b.id, group.id)
  const hidden = toggleGroup(joined, group.id)
  expect(hidden.active).toBe(c.id)
  let data = ""
  saveBrowser("profile", togglePin(hidden, c.id), {
    setItem: (_, v) => {
      data = v
    },
    removeItem: () => {
      data = ""
    },
  })
  const restored = readBrowser("profile", { getItem: () => data })
  expect(restored.groups?.[0].collapsed).toBe(true)
  expect(restored.items[0].pinned).toBe(true)
  expect(restored.items[1].group).toBe(restored.groups![0].id)
  const shown = selectTab(restored, restored.items[1].id)
  expect(shown.groups?.[0].collapsed).toBe(false)
  const unnamed = togglePin(shown, shown.items[1].id)
  expect(unnamed.items[1].group).toBeUndefined()
})

test("bulk close leaves a new tab and recently closed pages reopen with fresh native ids", () => {
  const tabs = fixture()
  const closed = closeTabs(
    tabs,
    tabs.items.map((t) => t.id),
  )
  expect(closed.items).toHaveLength(1)
  expect(closed.items[0].url).toBe("")
  const reopened = reopenTab(closed, tabs.items[0].id)
  expect(reopened.active).not.toBe(tabs.items[0].id)
  expect(reopened.items[1].title).toBe("a")
  expect(reopened.closed).toHaveLength(2)
})
