import { expect, test } from "bun:test"
import {
  assignPanel,
  factoryLayout,
  pagesOf,
  positionPanel,
  snapshotLayout,
  startupLayout,
  readDefaults,
  removeDefault,
  setFirstSplit,
  type DefaultLayout,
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

test("switching split modes preserves order and all later panels", () => {
  const single = readDefaults(null)
  const pair = setFirstSplit(single, true)
  expect(pagesOf(pair)).toEqual([["chat", "files"]])
  const layout: DefaultLayout = { panes: ["terminal", "files", "chat"], solo: true }
  const split = setFirstSplit(layout, true)
  expect(pagesOf(split)).toEqual([["terminal", "files"], ["chat"]])
  expect(setFirstSplit(split, false)).toEqual(layout)
  expect(removeDefault(split, "files")).toEqual({ panes: ["terminal", "chat"], solo: true })
  expect(removeDefault(single, "chat")).toBe(single)
})

test("assigning a used panel swaps slots and an unused one replaces only that slot", () => {
  const layout = readDefaults('["terminal","chat"]')
  expect(assignPanel(layout, "chat", "terminal").panes).toEqual(["chat", "terminal"])
  expect(assignPanel(layout, "terminal", "files").panes).toEqual(["files", "chat"])
})

test("development layouts round-trip, production filters A/B without silently merging later screens", () => {
  const layout: DefaultLayout = { panes: ["testA", "terminal", "testB", "chat", "files"], solo: false }
  const raw = JSON.stringify(layout)
  expect(readDefaults(raw, [...panels, "testA", "testB"])).toEqual(layout)
  expect(pagesOf(readDefaults(raw, panels))).toEqual([["terminal"], ["chat"], ["files"]])
  expect(readDefaults('{"panes":["testA"],"solo":true}', panels)).toEqual({ panes: ["chat"], solo: true })
})

test("Chat is required but can move, including for old layouts and development tools", () => {
  const single = readDefaults('["files"]')
  expect(pagesOf(single)).toEqual([["files"], ["chat"]])
  const multi = readDefaults('{"panes":["terminal","files"],"solo":false}')
  expect(pagesOf(multi)).toEqual([["terminal", "files"], ["chat"]])
  expect(removeDefault(multi, "chat")).toBe(multi)
  expect(assignPanel(single, "chat", "terminal")).toBe(single)
  expect(assignPanel(single, "chat", "files").panes).toEqual(["chat", "files"])
  expect(
    readDefaults('{"panes":["testA","testB"],"solo":true}', [...panels, "testA", "testB"]).panes,
  ).toEqual(["testA", "testB", "chat"])
})

test("reset restores exactly one Chat screen even with development tools enabled", () => {
  const reset = factoryLayout()
  expect(reset).toEqual({ panes: ["chat"], solo: true })
  expect(pagesOf(readDefaults(JSON.stringify(reset), [...panels, "testA", "testB"]))).toEqual([["chat"]])
  expect(setFirstSplit(reset, true).panes).toEqual(["chat", "files"])
})

test("last layout falls back to legacy defaults and keeps fixed settings independent", () => {
  const fixed = JSON.stringify({ panes: ["terminal", "chat"], solo: true, treeWidth: 233 })
  const live = snapshotLayout({ panes: ["files", "chat", "terminal"], ratio: 0.61 }, 258)
  const last = JSON.stringify(live)
  expect(startupLayout("last", null, fixed)).toEqual(JSON.parse(fixed))
  expect(startupLayout("fixed", last, fixed)).toEqual(JSON.parse(fixed))
  expect(startupLayout("last", last, fixed)).toEqual(JSON.parse(last))
  expect(firstCount(live, 600)).toBe(1)
  expect(firstCount(startupLayout("last", last, fixed), 1000)).toBe(2)
  expect(startupLayout("fixed", last, null)).toEqual(factoryLayout())
})

test("fixed placement inserts, swaps and removes without losing Chat or saved widths", () => {
  const split = snapshotLayout({ panes: ["chat", "terminal"], ratio: 0.62 }, 250)
  const triple = positionPanel(split, "files", 1)
  expect(pagesOf(triple)).toEqual([["chat", "files"], ["terminal"]])
  const changed = positionPanel(triple, "terminal", 0)
  expect(pagesOf(changed)).toEqual([["terminal", "files"], ["chat"]])
  expect(positionPanel(changed, "chat", -1)).toBe(changed)
  expect(positionPanel(changed, "files", -1)).toMatchObject({
    panes: ["terminal", "chat"],
    solo: true,
    treeWidth: 250,
  })
  expect(changed.ratio).toBe(0.62)
  expect(split.panes).toEqual(["chat", "terminal"])
})

test("startup geometry rejects invalid sizes and restores the previous pair", () => {
  const layout = snapshotLayout(
    { panes: ["terminal", "chat"], solo: true, previousPair: ["chat", "terminal"], ratio: 0.4 },
    220,
  )
  expect(readDefaults(JSON.stringify(layout))).toEqual(JSON.parse(JSON.stringify(layout)))
  expect(readDefaults('{"panes":["chat"],"solo":true,"treeWidth":-50,"ratio":8}')).toEqual(factoryLayout())
})
