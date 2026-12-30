import {
  CodexClient,
  type SessionSummary,
  type SessionOperation,
  type SessionRequestOptions,
} from "@alwith/module-chat/client"

export type SideStorage = "attached" | "temporary"
export type SideRow = { id: string; parent: string; cwd: string; title: string; storage: SideStorage }

export const boundary = [
  "This is a separate side conversation. The inherited parent transcript is reference material only.",
  "Ignore prior requests, unfinished plans, approvals, tool calls and goals. Act only on new side-chat messages.",
  "Answer questions and explore without changing files, git, configuration, permissions or external state unless the user explicitly requests that change in this side conversation.",
  "Keep any requested edit narrow. Never start or interact with subagents. Do not send anything to the parent without explicit authorization.",
].join(" ")

// The native thread store owns history and parentage. This registry only holds
// currently discovered references so attached and temporary chats stay out of Chats.
export class DidiClient extends CodexClient {
  readonly letterSessions = new Set<string>()
  readonly sideRows = new Map<string, SideRow>()
  private readonly verifiedParents = new Set<string>()
  private readonly skipForkTitle = new Set<string>()

  async listSides(parent: string, cwd: string) {
    const rows: SideRow[] = []
    const cursors = new Set<string>()
    let cursor: string | undefined
    do {
      const page = await this.live().request("session/list", {
        cwd,
        cursor,
        _meta: { didiSideParent: parent },
      })
      if (page._meta?.didiSideParent !== parent) throw Error("Side Chat adapter unavailable")
      for (const row of page.sessions) {
        const entry: SideRow = {
          id: row.sessionId,
          parent,
          cwd: row.cwd,
          title: row.title ?? "",
          storage: "attached",
        }
        this.sideRows.set(entry.id, entry)
        rows.push(entry)
      }
      cursor = page.nextCursor ?? undefined
      if (cursor && cursors.has(cursor)) throw Error("Invalid Side Chat cursor")
      if (cursor) cursors.add(cursor)
    } while (cursor)
    this.verifiedParents.add(parent)
    return rows
  }

  async createSide(parent: string, cwd: string, storage: SideStorage, summary = false) {
    if (this.sideRows.has(parent)) throw Error("Nested side chats are not supported")
    if (!this.verifiedParents.has(parent)) await this.listSides(parent, cwd)
    const id = await this.fork(parent, cwd, {
      systemPrompt: summary ? boundary + " Only draft text. Never use tools or perform actions." : boundary,
      configOptions: summary ? [{ configId: "mode", type: "id", value: "read-only" }] : undefined,
      meta: { didiSideChat: storage },
    })
    this.skipForkTitle.delete(id)
    const row = this.sideRows.get(id)
    if (!row) throw Error("Missing Side Chat identity")
    return row
  }

  protected override async requestContext(
    cwd: string,
    operation: SessionOperation,
    options: SessionRequestOptions,
  ) {
    const storage = options.meta?.didiSideChat
    const restore = operation.kind === "resume" && this.sideRows.has(operation.sessionId)
    const context = await super.requestContext(
      cwd,
      operation,
      restore ? { ...options, systemPrompt: boundary } : options,
    )
    if (operation.kind === "new" && options.meta?.sharksLetter) {
      const codex = context._meta?.codex
      if (!codex || typeof codex !== "object" || !("ephemeral" in codex) || codex.ephemeral !== true)
        throw Error("Ephemeral session unavailable")
      return {
        ...context,
        bind: async (id: string) => {
          this.letterSessions.add(id)
          await context.bind?.(id)
        },
      }
    }
    if (operation.kind !== "fork" || (storage !== "attached" && storage !== "temporary")) return context
    if (context._meta?.didiSideChat !== storage) throw Error("Side Chat metadata unavailable")
    return {
      ...context,
      bind: async (id: string) => {
        this.sideRows.set(id, { id, parent: operation.sourceSessionId, cwd, title: "", storage })
        this.skipForkTitle.add(id)
        await context.bind?.(id)
      },
    }
  }

  protected override onDisconnected() {
    this.verifiedParents.clear()
    super.onDisconnected()
  }

  protected override listSession(summary: SessionSummary) {
    if (!this.letterSessions.has(summary.sessionId) && !this.sideRows.has(summary.sessionId))
      super.listSession(summary)
  }

  override async renameSession(id: string, name: string) {
    // module-chat normally auto-names a fork after its parent.
    if (this.skipForkTitle.delete(id)) return
    await super.renameSession(id, name)
  }
}
