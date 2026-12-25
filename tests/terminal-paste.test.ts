import { expect, test } from "bun:test"
import { extension, longPaste, pastePath, resolvePaste } from "../src/workspace/paste"

test("5000 Unicode characters remain inline and 5001 become a file", () => {
  expect(longPaste("a".repeat(5000))).toBe(false)
  expect(longPaste("中".repeat(5001))).toBe(true)
  expect(longPaste("🙂".repeat(5000))).toBe(false)
  expect(longPaste("🙂".repeat(5000) + "a")).toBe(true)
})
test("terminal file paths are escaped as one argument", () => {
  expect(pastePath("/tmp/a b(1)'$x.txt", false)).toBe("/tmp/a\\ b\\(1\\)\\'\\$x.txt")
  expect(pastePath("C:\\some file's.txt", true)).toBe("'C:\\some file''s.txt'")
  expect(() => pastePath("/tmp/a\nb", false)).toThrow()
})
test("image paste keeps the actual image format and arbitrary files keep their suffix", async () => {
  expect(extension(new File(["x"], "clipboard", { type: "image/png" }))).toBe("png")
  expect(extension(new File(["x"], "a b.md"))).toBe("md")
  expect(extension(new File(["x"], ".bad;command"))).toBe("bin")
  expect(await resolvePaste("text", [], false)).toEqual([])
})
