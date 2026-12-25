import { invoke } from "@tauri-apps/api/core"

export function longPaste(text: string) {
  if (text.length <= 5000) return false
  let count = 0
  for (const _ of text) if (++count > 5000) return true
  return false
}

export function pastePath(path: string, windows: boolean) {
  if (/[\x00-\x1f\x7f]/.test(path)) throw Error("Unsupported control character in path")
  if (windows) return "'" + path.replaceAll("'", "''") + "'"
  return path.replace(/[\\ ()\[\]{}<>"'`!#$&;|*?~]/g, "\\$&")
}

const images: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/tiff": "tiff",
  "image/bmp": "bmp",
}
export function extension(file: File) {
  return images[file.type] ?? file.name.match(/\.([a-z0-9]{1,12})$/i)?.[1] ?? "bin"
}

async function cache(blob: Blob, ext: string) {
  return invoke<string>("save_terminal_paste", await blob.arrayBuffer(), {
    headers: { "x-paste-extension": ext },
  })
}

export async function resolvePaste(text: string, files: File[], finder: boolean) {
  if (finder) {
    const paths = await invoke<string[]>("terminal_file_urls")
    if (paths.length) return paths
  }
  if (files.length) {
    const paths: string[] = []
    for (const file of files) paths.push(await cache(file, extension(file)))
    return paths
  }
  if (longPaste(text)) return [await cache(new Blob([text]), "txt")]
  return []
}

// Let xterm perform bracketed paste for the active PTY, including after
// converting attachments. Never issue a keypress or submit a command.
export function bindTerminalPaste(panel: HTMLElement, report: (e: unknown) => void) {
  const forwarded = new WeakSet<Event>()
  let queue = Promise.resolve()
  function handle(event: ClipboardEvent) {
    const target = event.target
    const data = event.clipboardData
    if (forwarded.has(event) || !data || !(target instanceof HTMLElement) || !target.closest(".xterm")) return
    const text = data.getData("text/plain")
    const files = Array.from(data.files)
    const fileUrl = data.getData("text/uri-list").startsWith("file:")
    if (!files.length && !fileUrl && !longPaste(text)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    const finder = event.isTrusted && (files.length > 0 || fileUrl) && navigator.platform.includes("Mac")
    queue = queue
      .then(async () => {
        const paths = await resolvePaste(text, files, finder)
        if (!target.isConnected || !panel.contains(target)) return
        const value = paths.length
          ? paths.map((p) => pastePath(p, navigator.platform.includes("Win"))).join(" ")
          : text
        if (!value) throw Error("无法读取粘贴的文件")
        const transfer = new DataTransfer()
        transfer.setData("text/plain", value)
        const paste = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: transfer,
        })
        if (!paste.clipboardData) Object.defineProperty(paste, "clipboardData", { value: transfer })
        forwarded.add(paste)
        target.dispatchEvent(paste)
      })
      .catch(report)
  }
  panel.addEventListener("paste", handle, true)
  return () => panel.removeEventListener("paste", handle, true)
}
