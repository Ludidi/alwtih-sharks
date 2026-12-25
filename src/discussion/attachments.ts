import type { Copy } from "./teams"
export type Attachment = {
  name: string
  size: number
  text?: string
  image?: { type: "image"; mimeType: string; data: string }
}
const maxBytes = 10 * 1024 * 1024
const maxText = 60000
const images: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
}

async function pdfText(bytes: Uint8Array, l: Copy) {
  const pdf = await import("pdfjs-dist")
  pdf.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default
  const task = pdf.getDocument({ data: bytes })
  try {
    const doc = await task.promise
    let text = ""
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const content = await page.getTextContent()
      const body = content.items
        .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : ""))
        .join("")
        .trim()
      if (body) text += "[" + i + "] " + body + "\n"
      page.cleanup()
      if (text.length > maxText) break
    }
    return text
  } catch {
    throw Error(
      l("无法提取 PDF 正文，请检查文件是否加密或损坏", "Cannot extract PDF text. Check for encryption or damage."),
    )
  } finally {
    await task.destroy()
  }
}
async function wordText(bytes: Uint8Array, l: Copy) {
  const { unzipSync } = await import("fflate")
  const xml = unzipSync(bytes, { filter: (f) => f.name === "word/document.xml" && f.originalSize <= maxBytes })[
    "word/document.xml"
  ]
  if (!xml) throw Error(l("未找到可读取的 Word 正文", "Missing or oversized Word document body"))
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(xml), "application/xml")
  if (doc.querySelector("parsererror")) throw Error(l("Word 内容损坏", "Invalid Word document"))
  return Array.from(doc.getElementsByTagNameNS("*", "p"), (p) =>
    Array.from(p.getElementsByTagNameNS("*", "t"), (t) => t.textContent).join(""),
  ).join("\n")
}
export async function readAttachments(current: Attachment[], files: File[], l: Copy) {
  const all = [...current]
  let bytes = all.reduce((n, f) => n + f.size, 0)
  let length = all.reduce((n, f) => n + (f.text?.length ?? 0), 0)
  for (const file of files) {
    const { name, size } = file
    try {
      if (all.some((f) => f.name === name))
        throw Error(l("已有同名文件，请先移除", "Remove the existing file with this name first"))
      if ((bytes += size) > maxBytes) throw Error(l("附件合计不能超过 10 MB", "Attachments exceed 10 MB total"))
      const ext = name.split(".").at(-1)?.toLowerCase() ?? ""
      const data = new Uint8Array(await file.arrayBuffer())
      if (Object.hasOwn(images, ext)) {
        const mimeType = images[ext]
        const image = await createImageBitmap(file)
        image.close()
        const encoded = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result).split(",")[1])
          reader.onerror = () => reject(reader.error)
          reader.readAsDataURL(file)
        })
        all.push({ name, size, image: { type: "image", mimeType, data: encoded } })
        continue
      }
      let text: string
      if (ext === "pdf") text = await pdfText(data, l)
      else if (ext === "docx") text = await wordText(data, l)
      else {
        try {
          text = new TextDecoder("utf-8", { fatal: true }).decode(data)
          if (text.includes("\0")) throw Error()
        } catch {
          throw Error(l("请使用 UTF-8 文本、PDF、DOCX 或图片", "Use UTF-8 text, PDF, DOCX or images"))
        }
      }
      if (!text.trim())
        throw Error(l("没有可提取的文字，扫描件请转为图片", "No extractable text. Attach scans as images."))
      if ((length += text.length) > maxText)
        throw Error(l("附件正文合计不能超过 60,000 字符", "Attachment text exceeds 60,000 characters"))
      all.push({ name, size, text })
    } catch (e) {
      throw Error(name + " · " + (e instanceof Error ? e.message : String(e)))
    }
  }
  return all
}
