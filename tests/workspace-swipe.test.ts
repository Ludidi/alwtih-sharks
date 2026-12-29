import { expect, test } from "bun:test"
import {
  sharkPreference,
  defaultDistances,
  readDistances,
  swipeGesture,
  swipePreference,
  swipeTarget,
  swipeProgress,
  verticalTarget,
  verticalSwipe,
} from "../src/workspace/swipe"

const wheel = {
  timeStamp: 0,
  deltaX: 120,
  deltaY: 0,
  deltaMode: 0,
  altKey: false,
  ctrlKey: false,
  shiftKey: false,
  metaKey: false,
}
const free = () => false

test("old enabled defaults to Option/Alt, disabled stays disabled and saved choices take priority", () => {
  expect(swipePreference(null, null)).toBe("alt")
  expect(swipePreference(null, "true")).toBe("alt")
  expect(swipePreference(null, "false")).toBe("off")
  expect(swipePreference("two", "false")).toBe("two")
  expect(swipePreference("off", "true")).toBe("off")
})

test("both macOS Option and Windows Alt select the modified horizontal gesture", () => {
  for (const mode of ["two", "alt", "off"] as const) {
    for (const altKey of [true, false]) {
      const gesture = swipeGesture(mode)
      gesture.move({ ...wheel, altKey }, free)
      expect(gesture.release()).toBe((altKey ? mode === "alt" : mode === "two") ? 1 : 0)
    }
  }
})

test("a swipe can pass the threshold, retreat and re-arm before release", () => {
  const g = swipeGesture("two")
  expect(g.move({ ...wheel, deltaX: 119 }, free)?.armed).toBe(false)
  expect(g.move({ ...wheel, deltaX: 1 }, free)?.armed).toBe(true)
  expect(g.move({ ...wheel, deltaX: -40 }, free)?.armed).toBe(false)
  expect(g.release()).toBe(0)
  expect(g.move({ ...wheel, deltaX: -130 }, free)?.armed).toBe(true)
  expect(g.move({ ...wheel, deltaX: 30 }, free)?.armed).toBe(false)
  expect(g.move({ ...wheel, deltaX: -21 }, free)?.armed).toBe(true)
  expect(g.release()).toBe(-1)
  expect(g.release()).toBe(0)
})

test("respect content scrolling, modifiers, axis lock and cancellation", () => {
  for (const event of [
    { deltaY: 70 },
    { shiftKey: true },
    { ctrlKey: true },
    { metaKey: true },
    { deltaMode: 1 },
  ]) {
    const g = swipeGesture("two")
    expect(g.move({ ...wheel, ...event }, free)).toBeNull()
    expect(g.move(wheel, free)).toBeNull()
    expect(g.release()).toBe(0)
  }
  expect(swipeGesture("two").move(wheel, () => true)).toBeNull()
  expect(swipeGesture("alt").move({ ...wheel, altKey: true }, () => true)?.armed).toBe(true)
  const g = swipeGesture("two")
  g.move(wheel, free)
  g.reject()
  expect(g.release()).toBe(0)
  g.move(wheel, free)
  expect(g.move({ ...wheel, deltaX: -280 }, free)?.travel).toBe(0)
  expect(g.release()).toBe(0)
})

test("one split is a single screen and the optional lounge has boundaries", () => {
  const panes = ["files", "chat", "terminal"]
  expect(swipeTarget(panes, 2, "files", 1, true)).toBe("terminal")
  expect(swipeTarget(panes, 2, "chat", -1, true)).toBe("leading")
  expect(swipeTarget(panes, 1, "chat", -1, true)).toBe("files")
  expect(swipeTarget(panes, 2, "terminal", 1, false)).toBeUndefined()
  expect(swipeTarget(panes, 2, "terminal", 1, true)).toBe("trailing")
  expect(swipeTarget(panes, 2, "trailing", -1, true)).toBe("terminal")
  expect(swipeTarget(panes, 2, "leading", -1, true)).toBeUndefined()
})

test("progress uses the configured buffer in both directions", () => {
  expect(defaultDistances).toEqual({ appear: 16, switchAt: 120 })
  expect(swipeProgress(15, defaultDistances)).toBe(0)
  expect(swipeProgress(16, defaultDistances)).toBe(0)
  expect(swipeProgress(-68, defaultDistances)).toBe(0.5)
  expect(swipeProgress(68, defaultDistances)).toBe(0.5)
  expect(swipeProgress(150, defaultDistances)).toBe(1)
})

test("a small first sample waits for a clear axis; later vertical drift cancels", () => {
  const g = swipeGesture("two")
  expect(g.move({ ...wheel, deltaX: 1, deltaY: 1 }, free)).toBeNull()
  expect(g.move({ ...wheel, deltaX: 16 }, free)?.travel).toBe(17)
  expect(g.move({ ...wheel, deltaX: 46, deltaY: 32 }, free)).toBeNull()
  expect(g.move(wheel, free)).toBeNull()
  expect(g.release()).toBe(0)
})

test("custom thresholds apply to both swipe modes", () => {
  const limits = readDistances('{"appear":30,"switchAt":96}')
  for (const mode of ["two", "alt"] as const) {
    const g = swipeGesture(mode, limits)
    const send = (deltaX: number) => g.move({ ...wheel, deltaX, altKey: mode === "alt" }, free)
    expect(send(30)?.progress).toBe(0)
    expect(send(33)?.progress).toBe(0.5)
    expect(send(33)?.armed).toBe(true)
    expect(g.release()).toBe(1)
  }
  for (const raw of [null, "{}", "bad", '{"appear":30,"switchAt":31}', '{"appear":0,"switchAt":20}'])
    expect(readDistances(raw)).toEqual(defaultDistances)
})

test("swipe indicator accepts the three shapes and falls back for missing or retired values", () => {
  expect(sharkPreference(null)).toBe("white")
  expect(sharkPreference("unknown")).toBe("white")
  for (const shape of ["white", "hammerhead", "whale"] as const) expect(sharkPreference(shape)).toBe(shape)
})

test("vertical gestures only capture Option/Alt and a clear vertical axis", () => {
  const up = { ...wheel, deltaX: 5, deltaY: -130, altKey: true }
  expect(verticalSwipe(up)).toBe(true)
  expect(verticalSwipe({ ...up, deltaY: 130 })).toBe(true)
  for (const invalid of [
    { altKey: false },
    { ctrlKey: true },
    { metaKey: true },
    { shiftKey: true },
    { deltaMode: 1 },
    { deltaX: 90 },
  ]) {
    expect(verticalSwipe({ ...up, ...invalid })).toBe(false)
  }
})

test("vertical navigation goes through the workspace and never skips it", () => {
  expect(verticalTarget("workspace", -1)).toBe("floor")
  expect(verticalTarget("workspace", 1)).toBe("overview")
  expect(verticalTarget("floor", 1)).toBe("workspace")
  expect(verticalTarget("overview", -1)).toBe("workspace")
  expect(verticalTarget("floor", -1)).toBeUndefined()
  expect(verticalTarget("overview", 1)).toBeUndefined()
  expect(verticalTarget("workspace", 0)).toBeUndefined()
})
