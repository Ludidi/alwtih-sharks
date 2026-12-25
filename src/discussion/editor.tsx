import { modes, modeLabel, reviewCount, type Mode } from "./modes"
import type { ModelChoice } from "./models"
import { ask } from "@tauri-apps/plugin-dialog"
import { useState } from "react"
import { PlusIcon, ChevronDownIcon, CopyIcon, Trash2Icon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { templates, type Role, type Team, type Copy, type Library } from "./teams"

const field = "w-full min-w-0 rounded-lg border bg-background px-2.5 py-1.5 text-sm"
const colors = [
  "bg-sky-500/12 text-sky-600 dark:text-sky-300",
  "bg-violet-500/12 text-violet-600 dark:text-violet-300",
  "bg-amber-500/12 text-amber-700 dark:text-amber-300",
  "bg-teal-500/12 text-teal-600 dark:text-teal-300",
]
type Models = ModelChoice[]
export function Model({
  models,
  value,
  onChange,
  label,
  l,
}: {
  models: Models
  value: string
  onChange: (value: string) => void
  label: string
  l: Copy
}) {
  return (
    <select className={field} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {!models.some((m) => m.id === value) && (
        <option disabled value={value}>
          {value ? l("不可用 · ", "Unavailable · ") + value : l("选择模型", "Select model")}
        </option>
      )}
      {[...new Set(models.map((m) => m.provider))].map((group) => (
        <optgroup key={group ?? "native"} label={group ?? l("会话模型", "Session models")}>
          {models
            .filter((m) => m.provider === group)
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  )
}
export function Editor({
  saveRole,
  library,
  save,
  models,
  l,
  team,
}: {
  saveRole: (r: Role) => void
  library: Library
  save: (v: Library) => void
  models: Models
  l: Copy
  team: Team
}) {
  const [open, expand] = useState("")
  const [manage, setManage] = useState(false)
  const presets = templates(l)
  const patch = (change: Partial<Team>) =>
    save({ ...library, teams: library.teams.map((t) => (t === team ? { ...t, ...change } : t)) })
  const update = (id: string, change: Partial<Role>) =>
    patch({ roles: team.roles.map((r) => (r.id === id ? { ...r, ...change } : r)) })
  function append(r: Role) {
    const copy = { ...r, id: crypto.randomUUID(), enabled: true }
    patch({ roles: [...team.roles, copy] })
    expand(copy.id)
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b pb-3">
        <h2 className="font-semibold me-1">{l("讨论组", "Panel")}</h2>
        <select
          aria-label={l("选择讨论组", "Select panel")}
          className="max-w-52 rounded-lg bg-muted px-3 py-1.5 font-medium"
          value={team.id}
          onChange={(e) => save({ ...library, selected: e.target.value })}
        >
          {library.teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name || l("未命名", "Untitled")}
            </option>
          ))}
        </select>
        <Button size="sm" variant="ghost" onClick={() => setManage(!manage)} aria-expanded={manage}>
          {l("管理", "Manage")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="ms-auto"
          onClick={() =>
            append({
              ...presets[0],
              id: "",
              name: l("新角色", "New role") + " " + (team.roles.length + 1),
              enabled: true,
              model: models[0]?.id ?? "",
            })
          }
        >
          <PlusIcon />
          {l("添加角色", "Add role")}
        </Button>
      </div>
      {manage && (
        <div className="flex flex-wrap items-center gap-2 py-3 border-b">
          <input
            className={field + " max-w-56"}
            aria-label={l("组名", "Panel name")}
            value={team.name}
            onChange={(e) => patch({ name: e.target.value })}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              const clone = { ...team, id: crypto.randomUUID(), name: team.name + l(" 副本", " copy") }
              save({ selected: clone.id, teams: [...library.teams, clone] })
            }}
          >
            <CopyIcon />
            {l("复制为新组", "Duplicate panel")}
          </Button>
          {library.teams.length > 1 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                if (
                  !(await ask(l("删除这个讨论组及其角色配置？", "Delete this panel and its role settings?"), {
                    kind: "warning",
                  }))
                )
                  return
                const teams = library.teams.filter((t) => t !== team)
                save({ selected: teams[0].id, teams })
              }}
            >
              {l("删除组", "Delete panel")}
            </Button>
          )}
        </div>
      )}
      <div className="flex items-center flex-wrap gap-3 py-3 border-b">
        <select
          className="rounded-lg border px-3 py-1.5 bg-background"
          aria-label={l("讨论模式", "Discussion mode")}
          value={team.mode ?? "roundtable"}
          onChange={(e) => patch({ mode: e.target.value as Mode })}
        >
          {(Object.keys(modes) as Mode[]).map((m) => (
            <option key={m} value={m}>
              {modeLabel(m, l)}
            </option>
          ))}
        </select>
        <span className="text-xs text-muted-foreground">
          {l(modes[team.mode ?? "roundtable"][2], modes[team.mode ?? "roundtable"][3])}
        </span>
      </div>
      {team.roles.map((r, index) => {
        const change = (v: Partial<Role>) => update(r.id, v)
        const expanded = open === r.id
        return (
          <div key={r.id} className="border-b">
            <div className="flex items-center gap-3 py-3 flex-wrap">
              <input
                type="checkbox"
                className="size-4 accent-foreground"
                checked={r.enabled}
                aria-label={l("启用 ", "Enable ") + r.name}
                onChange={(e) => change({ enabled: e.target.checked })}
              />
              <button
                type="button"
                className={
                  "group flex flex-1 min-w-44 items-center gap-3 text-start " + (!r.enabled ? "opacity-50" : "")
                }
                onClick={() => expand(expanded ? "" : r.id)}
                aria-expanded={expanded}
              >
                <span
                  className={
                    "grid size-9 shrink-0 place-items-center rounded-full font-semibold " +
                    colors[index % colors.length]
                  }
                >
                  {Array.from(r.name)[0] || index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block font-medium truncate">{r.name || l("未命名", "Untitled")}</span>
                  <span className="block truncate text-xs text-muted-foreground">{r.method}</span>
                </span>
                <ChevronDownIcon
                  className={"size-4 shrink-0 text-muted-foreground " + (expanded ? "rotate-180" : "")}
                />
              </button>
              <div className="w-48 max-w-full">
                <Model
                  models={models}
                  value={r.model}
                  label={r.name + l("的模型", " model")}
                  onChange={(model) => change({ model })}
                  l={l}
                />
              </div>
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={expanded}
                onClick={() => expand(expanded ? "" : r.id)}
              >
                {expanded ? l("完成", "Done") : l("配置", "Edit")}
              </Button>
            </div>
            {expanded && (
              <div className="grid gap-3 rounded-xl bg-muted/45 p-4 mb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    className="max-w-full rounded-lg border bg-background px-2 py-1.5"
                    aria-label={l("套用角色模板", "Apply role template")}
                    value=""
                    onChange={(e) => change(presets[Number(e.target.value)])}
                  >
                    <option disabled value="">
                      {l("套用角色模板…", "Apply role template…")}
                    </option>
                    {presets.map((p, i) => (
                      <option key={i} value={i}>
                        {p.name} · {p.method}
                      </option>
                    ))}
                  </select>
                  <Button size="sm" variant="ghost" onClick={() => saveRole(r)}>
                    {l("存入角色库", "Save to library")}
                  </Button>
                  <Button
                    size="sm"
                    className="ms-auto"
                    variant="ghost"
                    onClick={() => append({ ...r, name: r.name + l(" 副本", " copy") })}
                  >
                    <CopyIcon />
                    {l("复制", "Duplicate")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      if (await ask(l("删除角色？", "Remove role?"), { kind: "warning" }))
                        patch({ roles: team.roles.filter((x) => x !== r) })
                    }}
                  >
                    <Trash2Icon />
                    {l("删除", "Remove")}
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label>
                    {l("角色名称", "Role")}
                    <input
                      className={field + " mt-1"}
                      value={r.name}
                      onChange={(e) => change({ name: e.target.value })}
                    />
                  </label>
                  <label>
                    {l("心智模型", "Mental model")}
                    <input
                      className={field + " mt-1"}
                      value={r.method}
                      onChange={(e) => change({ method: e.target.value })}
                    />
                  </label>
                </div>
                {(
                  [
                    ["goal", l("职责与目标", "Mission")],
                    ["evidence", l("判断方法与证据标准", "Method and evidence standard")],
                    [
                      "challenge",
                      l("反证问题 · 什么会让你改变判断？", "Falsification · What would change your mind?"),
                    ],
                  ] as const
                ).map(([k, title]) => (
                  <label key={k}>
                    {title}
                    <textarea
                      className={field + " mt-1 block resize-y"}
                      rows={k === "goal" ? 1 : 2}
                      value={r[k]}
                      onChange={(e) => change({ [k]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
            )}
          </div>
        )
      })}
      <div className="flex items-center flex-wrap gap-4 py-4">
        <label className="flex items-center gap-2">
          <span className="shrink-0">{l("互评", "Review")}</span>
          <select
            className={field}
            value={reviewCount(team)}
            disabled={team.mode === "delphi" || team.mode === "vote"}
            onChange={(e) => patch({ rounds: Number(e.target.value) })}
          >
            {(!team.mode || team.mode === "roundtable") && <option value="0">{l("跳过", "Skip")}</option>}
            <option value="1">{l("1 轮", "1 round")}</option>
            <option value="2">{l("2 轮", "2 rounds")}</option>
          </select>
        </label>
        <div className="flex items-center gap-2 min-w-0">
          <span className="shrink-0">{l("汇总模型", "Summarizer")}</span>
          <div className="w-48 min-w-0">
            <Model
              label={l("汇总模型", "Summarizer")}
              value={team.chair}
              models={models}
              l={l}
              onChange={(chair) => patch({ chair })}
            />
          </div>
        </div>
      </div>
      <label className="block text-xs text-muted-foreground">
        {l("最终答案要求", "Final answer instructions")}
        <textarea
          rows={2}
          className={field + " mt-1 block text-foreground"}
          value={team.brief}
          onChange={(e) => patch({ brief: e.target.value })}
        />
      </label>
    </>
  )
}
