// Only patch the adapter copy produced by stageChatEngine. Fail closed on
// upstream changes instead of accidentally creating ordinary, visible forks.
export function patchSideChat(source: string, version: string) {
  if (version !== "0.7.115") throw Error("Revalidate DIDI Side Chat for adapter " + version)
  function replace(before: string, after: string) {
    if (source.split(before).length !== 2)
      throw Error("Unexpected Side Chat patch anchor: " + before.slice(0, 80))
    source = source.replace(before, () => after)
  }
  replace(
    "    deferGoalContinuation: true,",
    `    ...(request._meta?.didiSideChat === "attached"
      ? { attachToSource: true }
      : request._meta?.didiSideChat === "temporary"
        ? { ephemeral: true }
        : { deferGoalContinuation: true }),`,
  )
  replace(
    "  dependencies.forkCreated(response.thread.id);",
    `  const side = request._meta?.didiSideChat;
  if (side === "attached" && response.thread.attachedToThreadId !== request.sessionId ||
      side === "temporary" && !response.thread.ephemeral) {
    await dependencies.releaseFailedFork(response.thread.id);
    throw Error("Codex did not confirm Side Chat storage");
  }
  if (!side) dependencies.forkCreated(response.thread.id);`,
  )
  replace(
    "    lineage = await readSessionLineage(dependencies.codexClient, response.thread);",
    `    lineage = side === "temporary" ? {
      projectId: response.thread.projectId ?? null, nativeSessionId: response.thread.sessionId,
      forkedFromId: request.sessionId, forkedAtTurnId: null
    } : await readSessionLineage(dependencies.codexClient, response.thread);`,
  )
  replace(
    "      if (storedInput.inputConfig)\n        await writeSessionInputConfig(this.inputConfigClient, forked.sessionId,",
    `      if (storedInput.inputConfig && request._meta?.didiSideChat !== "temporary")
        await writeSessionInputConfig(this.inputConfigClient, forked.sessionId,`,
  )
  // A new side panel starts with an empty transcript. Codex retains the inherited
  // context internally. Ephemeral threads cannot be read back from the history API.
  replace(
    "    const { sessionId } = await this.forkSession(request);",
    `    const { sessionId } = await this.forkSession(request);
    if (params._meta?.didiSideChat) {
      return { sessionId, ...this.createSessionSetupResponseV2(this.getSessionState(sessionId)) };
    }`,
  )
  replace(
    "  return !thread.ephemeral && isInteractiveSource(thread)",
    "  return !thread.attachedToThreadId && !thread.ephemeral && isInteractiveSource(thread)",
  )
  replace(
    "  async listSessions(params) {\n    const appServer = this.ensureAppServer();",
    `  async listSessions(params) {
    const parent = params._meta?.didiSideParent;
    if (parent != null) {
      if (typeof parent !== "string" || !parent.trim()) throw Error("Invalid side chat parent");
      await this.ensureAppServer();
      const page = await this.runWithProcessCheck(() => this.codexAcpClient.appServerClient.threadList({
        attachedToThreadId: parent, limit: 100, cursor: params.cursor ?? null,
        sortKey: "recency_at", archived: false, modelProviders: [], sourceKinds: []
      }));
      return {
        _meta: { didiSideParent: parent },
        nextCursor: page.nextCursor ?? null,
        sessions: page.data.filter(t => t.attachedToThreadId === parent && !t.ephemeral).map(t => ({
          sessionId: t.id, cwd: t.cwd, title: t.name || null,
          updatedAt: new Date(t.updatedAt * 1000).toISOString()
        }))
      };
    }
    const appServer = this.ensureAppServer();`,
  )
  return source
}
