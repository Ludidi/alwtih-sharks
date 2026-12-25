import { useState } from "react"
import { ask } from "@tauri-apps/plugin-dialog"
import { Button } from "@/components/ui/button"
import { templates, type Role, type Copy, type Team } from "./teams"
import type { ModelChoice } from "./models"
import { Model } from "./editor"

export function RoleCenter({
  team,
  models,
  custom,
  save,
  add,
  l,
}: {
  team: Team
  models: ModelChoice[]
  custom: Role[]
  save: (roles: Role[]) => void
  add: (role: Role) => void
  l: Copy
}) {
  const presets = templates(l)
  const [draft, edit] = useState<Role | null>(null)
  const [search, query] = useState("")
  const [showLenses, setShow] = useState(false)
  const base = presets.map((p, i) => ({ ...p, id: "preset" + i, model: models[0]?.id ?? "", enabled: true }))
  const lenses = [
    ...new Map([...base, ...custom].filter((r) => r.method.trim()).map((r) => [r.method, r])).values(),
  ]
  const field = "block mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
  function combine(p: Role) {
    if (!draft) return
    const join = (s: string, v: string) => [...new Set([...s.split("\n"), v].filter(Boolean))].join("\n")
    edit({
      ...draft,
      method: [...new Set([...draft.method.split(" + "), p.method].filter(Boolean))].join(" + "),
      evidence: join(draft.evidence, p.evidence),
      challenge: join(draft.challenge, p.challenge),
    })
  }
  if (draft)
    return (
      <div className="space-y-3">
        <h2 className="font-semibold">{l("编辑角色", "Role editor")}</h2>
        <div className="grid grid-cols-2 gap-3">
          <label>
            {l("角色名称", "Name")}
            <input
              className={field}
              value={draft.name}
              onChange={(e) => edit({ ...draft, name: e.target.value })}
            />
          </label>
          <label>
            {l("默认模型", "Default model")}
            <div className="mt-1">
              <Model
                l={l}
                models={models}
                value={draft.model}
                label={l("默认模型", "Default model")}
                onChange={(model) => edit({ ...draft, model })}
              />
            </div>
          </label>
        </div>
        <fieldset>
          <legend className="mb-2 text-xs text-muted-foreground">
            {l("从心智模型库添加方法与反证问题，可多选", "Add one or more methods and challenge questions")}
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {lenses.map((p) => (
              <Button
                key={p.method}
                variant="outline"
                size="sm"
                title={p.evidence}
                disabled={draft.method.split(" + ").includes(p.method)}
                onClick={() => combine(p)}
              >
                + {p.method}
              </Button>
            ))}
          </div>
        </fieldset>
        {(
          [
            ["goal", l("职责与目标", "Mission")],
            ["method", l("心智模型", "Mental models")],
            ["evidence", l("判断方法与证据标准", "Evidence standard")],
            ["challenge", l("反证问题", "Challenge questions")],
          ] as const
        ).map(([k, title]) => (
          <label className="block" key={k}>
            {title}
            <textarea
              className={field}
              rows={k === "method" ? 1 : 2}
              value={draft[k]}
              onChange={(e) => edit({ ...draft, [k]: e.target.value })}
            />
          </label>
        ))}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => edit(null)}>
            {l("取消", "Cancel")}
          </Button>
          <Button
            disabled={
              ![draft.name, draft.method, draft.goal, draft.evidence, draft.challenge, draft.model].every((v) =>
                v.trim(),
              )
            }
            onClick={() => {
              save([draft, ...custom.filter((r) => r.id !== draft.id)])
              edit(null)
            }}
          >
            {l("保存角色", "Save role")}
          </Button>
        </div>
      </div>
    )
  return (
    <>
      <div className="flex items-center gap-2 flex-wrap">
        <Button size="sm" variant={!showLenses ? "secondary" : "ghost"} onClick={() => setShow(false)}>
          {l("角色库", "Roles")}
        </Button>
        <Button size="sm" variant={showLenses ? "secondary" : "ghost"} onClick={() => setShow(true)}>
          {l("心智模型库", "Mental models")}
        </Button>
        <input
          aria-label={l("搜索", "Search")}
          placeholder={l("搜索角色或方法", "Search roles or methods")}
          className="min-w-0 w-44 rounded-lg border px-3 py-1.5"
          value={search}
          onChange={(e) => query(e.target.value)}
        />
        <Button
          size="sm"
          className="ms-auto"
          onClick={() =>
            edit({
              id: crypto.randomUUID(),
              name: "",
              method: "",
              goal: "",
              challenge: "",
              evidence: "",
              enabled: true,
              model: models[0]?.id ?? "",
            })
          }
        >
          {l("新建角色", "New role")}
        </Button>
      </div>
      <p className="my-3 text-xs text-muted-foreground">
        {l(
          "加入讨论组后独立编辑，角色库的变化不影响已加入的角色。",
          "Panel members are independent copies of library roles.",
        )}
      </p>
      {(showLenses ? lenses : [...custom, ...base])
        .filter((r) =>
          [r.name, r.method, r.evidence, r.goal].join(" ").toLowerCase().includes(search.toLowerCase()),
        )
        .map((r) => {
          const mine = custom.includes(r)
          return (
            <div key={r.id} className="flex items-center gap-3 border-t py-4 flex-wrap">
              <div className="flex-1 min-w-48 wrap-anywhere">
                <strong>{showLenses ? r.method : r.name}</strong>{" "}
                <span className="text-xs text-muted-foreground">{showLenses ? "" : r.method}</span>
                <p className="mt-1 text-muted-foreground">{showLenses ? r.evidence : r.goal}</p>
                {showLenses && <p className="mt-1 text-xs">{r.challenge}</p>}
              </div>
              {mine && !showLenses && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    if (await ask(l("从角色库删除？", "Remove from library?"))) save(custom.filter((v) => v !== r))
                  }}
                >
                  {l("删除", "Delete")}
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() => edit(mine && !showLenses ? r : { ...r, id: crypto.randomUUID() })}
              >
                {mine && !showLenses ? l("编辑", "Edit") : l("基于此创建", "Customize")}
              </Button>
              {!showLenses && (
                <Button
                  className="max-w-56"
                  size="sm"
                  onClick={() => add({ ...r, id: crypto.randomUUID(), enabled: true })}
                >
                  <span className="truncate">{l("加入 ", "Add to ") + team.name}</span>
                </Button>
              )}
            </div>
          )
        })}
    </>
  )
}
