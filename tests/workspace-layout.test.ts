import { resolveAtlasBlocks } from "@nyssance/atlas/layout"
import { expect, test } from "bun:test"
import {
  firstCount,
  sessionNavigation,
  chatOnRight,
  canExchange,
  joinFirst,
  dropZone,
  minimum,
  paneWidth,
  dividerPosition,
  dividerCursor,
  readLayout,
  panels,
  openPanel,
  closePanel,
  closeDestination,
  expand,
  restore,
  exchange,
  type Layout,
} from "../src/workspace/layout"
test("defaults support each panel and every ordered pair, with a nonempty fallback", () => {
  for (const first of panels) {
    expect(readLayout(JSON.stringify([first]))).toEqual([first])
    for (const second of panels.filter((p) => p !== first)) {
      expect(readLayout(JSON.stringify([first, second]))).toEqual([first, second])
    }
  }
  for (const s of ["[]", "invalid", '["chat","chat"]', '["missing"]', JSON.stringify(panels)])
    expect(readLayout(s)).toEqual(["chat"])
})
function widths(layout: Layout, screen = 952) {
  const sizes = resolveAtlasBlocks({
    screen,
    nextScreen: 1200,
    blocks: layout.panes.map((name) => ({
      name,
      min: minimum(name),
      width: paneWidth(layout, name, screen, 1200),
    })),
  })
  return layout.panes.map((p) => sizes[p])
}

test("all panel orders support split, independent full pages, explicit swap and restore", () => {
  for (const a of panels)
    for (const b of panels.filter((x) => x !== a)) {
      const c = panels.find((x) => x !== a && x !== b)!
      const pair: Layout = { panes: [a, b] }
      const all = openPanel(pair, c)
      expect(all.panes).toEqual([a, b, c])
      expect(widths(all)).toEqual([476, 476, 1200])
      expect(openPanel(all, b)).toBe(all)
      expect(closePanel(all, c)).toEqual(pair)
      expect(exchange(all, a, b).panes).toEqual([b, a, c])
      expect(restore(all, c, false)).toBe(all)
      expect(restore(all, c, false, b).panes).toEqual([a, c, b])
      const detached = expand(all, a)
      expect(detached.panes).toEqual([b, a, c])
      expect(widths(detached)).toEqual([952, 1200, 1200])
      expect(exchange(detached, c, b).panes).toEqual([c, a, b])
      expect(widths(restore(detached, c, false))).toEqual([476, 476, 1200])
      const vacancy = closePanel(all, a)
      expect(widths(vacancy)).toEqual([952, 1200])
      expect(openPanel(vacancy, c)).toBe(vacancy)
      expect(openPanel(vacancy, a).panes[2]).toBe(c)
      expect(closePanel({ panes: [b] }, b).panes).toEqual(["chat"])
    }
})

test("a new tool opens opposite chat, respecting the remembered side", () => {
  expect(openPanel({ panes: ["chat"] }, "files", true).panes).toEqual(["files", "chat"])
  expect(openPanel({ panes: ["chat"] }, "terminal", false).panes).toEqual(["chat", "terminal"])
  expect(restore({ panes: ["terminal", "chat"], solo: true }, "chat", true).panes).toEqual([
    "terminal",
    "chat",
  ])
})

test("divider cursor points away from each limit and resets between them", () => {
  const layout: Layout = { panes: ["chat", "files"] }
  expect(dividerCursor(layout, 1000)).toBe("ew-resize")
  expect(dividerCursor({ ...layout, ratio: 0.32 }, 1000)).toBe("e-resize")
  expect(dividerCursor({ ...layout, ratio: 0.6 }, 1000)).toBe("w-resize")
  expect(dividerCursor({ ...layout, ratio: 0.6 }, 1200)).toBe("ew-resize")
  expect(dividerCursor(layout, 720)).toBe("e-resize")
})

