import { expect, test } from "bun:test"
import {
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
import { firstCount, panels } from "../src/workspace/layout"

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

test("Saved layouts can open without Chat", () => {
  const single = readDefaults('["files"]')
  expect(pagesOf(single)).toEqual([["files"]])
  const multi = readDefaults('{"panes":["terminal","files"],"solo":false}')
  expect(pagesOf(multi)).toEqual([["terminal", "files"]])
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
  expect(prefs).toEqual({ remember: true, pinned: ["chat"], first: "last" })
  const last = snapshotLayout({ panes: ["terminal", "chat", "browser"], ratio: 0.62 }, 275)
  const next = startupLayout({ ...prefs, pinned: [] }, last)
  expect(next).toEqual(last)
  expect(firstCount(next, 600)).toBe(1)
  expect(firstCount(next, 1000)).toBe(2)
})

test("open pins first in pin order and preserve remaining tools without duplicates", () => {
  const last = snapshotLayout({ panes: ["files", "chat", "terminal"], ratio: 0.48 }, 248)
  const next = startupLayout(
    { remember: true, pinned: ["chat", "device", "files", "browser"], first: "last" },
    last,
  )
  expect(pagesOf(next)).toEqual([["chat", "device"], ["files"], ["browser"], ["terminal"]])
  expect(next.treeWidth).toBe(248)
  expect(last.panes).toEqual(["files", "chat", "terminal"])
})

test("disabling memory opens only pinned tools ignoring stale widths", () => {
  const last = snapshotLayout({ panes: ["terminal", "files", "chat"], ratio: 0.42 }, 244)
  expect(startupLayout({ remember: false, pinned: ["chat", "browser"], first: "split" }, last)).toEqual({
    panes: ["chat", "browser"],
    solo: false,
  })
  expect(startupLayout({ remember: false, pinned: ["chat"], first: "split" }, last)).toEqual(factoryLayout())
})

test("first screen override does not change which tools open", () => {
  const last = readDefaults('{"panes":["chat","terminal","browser"],"solo":true}')
  const pair = startupLayout({ ...defaultPreferences(), first: "split" }, last)
  expect(pagesOf(pair)).toEqual([["chat", "terminal"], ["browser"]])
  expect(startupLayout({ ...defaultPreferences(), first: "single" }, pair)).toEqual(last)
})

test("legacy fixed layouts become startup pins; unknown and duplicate ids are removed", () => {
  const old = readDefaults('{"panes":["files","chat","device"],"solo":false}')
  expect(preferencesForLayout(old, true)).toEqual({ remember: true, pinned: old.panes, first: "split" })
  expect(readPreferences('{"pinned":["files","testA","files","other"],"first":"bad"}', panels)).toEqual({
    remember: true,
    pinned: ["files"],
    first: "last",
  })
  expect(readPreferences("bad")).toEqual(defaultPreferences())
  expect(readPreferences('{"pinned":[]}').pinned).toEqual([])
})

test("Chat can be unpinned without being inserted on save or restore", () => {
  const saved = snapshotLayout({ panes: ["browser", "files"], ratio: 0.52 }, 242)
  const last = readDefaults(JSON.stringify(saved))
  const prefs = readPreferences('{"remember":true,"pinned":["terminal"]}')
  expect(preferencesForLayout(last, true).pinned).toEqual(["browser", "files"])
  expect(startupLayout(prefs, last).panes).toEqual(["terminal", "browser", "files"])
  expect(startupLayout({ ...prefs, remember: false }, last).panes).toEqual(["terminal"])
  expect(startupLayout({ ...prefs, pinned: [], remember: false }, last)).toEqual(factoryLayout())
  expect(startupLayout({ ...prefs, pinned: [] }, last)).toEqual(last)
  expect(startupLayout(prefs, factoryLayout()).panes).toEqual(["terminal", "chat"])
})

test("repinning moves a panel to the end of the saved pin order", () => {
  const prefs = defaultPreferences()
  const next = togglePin(togglePin(prefs, "browser"), "files")
  const unpinned = togglePin(next, "chat")
  expect(unpinned.pinned).toEqual(["browser", "files"])
  const saved = readPreferences(JSON.stringify(togglePin(unpinned, "chat")))
  expect(saved.pinned).toEqual(["browser", "files", "chat"])
  expect(prefs.pinned).toEqual(["chat"])
  expect(startupLayout({ ...unpinned, remember: false }, factoryLayout()).panes).toEqual(["browser", "files"])
})
