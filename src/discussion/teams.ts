import { modes, type Mode } from "./modes"
export type Role = {
  id: string
  name: string
  model: string
  goal: string
  method: string
  evidence: string
  challenge: string
  enabled: boolean
}
export type Team = {
  mode?: Mode
  id: string
  name: string
  roles: Role[]
  chair: string
  rounds: number
  brief: string
}
export type Library = { selected: string; teams: Team[] }
export type Copy = (zh: string, en: string) => string

export function templates(l: Copy) {
  return [
    [
      l("用户研究员", "User researcher"),
      l("待办任务理论", "Jobs to be done"),
      l("找出用户在具体情境下真正想完成的事。", "Identify the job in its real context."),
      l(
        "从触发场景、现有替代方案、切换阻力分析，给出可观察的成功信号。",
        "Compare triggers, alternatives and switching friction. Define observable success.",
      ),
      l("什么行为能推翻用户口头表达的需求？", "What behavior would contradict the stated need?"),
    ],
    [
      l("技术架构师", "Architect"),
      l("第一性原理", "First principles"),
      l("找到满足核心需求的最小可行路径。", "Find the smallest viable path to the goal."),
      l(
        "区分硬约束与惯例，拆解依赖，估算实现和维护成本。",
        "Separate hard constraints from convention. Map dependencies and lifecycle cost.",
      ),
      l(
        "哪个前提失效时必须更换方案？如何低成本验证？",
        "Which assumption would force a redesign? How can we test it cheaply?",
      ),
    ],
    [
      l("反方评审", "Red team"),
      l("事前验尸", "Premortem"),
      l("假设方案半年后失败，找出最可能的原因。", "Imagine failure in six months. Identify likely causes."),
      l(
        "按影响与可能性排序，给出预警指标、缓解措施和止损点。",
        "Prioritize likelihood and impact. Give warning signs, mitigations and exit criteria.",
      ),
      l(
        "哪些风险已被证据排除？在什么条件下支持推进？",
        "Which risks are ruled out? What would justify proceeding?",
      ),
    ],
    [
      l("策略分析师", "Strategist"),
      l("机会成本", "Opportunity cost"),
      l("判断有限资源的最佳去向。", "Find the best use of scarce resources."),
      l(
        "列出不行动和次优选项，按相同时间跨度衡量收益与放弃的价值。",
        "Compare inaction and alternatives over the same horizon, including forgone value.",
      ),
      l("哪项成本或收益的变化会颠倒排序？", "Which change would reverse the ranking?"),
    ],
    [
      l("证据审查员", "Evidence reviewer"),
      l("贝叶斯更新", "Bayesian updating"),
      l("判断哪些结论值得相信。", "Assess which claims warrant belief."),
      l(
        "区分事实、推断与未知，说明基准率、证据质量和更新方向，不虚构概率。",
        "Separate facts, inference and unknowns. Discuss base rates and evidence quality without invented probabilities.",
      ),
      l("什么新证据能最大幅度改变判断？", "Which new evidence would change the assessment most?"),
    ],
    [
      l("系统设计师", "Systems designer"),
      l("二阶效应", "Second-order effects"),
      l("考察长期影响及利益相关者之间的反馈。", "Explore long-term effects and stakeholder feedback."),
      l(
        "沿因果链检查激励变化、延迟和副作用，提出可逆实验。",
        "Trace incentives, delays and side effects. Propose a reversible experiment.",
      ),
      l("哪些反馈会抵消短期收益？", "Which feedback could cancel short-term gains?"),
    ],
    [
      l("创意策划", "Creative lead"),
      l("类比迁移", "Analogical transfer"),
      l("提出突破常规的备选方案。", "Generate unconventional alternatives."),
      l(
        "从两个不同领域借用成熟机制，说明适用条件并设计原型。",
        "Borrow mechanisms from two other domains and outline a prototype.",
      ),
      l("类比在哪些关键条件下不成立？", "Where does the analogy break down?"),
    ],
    [
      l("实验负责人", "Experiment lead"),
      l("可证伪性", "Falsification"),
      l("把最大分歧转化为可验证的实验。", "Turn disagreement into a test."),
      l(
        "明确假设、对照、观测窗口和最低成功标准。",
        "Define hypothesis, control, observation window and success threshold.",
      ),
      l("什么结果意味着要放弃假设，而非继续投入？", "Which result would justify abandoning the hypothesis?"),
    ],
  ].map(([name, method, goal, evidence, challenge]) => ({ name, method, goal, evidence, challenge }))
}
export function initialLibrary(l: Copy, models: string[]): Library {
  const list = templates(l)
  const names = [l("产品评审", "Product review"), l("战略决策", "Strategy"), l("创意工作坊", "Ideation")]
  const briefs = [
    l("给出建议、体验取舍和最小验证方案。", "Recommend a direction, UX trade-offs and a minimal test."),
    l("比较备选方案，明确决策条件与止损点。", "Compare options, decision criteria and exit conditions."),
    l("给出三个不同方向，选出最值得验证的原型。", "Offer three directions and select a prototype to test."),
  ]
  return {
    selected: "0",
    teams: [
      [0, 1, 2],
      [3, 4, 5],
      [6, 0, 7],
    ].map((indices, n) => ({
      id: String(n),
      name: names[n],
      brief: briefs[n],
      rounds: 1,
      chair: models[0] ?? "",
      roles: indices.map((idx, i) => ({
        ...list[idx],
        id: String(i),
        enabled: true,
        model: models[i % models.length] ?? "",
      })),
    })),
  }
}
export function restoreLibrary(raw: string | null): Library | null {
  if (!raw) return null
  try {
    const data: Library = JSON.parse(raw)
    const unique = (rows: { id: string }[]) =>
      Array.isArray(rows) &&
      rows.every((row) => typeof row.id === "string" && row.id) &&
      new Set(rows.map((r) => r.id)).size === rows.length
    if (!unique(data.teams) || !data.teams.some((t) => t.id === data.selected)) return null
    for (const t of data.teams) {
      if (
        (t.mode !== undefined && !Object.hasOwn(modes, t.mode)) ||
        ![0, 1, 2].includes(t.rounds) ||
        ![t.name, t.chair, t.brief].every((x) => typeof x === "string") ||
        !unique(t.roles)
      )
        return null
      for (const r of t.roles)
        if (
          typeof r.enabled !== "boolean" ||
          ![r.model, r.name, r.goal, r.method, r.evidence, r.challenge].every((x) => typeof x === "string")
        )
          return null
    }
    return data
  } catch {
    return null
  }
}
export function issue(t: Team, available: string[], l: Copy) {
  const roles = t.roles.filter((r) => r.enabled)
  if (roles.length < 2) return l("至少启用两个角色", "Enable at least two roles")
  if (
    !t.name.trim() ||
    roles.some((r) => ![r.name, r.goal, r.method, r.evidence, r.challenge].every((v) => v.trim()))
  )
    return l("请补全团队名称与角色设定", "Complete the team name and role settings")
  if (new Set(roles.map((r) => r.name.trim().toLowerCase())).size !== roles.length)
    return l("请区分同名角色", "Give each role a distinct name")
  if (![t.chair, ...roles.map((r) => r.model)].every((m) => available.includes(m)))
    return l("请选择可用的参与模型与汇总模型", "Choose available models for the panel and summary")
  return ""
}
