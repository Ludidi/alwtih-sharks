import { expect, test } from "bun:test"
import { errorMessage } from "../src/error-message"

test("extension directory contention is actionable in both windows", () => {
  const error = { code: "rootLocked", message: "lock acquisition failed because the operation would block" }
  expect(errorMessage(error, "zh-CN")).toContain("扩展目录")
  expect(errorMessage(error, "en")).toContain("Another instance")
})

test("native errors preserve their message without dumping arbitrary objects", () => {
  for (const e of [new Error("failed"), { code: "native", message: "failed" }, "failed"]) {
    expect(errorMessage(e, "en")).toBe("failed")
  }
  expect(errorMessage({ code: "missing" }, "en")).toBe("missing")
  expect(errorMessage({ message: { secret: true } }, "zh-CN")).toBe("操作失败，未返回错误详情。")
})
