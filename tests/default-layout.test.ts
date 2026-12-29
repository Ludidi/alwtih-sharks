import { expect, test } from "bun:test"
import {
  retainPinSlots,
  togglePin,
  defaultPreferences,
  preferencesForLayout,
  readPreferences,
  factoryLayout,
  pagesOf,
  snapshotLayout,
  startupLayout,
  readDefaults,
} from "../src/workspace/default-layout"
import { firstCount, panels, closePanel, openPanel } from "../src/workspace/layout"

test("old selections migrate without appending test panels, invalid selections stay usable", () => {
  expect(readDefaults('["files","chat"]')).toEqual({ panes: ["files", "chat"], solo: false })
  for (const value of [
    null,
    "invalid",
    '{"panes":[],"solo":true}',
    '{"panes":["chat","chat"],"solo":false}',
    '{"panes":["abc"],"solo":true}',
  ])
    expect(readDefaults(value)).toEqual({ panes: ["chat"], solo: true })
})

test("retired A/B panels are filtered without merging unrelated pages", () => {
  const raw = '{"panes":["testA","terminal","testB","chat","files"],"solo":false}'
  expect(pagesOf(readDefaults(raw))).toEqual([["terminal"], ["chat"], ["files"]])
  expect(readDefaults('{"panes":["testA","testB"],"solo":true}')).toEqual(factoryLayout())
  const split = readDefaults(
    '{"panes":["chat","files","testB","browser"],"solo":false,"previousPair":["chat","testA"]}',
  )
  expect(pagesOf(split)).toEqual([["chat", "files"], ["browser"]])
  expect(split.previousPair).toBeUndefined()
})

test("Legacy layouts missing Chat are repaired at startup without breaking an existing split", () => {
  const single = readDefaults('["files"]')
  expect(pagesOf(startupLayout(defaultPreferences(), single))).toEqual([["chat"], ["files"]])
  const multi = readDefaults('{"panes":["terminal","files"],"solo":false}')
  expect(pagesOf(startupLayout(defaultPreferences(), multi))).toEqual([["terminal", "files"], ["chat"]])
})

test("reset restores exactly one Chat screen", () => {
  const reset = factoryLayout()
  expect(reset).toEqual({ panes: ["chat"], solo: true })
  expect(pagesOf(readDefaults(JSON.stringify(reset)))).toEqual([["chat"]])
})

test("startup geometry rejects invalid sizes and restores the previous pair", () => {
  const layout = snapshotLayout(
    { panes: ["terminal", "chat"], solo: true, previousPair: ["chat", "terminal"], ratio: 0.4 },
    220,
  )
  expect(readDefaults(JSON.stringify(layout))).toEqual(JSON.parse(JSON.stringify(layout)))
  expect(readDefaults('{"panes":["chat"],"solo":true,"treeWidth":-50,"ratio":8}')).toEqual(factoryLayout())
})

test("startup defaults remember the last layout, preserving order and preferred geometry", () => {
  const prefs = readPreferences(null)
  expect(prefs).toEqual({ remember: true, pinned: [] })
  const last = snapshotLayout({ panes: ["terminal", "chat", "browser"], ratio: 0.62 }, 275)
  const next = startupLayout({ ...prefs, pinned: [] }, last)
  expect(next).toEqual(last)
  expect(firstCount(next, 600)).toBe(1)
  expect(firstCount(next, 1000)).toBe(2)
})

test("only append missing pins and keep the most recent split", () => {
  const last = snapshotLayout({ panes: ["files", "chat", "terminal"], ratio: 0.48 }, 248)
  const next = startupLayout({ remember: true, pinned: ["chat", "device", "files", "browser"] }, last)
  expect(pagesOf(next)).toEqual([["files", "chat"], ["terminal"], ["device"], ["browser"]])
  expect(next.treeWidth).toBe(248)
  expect(last.panes).toEqual(["files", "chat", "terminal"])
})

test("Chat and pinned panels open with memory off, preserving pair order and geometry", () => {
  const last = snapshotLayout({ panes: ["terminal", "files", "chat"], ratio: 0.42 }, 244)
  expect(startupLayout({ remember: false, pinned: ["files", "terminal"] }, last)).toEqual({
    ...last,
    panes: ["terminal", "files", "chat"],
  })
  expect(pagesOf(startupLayout({ remember: false, pinned: ["chat", "files"] }, last))).toEqual([
    ["files"],
    ["chat"],
  ])
})

test("legacy first screen override no longer changes the latest layout", () => {
  const last = readDefaults('{"panes":["terminal","chat","browser"],"solo":true}')
  expect(startupLayout(readPreferences('{"pinned":["chat"],"first":"split"}'), last)).toEqual(last)
})

