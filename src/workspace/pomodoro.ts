import { localDate } from "./token-data"

export const minutes = { focus: 25, short: 5, long: 15 }
export type Phase = keyof typeof minutes
export const duration = (phase: Phase) => minutes[phase] * 60000
export type Timer = {
  phase: Phase
  end: number | null
  remaining: number
  day: string
  completed: number
}

export function readTimer(raw: string | null): Timer {
  const initial: Timer = { phase: "focus", end: null, remaining: duration("focus"), day: "", completed: 0 }
  if (!raw) return initial
  try {
    const state = JSON.parse(raw)
    if (
      !Object.hasOwn(minutes, state.phase) ||
      typeof state.phase !== "string" ||
      !(
        state.end === null ||
        (Number.isSafeInteger(state.end) && state.end > 0 && state.end < 8640000000000000)
      ) ||
      !Number.isSafeInteger(state.remaining) ||
      state.remaining <= 0 ||
      state.remaining > duration(state.phase) ||
      !Number.isSafeInteger(state.completed) ||
      state.completed < 0 ||
      typeof state.day !== "string"
    )
      return initial
    return state
  } catch {
    return initial
  }
}

export function remaining(timer: Timer, now: number) {
  return timer.end === null ? timer.remaining : Math.max(0, Math.min(timer.remaining, timer.end - now))
}

export function countToday(timer: Timer, now: number) {
  return timer.day === localDate(new Date(now)) ? timer.completed : 0
}

export function advance(timer: Timer, action: Phase | "toggle" | "reset" | "check", now: number): Timer {
  if (timer.end !== null && now >= timer.end) {
    const focus = timer.phase === "focus"
    const completed = countToday(timer, timer.end) + (focus ? 1 : 0)
    const phase = !focus ? "focus" : completed % 4 === 0 ? "long" : "short"
    return { phase, remaining: duration(phase), end: null, completed, day: localDate(new Date(timer.end)) }
  }
  if (action === "check" || action === timer.phase) return timer
  if (action === "toggle") {
    return timer.end === null
      ? { ...timer, end: now + timer.remaining }
      : { ...timer, end: null, remaining: remaining(timer, now) }
  }
  const phase = action === "reset" ? timer.phase : action
  return { ...timer, phase, remaining: duration(phase), end: null }
}

export function clockText(ms: number) {
  const seconds = Math.ceil(ms / 1000)
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0")
}
