// Native command rejections cross IPC as plain objects, without Error.prototype.
export function errorMessage(error: unknown, language: string): string {
  const zh = language.startsWith("zh")
  if (error && typeof error === "object") {
    const code = "code" in error && typeof error.code === "string" ? error.code : ""
    if (code === "rootLocked") {
      return zh
        ? "扩展目录正由另一个实例使用，请退出另一个实例后重新打开应用。"
        : "Another instance is using the extensions folder. Quit it and reopen this app."
    }
    if ("message" in error && typeof error.message === "string" && error.message.trim()) return error.message
    if (code) return code
  }
  if (typeof error === "string" && error.trim()) return error
  return zh ? "操作失败，未返回错误详情。" : "The operation failed without an error message."
}