test("temporary closures retain pinned slots, unpinning excludes closed tools", () => {
  const last = readDefaults('{"panes":["files","chat","terminal","browser"],"solo":false,"ratio":0.4}')
  const prefs = readPreferences('{"pinned":["terminal","files","chat"]}')
  const saved = retainPinSlots({ ...last, panes: ["chat", "browser"], solo: true }, last, prefs.pinned)
  const restored = readDefaults(JSON.stringify(saved))
  expect(startupLayout(prefs, restored)).toEqual(last)
  expect(pagesOf(startupLayout({ ...prefs, pinned: [] }, restored))).toEqual([["chat"], ["browser"]])
  const changed = retainPinSlots({ ...last, panes: ["browser", "chat"] }, restored, prefs.pinned)
  expect(pagesOf(startupLayout(prefs, changed))[0]).toEqual(["browser", "chat"])
})

test("legacy fixed layouts become startup pins; unknown and duplicate ids are removed", () => {
  const old = readDefaults('{"panes":["files","chat","device"],"solo":false}')
  expect(preferencesForLayout(old, true)).toEqual({ remember: true, pinned: ["files", "chat", "device"] })
  expect(readPreferences('{"pinned":["files","testA","files","other"],"first":"bad"}', panels)).toEqual({
    remember: true,
    pinned: ["files"],
  })
  expect(readPreferences("bad")).toEqual(defaultPreferences())
  expect(readPreferences('{"pinned":[]}').pinned).toEqual([])
})

test("Chat is always present, including when pins are cleared and memory is disabled", () => {
  const last = readDefaults('{"panes":["browser","chat","files"],"solo":false}')
  const prefs = readPreferences('{"remember":false,"pinned":["chat","files"]}')
  expect(prefs.pinned).toEqual(["chat", "files"])
  const unpinned = togglePin(prefs, "chat")
  expect(unpinned.pinned).toEqual(["files"])
  expect(readPreferences(JSON.stringify(togglePin(unpinned, "chat"))).pinned).toEqual(["files", "chat"])
  expect(startupLayout(unpinned, last)).toEqual(startupLayout(prefs, last))
  expect(pagesOf(startupLayout(prefs, last))).toEqual([["chat"], ["files"]])
  expect(startupLayout(togglePin(unpinned, "files"), last)).toEqual(factoryLayout())
  expect(startupLayout({ ...prefs, remember: true }, last)).toEqual(last)
})

test("repinning a tool leaves the current panel positions unchanged", () => {
  const prefs = defaultPreferences()
  const next = togglePin(togglePin(prefs, "browser"), "files")
  const saved = readPreferences(JSON.stringify(togglePin(togglePin(next, "browser"), "browser")))
  expect(saved.pinned).toEqual(["files", "browser"])
  expect(prefs.pinned).toEqual([])
  const last = readDefaults('{"panes":["browser","chat","files"],"solo":false}')
  expect(startupLayout(saved, last)).toEqual(last)
})

test("closing a pinned solo first page keeps its position before later pages", () => {
  const last = readDefaults('{"panes":["files","chat","browser"],"solo":true}')
  const saved = retainPinSlots({ panes: ["chat", "browser"], solo: true }, last, ["files"])
  expect(startupLayout({ remember: true, pinned: ["files"] }, saved)).toEqual(last)
})

test("temporary replacements only yield their slot if filtered at startup", () => {
  for (const pair of [
    ["files", "chat"],
    ["chat", "files"],
  ] as const) {
    const original = readDefaults(
      JSON.stringify({ panes: [...pair, "terminal"], solo: false, ratio: 0.43, treeWidth: 194 }),
    )
    const prefs = readPreferences('{"remember":false,"pinned":["files","terminal"]}')
    const live = closePanel(original, "files")
    const saved = retainPinSlots(snapshotLayout(live, 194), original, prefs.pinned)
    const replacement = openPanel(live, "browser")
    const next = snapshotLayout({ ...replacement, ratio: 0.6 }, 194)
    const stored = readDefaults(JSON.stringify(retainPinSlots(next, saved, prefs.pinned)))
    const last = readDefaults(JSON.stringify(retainPinSlots(next, stored, prefs.pinned)))
    const restored = startupLayout(prefs, last)
    expect(pagesOf(restored)).toEqual([[...pair], ["terminal"]])
    expect(restored.ratio).toBe(0.43)
    expect(restored.treeWidth).toBe(194)
    expect(pagesOf(startupLayout({ ...prefs, remember: true }, last))[0]).toEqual(
      replacement.panes.slice(0, 2),
    )
    expect(startupLayout(togglePin(prefs, "browser"), last).ratio).toBe(0.6)
    expect(pagesOf(startupLayout(togglePin(prefs, "files"), last))).toEqual([["chat"], ["terminal"]])
    expect(pagesOf(next)[0]).toEqual(replacement.panes.slice(0, 2))
  }
})
