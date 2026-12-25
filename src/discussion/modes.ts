import type { Copy, Team } from "./teams"

export const modes = {
  roundtable: [
    "专家圆桌",
    "Roundtable",
    "独立分析后交叉质疑",
    "Challenge independent perspectives",
    "按证据权衡，给出建议和待验证假设。",
  ],
  debate: [
    "正反辩论",
    "Debate",
    "交替分配正反方，由主持人裁决",
    "Alternate sides and adjudicate",
    "作为裁判比较双方最强论据，逐项裁定并说明胜负条件。",
  ],
  hats: [
    "六顶思考帽",
    "Six thinking hats",
    "把六种视角分配给各成员",
    "Distribute six perspectives",
    "按白红黑黄绿蓝六种视角归纳并形成行动方案。",
  ],
  brainstorm: [
    "头脑风暴",
    "Brainstorm",
    "先发散再合并、筛选创意",
    "Generate, combine and prioritize ideas",
    "合并重复创意，按新颖性、价值和可行性排序，选出原型。",
  ],
  vote: [
    "盲审投票",
    "Blind vote",
    "按编号匿名互评并计票",
    "Anonymous peer scoring",
    "仅按编号统计有效选票、平均分及票数，排除自投，说明平票及缺失情况。",
  ],
  redblue: [
    "红蓝对抗",
    "Red and blue",
    "蓝队构建方案，红队检验风险",
    "Design and stress-test solutions",
    "汇总风险、修订方案及残余风险，给出验收门槛。",
  ],
  feynman: [
    "费曼学习",
    "Feynman",
    "讲解、追问和纠错",
    "Explain, question and correct",
    "用易懂类比重新讲解，纠正误区，附一题自测与答案。",
  ],
  delphi: [
    "德尔菲法",
    "Delphi",
    "独立估计后两轮匿名修正",
    "Two rounds of anonymous revision",
    "对比初始和最终估计，给出中位数、分布、收敛情况和仍存在的分歧。",
  ],
} as const
export type Mode = keyof typeof modes
export function modeLabel(mode: Mode, l: Copy) {
  return l(modes[mode][0], modes[mode][1])
}
export function reviewCount(t: Team) {
  if (t.mode === "delphi") return 2
  if (t.mode === "vote") return 1
  return !t.mode || t.mode === "roundtable" ? t.rounds : Math.max(1, t.rounds)
}
export function assignment(mode: Mode, index: number, count: number, round: number) {
  switch (mode) {
    case "roundtable":
      return ""
    case "debate":
      return (
        (index % 2 ? "反方，反对题中主张或首选方案。" : "正方，支持题中主张或首选方案。") +
        (round ? "反驳对方最强论点，承认合理边界。" : "提出可检验的论据。")
      )
    case "hats":
      return (
        "请分别从以下思考帽发言。" +
        ["白帽事实", "红帽感受", "黑帽风险", "黄帽价值", "绿帽创意", "蓝帽过程"]
          .filter((_, i) => i % count === index || index % 6 === i)
          .join("、")
      )
    case "brainstorm":
      return round ? "组合他人的创意并提出一个可验证原型。" : "提出三个明显不同的创意，暂缓批评。"
    case "vote":
      return round
        ? "对每个其他编号按准确性、可行性给出总分（0–10）及理由，最后另起一行投一票，严格使用 VOTE: A2 格式，把 A2 替换为你选择的编号。"
        : "提交一个可供盲审的具体方案。"
    case "redblue":
      return index % 2
        ? "红队。找出失败场景与可复现实例，检验蓝队假设。"
        : "蓝队。设计可行方案，针对风险修订并提供验证方法。"
    case "feynman":
      return index % 2
        ? "学生。指出最难懂的地方和误区，提出具体追问并尝试复述。"
        : "老师。用日常类比讲清原理，回答追问并纠正误区。"
    case "delphi":
      return round
        ? "参考匿名估计，独立修订或维持自己的区间和信心，解释变化。"
        : "独立给出点估计、区间、单位和假设；无法量化时给出判断及条件。"
  }
}

// Count only one unambiguous ballot per reviewer, excluding self votes.
export function tally(entries: { key: string; answer?: string }[]) {
  const totals = new Map(entries.filter((x) => /^A\d+$/.test(x.key) && x.answer).map((x) => [x.key, 0]))
  let invalid = 0
  for (const row of entries.filter((x) => /^B\d+$/.test(x.key))) {
    const votes = [...(row.answer ?? "").matchAll(/^VOTE\s*[:：]\s*\[?(A\d+)\]?\s*$/gm)]
    const key = votes[0]?.[1]
    if (votes.length !== 1 || !totals.has(key) || key.slice(1) === row.key.slice(1)) {
      invalid++
      continue
    }
    totals.set(key, totals.get(key)! + 1)
  }
  return { votes: Object.fromEntries(totals), invalid }
}