test("moving to the next screen requires 100px beyond the minimum width for every panel", () => {
  const layout: Layout = { panes: ["chat", "files", "terminal"] }
  expect(dividerPosition(layout, 1000, 50)).toEqual({ ratio: 0.32, progress: 0, commit: false })
  expect(dividerPosition(layout, 1000, 608)).toEqual({ ratio: 0.6, progress: 0, commit: false })
  for (const right of panels) {
    const pair: Layout = { panes: [right === "chat" ? "terminal" : "chat", right] }
    const edge = 1000 - minimum(right)
    const threshold = 100
    expect(dividerPosition(pair, 1000, edge + threshold).progress).toBe(1)
    expect(dividerPosition(pair, 1000, edge + threshold).commit).toBe(true)
    expect(dividerPosition(pair, 1000, edge + threshold - 1).commit).toBe(false)
    expect(dividerPosition(pair, 1000, edge).progress).toBe(0)
  }
  expect(widths({ ...layout, ratio: 0.95 }, 1000)).toEqual([600, 400, 1200])
  expect(firstCount(layout, 700)).toBe(1)
  expect(widths(layout, 700)).toEqual([700, 1200, 1200])
  expect(widths(layout, 720)).toEqual([320, 400, 1200])
})

test("both sides return to their exact positions and width after expand or close", () => {
  for (const left of panels)
    for (const right of panels.filter((p) => p !== left)) {
      const extra = panels.find((p) => p !== left && p !== right)!
      const initial: Layout = { panes: [left, right, extra], ratio: 0.44 }
      for (const tool of [left, right]) {
        const full = expand(initial, tool)
        const restored = restore(full, tool, !chatOnRight(initial))
        expect(restored.panes).toEqual(initial.panes)
        expect(widths(restored)).toEqual(widths(initial))
        const reopened = openPanel(closePanel(initial, tool), tool)
        expect(reopened.panes).toEqual(initial.panes)
        expect(widths(reopened)).toEqual(widths(initial))
      }
    }
})

test("separate sessions retain different chat sides even after opening other tools", () => {
  const a = closePanel({ panes: ["files", "chat"] }, "files")
  const b = closePanel({ panes: ["chat", "files"] }, "files")
  expect(openPanel(a, "terminal").panes).toEqual(["terminal", "chat"])
  expect(openPanel(b, "terminal").panes).toEqual(["chat", "terminal"])
  expect(openPanel(a, "terminal").panes).toEqual(["terminal", "chat"])
})

test("overview uses legal targets for narrow layouts and does not replace the other page", () => {
  const pair: Layout = { panes: ["chat", "terminal", "files"] }
  expect(canExchange(pair, "files", "chat", 700)).toBe(false)
  expect(dropZone(pair, "files", "terminal", 700, 0.9)).toBeNull()
  expect(dropZone(pair, "files", "terminal", 720, 0.9)).toBe("swap")
  expect(dropZone(pair, "chat", "chat", 900, 0.5)).toBeNull()
  const solo: Layout = { ...pair, solo: true }
  expect(dropZone(solo, "files", "chat", 710, 0.1)).toBe("swap")
  expect(joinFirst(solo, "files", "left", 710)).toBe(solo)
  expect(dropZone(solo, "files", "chat", 900, 0.1)).toBe("left")
  expect(dropZone(solo, "files", "chat", 900, 0.5)).toBe("swap")
  expect(dropZone(solo, "files", "chat", 900, 0.9)).toBe("right")
  expect(joinFirst(solo, "files", "left", 900).panes).toEqual(["files", "chat", "terminal"])
  expect(joinFirst(solo, "files", "right", 900).panes).toEqual(["chat", "files", "terminal"])
  expect(widths(joinFirst(solo, "files", "right", 900), 900)).toEqual([450, 450, 1200])
  expect(joinFirst(pair, "files", "right", 900)).toBe(pair)
})

test("browser and device keep later pages full width across moves", () => {
  const layout: Layout = { panes: ["chat", "files", "terminal", "browser", "device"], ratio: 0.4 }
  expect(widths(layout, 1000)).toEqual([400, 600, 1200, 1200, 1200])
  const detached = expand(layout, "files")
  expect(detached.panes).toEqual(["chat", "files", "terminal", "browser", "device"])
  expect(widths(detached, 1000)).toEqual([1000, 1200, 1200, 1200, 1200])
  expect(joinFirst(detached, "device", "left", 1000).panes).toEqual([
    "device",
    "chat",
    "files",
    "terminal",
    "browser",
  ])
})

