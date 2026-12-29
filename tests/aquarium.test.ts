import { expect, test } from "bun:test"
import { blankFish, columns, fishPath, paint, readFish, rows, templateFish } from "../src/layout/fish-data"

test("fast strokes connect grid cells and can be erased in reverse", () => {
  const end = columns * rows - 1
  const drawn = paint(blankFish, 0, end, "#")
  expect(drawn.trim().length).toBe(blankFish.length)
  expect(drawn.replaceAll(" ", "")).toHaveLength(columns)
  expect(paint(drawn, end, 0, " ")).toBe(blankFish)
  expect(fishPath(paint(blankFish, 0, columns - 1, "#"))).toBe("M0 0h45v1H0Z")
})

test("custom fish have stable identities and only accept nonempty pixel grids", () => {
  const fish = { id: "one", pixels: templateFish }
  const copy = { ...fish, id: "two" }
  expect(
    readFish(
      JSON.stringify([
        fish,
        fish,
        copy,
        null,
        { id: "bad", pixels: "$".repeat(blankFish.length) },
        { id: "empty", pixels: blankFish },
      ]),
    ),
  ).toEqual([fish, copy])
  expect(readFish("invalid")).toEqual([])
  expect(readFish(null)).toEqual([])
})

test("legacy pixels become aligned 3 by 3 squares, with no second conversion", () => {
  const old = "#" + " ".repeat(118) + "#"
  const list = readFish(JSON.stringify([{ id: "old", pixels: old }]))
  expect([columns, rows]).toEqual([45, 24])
  expect(list[0].pixels).toHaveLength(1080)
  expect(list[0].pixels.replaceAll(" ", "")).toHaveLength(18)
  for (const y of [0, 1, 2]) {
    expect(list[0].pixels.slice(y * 45, y * 45 + 3)).toBe("###")
    expect(list[0].pixels.slice((y + 22) * 45 - 3, (y + 22) * 45)).toBe("###")
  }
  expect(readFish(JSON.stringify(list))).toEqual(list)
})
