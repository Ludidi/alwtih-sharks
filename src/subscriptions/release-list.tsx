import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { toast } from "sonner"
import { analysisPrompt, projects } from "./releases"
import type { Entry, Lists } from "./catalog"

import { UpdatePanel, type Updates } from "./updates"

export function ReleasesPage({ updates, visit, analyze }: {
  updates: Updates
  visit: (url: string) => void
  analyze: (text: string) => Promise<void>
}) {
  const { t } = useTranslation()
  return (
    <section className="min-h-0 flex-1 overflow-y-auto text-sm" aria-label={t("releases")}>
      <div className="mx-auto max-w-4xl px-6 py-8">
        <h1 className="text-xl font-semibold">{t("releases")}</h1>
        <UpdatePanel updates={updates} visit={visit}>
          {updates.snapshot && <ReleaseList lists={updates.snapshot.lists} visit={visit} analyze={analyze} />}
        </UpdatePanel>
      </div>
    </section>
  )
}

function ReleaseList({
  lists,
  visit,
  analyze,
}: {
  lists: Lists
  visit: (url: string) => void
  analyze: (text: string) => Promise<void>
}) {
  const { i18n } = useTranslation()
  const zh = i18n.language.startsWith("zh")
  const [project, setProject] = useState(projects[0])
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const rows = (lists[project.id] ?? []).filter((r) => preview || !r.name.includes("-"))
  async function explain(items: Entry[]) {
    setBusy(true)
    try {
      await analyze(analysisPrompt(project.repo, items, zh))
    } catch (e) {
      toast.error(zh ? "版本分析失败" : "Release analysis failed", { description: String(e) })
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {projects.map((p) => (
          <Button
            key={p.id}
            variant={p === project ? "secondary" : "ghost"}
            aria-pressed={p === project}
            size="sm"
            onClick={() => setProject(p)}
          >
            {p.name}
          </Button>
        ))}
        <label className="ms-auto flex items-center gap-1 text-xs">
          <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} />
          {zh ? "显示预发布版" : "Include previews"}
        </label>
        {rows.length > 1 && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void explain(rows.slice(0, 5))}>
            {zh ? "AI 分析最近 " + Math.min(rows.length, 5) + " 版" : "Analyze last " + Math.min(rows.length, 5)}
          </Button>
        )}
      </div>
      <div className="mt-3 divide-y" key={project.id + preview}>
        {!rows.length && <p className="text-muted-foreground">{zh ? "暂无匹配版本" : "No matching releases"}</p>}
        {rows.map((row, i) => (
          <details key={row.id} open={i === 0} className="py-3">
            <summary className="cursor-pointer font-medium">
              {row.name}{" "}
              <span className="ms-2 text-xs font-normal text-muted-foreground">
                {row.name.includes("-") ? (zh ? "预发布" : "Preview") : zh ? "稳定版" : "Stable"} ·{" "}
                {row.date?.slice(0, 10)}
              </span>
            </summary>
            <div className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-words text-sm leading-relaxed">
              {row.notes || (zh ? "该版本未提供详细说明。" : "No detailed notes available.")}
            </div>
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void explain([row])}>
                {zh ? "AI 分析此版本" : "Analyze this release"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  visit("https://github.com/" + project.repo + "/releases/tag/" + encodeURIComponent(row.id))
                }
              >
                GitHub ↗
              </Button>
            </div>
          </details>
        ))}
      </div>
    </>
  )
}
