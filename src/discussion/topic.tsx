import { useRef } from "react"
import { PaperclipIcon, XIcon, LoaderCircleIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { toast } from "sonner"
import type { Copy } from "./teams"
import { readAttachments, type Attachment } from "./attachments"

export function Topic({
  topic,
  setTopic,
  files,
  setFiles,
  busy,
  setBusy,
  running,
  l,
}: {
  topic: string
  setTopic: (v: string) => void
  files: Attachment[]
  setFiles: (v: Attachment[]) => void
  busy: boolean
  setBusy: (v: boolean) => void
  running: boolean
  l: Copy
}) {
  const picker = useRef<HTMLInputElement>(null)
  async function add(selected: File[]) {
    if (!selected.length || busy || running) return
    setBusy(true)
    try {
      setFiles(await readAttachments(files, selected, l))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="my-5 rounded-xl border bg-background/50 focus-within:ring-1 focus-within:ring-ring">
      <textarea
        className="block w-full resize-y bg-transparent px-4 py-3 leading-6 outline-none"
        rows={3}
        aria-label={l("讨论主题", "Topic")}
        placeholder={l(
          "想讨论什么？补充目标、约束和需要做的决定…",
          "What decision are you facing? Include goals and constraints…",
        )}
        value={topic}
        disabled={running}
        onChange={(e) => setTopic(e.target.value)}
        onPaste={(e) => {
          if (e.clipboardData.files.length) {
            e.preventDefault()
            void add(Array.from(e.clipboardData.files))
          }
        }}
      />
      <input
        hidden
        type="file"
        multiple
        ref={picker}
        onChange={(e) => {
          void add(Array.from(e.target.files ?? []))
          e.target.value = ""
        }}
      />
      <div className="flex flex-wrap items-center gap-2 px-3 pb-3">
        <Button size="sm" variant="ghost" disabled={busy || running} onClick={() => picker.current?.click()}>
          {busy ? <LoaderCircleIcon className="animate-spin" /> : <PaperclipIcon />}
          {l("添加文件", "Attach files")}
        </Button>
        {files.map((file) => (
          <button
            key={file.name}
            className="flex max-w-full items-center gap-2 rounded-lg bg-muted px-2 py-1 text-xs"
            disabled={busy || running}
            title={file.name}
            aria-label={l("移除 ", "Remove ") + file.name}
            onClick={() => setFiles(files.filter((f) => f !== file))}
          >
            <span className="truncate">{file.name}</span>
            <span className="shrink-0 text-muted-foreground">{Math.ceil(file.size / 1024)} KB</span>
            <XIcon className="size-3 shrink-0" />
          </button>
        ))}
        <span className="text-xs text-muted-foreground">
          {files.length
            ? l(
                "附件将发给各参与角色与汇总模型，图片需要模型支持视觉。",
                "Files go to all roles and the summarizer. Images require vision support.",
              )
            : l(
                "文本、PDF / DOCX 正文、PNG / JPG / WebP · 合计 10 MB",
                "Text, PDF / DOCX body text, PNG / JPG / WebP · 10 MB total",
              )}
        </span>
      </div>
    </div>
  )
}
