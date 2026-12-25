import { CpuIcon, GitBranchIcon, MessagesSquareIcon, RssIcon } from "lucide-react"

export const subscriptionPages = [
  { id: "releases", icon: GitBranchIcon },
  { id: "subscriptions", icon: RssIcon },
  { id: "modelSubscriptions", icon: CpuIcon },
  { id: "discussion", icon: MessagesSquareIcon },
] as const

const initialOrder = [...subscriptionPages.map(page => page.id), "vibemon", "plugins"] as const
export type MenuPage = (typeof initialOrder)[number]

export function menuOrder(saved: unknown): MenuPage[] {
  const valid = Array.isArray(saved) ? saved.filter((id): id is MenuPage => initialOrder.includes(id)) : []
  return [...new Set([...valid, ...initialOrder])]
}

export const menuKey = (account: string) => "leading-order.v1." + account

export function readMenuOrder(account?: string): MenuPage[] {
  try {
    return menuOrder(account && JSON.parse(localStorage.getItem(menuKey(account)) ?? "null"))
  } catch {
    return menuOrder(null)
  }
}
