import { test, expect } from "bun:test"
import { createStationGeometry, stationDefaults } from "@nyssance/atlas/station"
import type { SessionRunState } from "@alwith/api"
import { petRunStates } from "../src/auth/vibemon-state"
import { droppedInLounge } from "../src/layout/lounge-drop"

test("a detached interruption does not create a pending pet task or mutate history", () => {
  const run: SessionRunState = {
    sessionId: "s", state: "requires_action", interruption: "runtime restarted", owner: "",
    executionId: null, executionRole: null, reusableDraft: false, title: "", cwd: "",
    tasks: [], listeningPorts: [], since: 1, lastActivityAt: 1, version: 1,
  }
  const states = { s: run }
  expect(petRunStates(states, []).s.state).toBe("idle")
  expect(run.state).toBe("requires_action")
  expect(petRunStates(states, [{ sessionId: "s" }])).toBe(states)
  for (const props of [{ interruption: null }, { owner: "live" }, { executionId: "busy" }]) {
    expect(petRunStates({ s: { ...run, ...props } }, []).s.state).toBe("requires_action")
  }
})

test("drop in the visible pane or across the nest, with zoom and display offset", () => {
  for (const scale of [1, 1.25, 2]) {
    const geometry = createStationGeometry({ left: 600, right: 864, top: 32, bottom: 700 },
      {x:-500, y:120}, scale, stationDefaults)
    const pet = (x:number,y:number) => ({x:-500+x*scale,y:120+y*scale,width:200*scale,height:200*scale})
    expect(droppedInLounge(pet(610, 150), geometry)).toBe(true)
    expect(droppedInLounge(pet(650, 605), geometry)).toBe(true)
    expect(droppedInLounge(pet(200, 100), geometry)).toBe(false)
    expect(droppedInLounge(pet(650, 655), geometry)).toBe(false)
  }
})

test("a pet on another macOS display does not hit a numerically overlapping scaled frame", () => {
  const station = createStationGeometry({ left: 900, right: 1164, top: 32, bottom: 700 },
    { x: 2100, y: 120 }, 1, stationDefaults)
  const pet = { x: 2900, y: 400, width: 400, height: 400 }
  expect(droppedInLounge(pet, station, 1 / 2)).toBe(false)
  expect(droppedInLounge({ x: 6000, y: 400, width: 400, height: 400 }, station, 1 / 2)).toBe(true)
})