test("close stays on the same page, or selects the last surviving page", () => {
  const all: Layout = { panes: ["chat", "files", "terminal", "browser", "device"] }
  const target = (l: Layout, p: Layout["panes"][number]) => closeDestination(l, p, closePanel(l, p))
  for (const layout of [all, { ...all, solo: true }]) {
    expect(target(layout, "terminal")).toBe("browser")
    expect(target(layout, "browser")).toBe("device")
    expect(target(layout, "device")).toBe("browser")
  }
  expect(target(all, "files")).toBe("chat")
  expect(target({ panes: ["files", "chat", "terminal"] }, "files")).toBe("chat")
  expect(target({ panes: ["files"] }, "files")).toBe("chat")
})

test("switching projects carries the complete layout and keeps the active screen", () => {
  const layout: Layout = { panes: ["terminal", "files", "chat", "browser"], ratio: 0.42, chatRight: true }
  const current = { cwd: "/one", layout, region: "browser" }
  const result = sessionNavigation("project", current, "/two")
  expect(result.layout).toBe(layout)
  expect(result.target).toBe("browser")
  expect(widths(result.layout!, 1000)).toEqual([420, 580, 1200, 1200])
  const detached = expand(layout, "files")
  const project = sessionNavigation("project", { ...current, layout: detached, region: "chat" }, "/two")
  expect(project.layout).toBe(detached)
  expect(project.target).toBe("chat")
  expect(restore(project.layout!, "files", false).panes).toEqual(layout.panes)
})

test("cross-project history retains layout but navigates to chat, while same-project history keeps session memory", () => {
  const layout: Layout = { panes: ["terminal", "chat"], solo: true }
  const current = { cwd: "/one", layout, region: "terminal" }
  expect(sessionNavigation("history", current, "/two")).toEqual({ layout, target: "chat" })
  expect(sessionNavigation("history", current, "/one")).toEqual({ layout: undefined, target: "chat" })
  expect(sessionNavigation("startup", null)).toEqual({ layout: undefined, target: null })
  expect(sessionNavigation("chat", current, "/two")).toEqual({ layout: undefined, target: "chat" })
  expect(sessionNavigation("project", current, "/two").layout?.panes).not.toContain("files")
})

test("closing terminal in a narrow window keeps the user's split preference on resize", () => {
  for (const solo of [true, false]) {
    const saved: Layout = { panes: ["chat", "files", "terminal"], solo, ratio: 0.44 }
    const narrow = { ...saved, solo: firstCount(saved, 660) === 1 }
    const remaining = closePanel(saved, "terminal")
    expect(closeDestination(narrow, "terminal", remaining)).toBe("files")
    expect(firstCount(remaining, 660)).toBe(1)
    expect(widths(remaining, 1000)).toEqual(solo ? [1000, 1200] : [440, 560])
  }
})

test("opening a new tool in a narrow window preserves the requested split even if another pair fits", () => {
  for (const panes of [
    ["chat", "files"],
    ["files", "chat"],
  ] as const) {
    const initial: Layout = { panes: [...panes], ratio: 0.43, solo: false }
    for (const budget of [600, 680]) {
      expect(firstCount(initial, budget)).toBe(1)
      const next = openPanel(initial, "browser", chatOnRight(initial), budget)
      expect(next).toEqual({ ...initial, panes: [...panes, "browser"] })
      expect(firstCount(next, 1000)).toBe(2)
      expect(paneWidth(next, panes[0], 1000, 1200)).toBe(430)
    }
  }
})

test("a user-detached pair stays apart after adding another page in a narrow window", () => {
  const detached = expand({ panes: ["chat", "files"], ratio: 0.45 }, "files")
  const next = openPanel(detached, "terminal", false, 600)
  expect(next).toEqual({ ...detached, panes: ["chat", "files", "terminal"] })
  expect(firstCount(next, 1000)).toBe(1)
})

test("new chats inherit the current layout and focus chat, startup still reads defaults", () => {
  const current = {
    layout: { panes: ["files", "chat", "terminal"], ratio: 0.46 } as Layout,
    region: "terminal",
    cwd: "/a",
  }
  expect(sessionNavigation("new", current, "/a")).toEqual({ layout: current.layout, target: "chat" })
  expect(sessionNavigation("new", current, "/b")).toEqual({ layout: current.layout, target: "chat" })
  expect(sessionNavigation("startup", current)).toEqual({ layout: undefined, target: null })
})
