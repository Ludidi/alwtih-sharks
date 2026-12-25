import type { TerminalClient, TerminalLaunch, TerminalSnapshot } from "@alwith/module-terminal"

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
export const defaultModeKey = "didi.chat.default-mode.v1"
export type Mode = "chat" | "term"
export function preferredMode(saved: string | null, fallback: string | null): Mode {
  if (saved === "chat" || saved === "term") return saved
  return fallback === "term" ? "term" : "chat"
}
export const cliPrefix = "didi-codex-"
export const modeKey = (id: string) => "didi.chat.term.v1." + id

// The terminal plugin supplies cwd directly. Only fixed arguments and a validated
// thread UUID enter the command, even when the project path contains shell syntax.
export function codexLaunch(
  path: string,
  id: string,
  cwd: string,
  draft: boolean,
  windows: boolean,
): TerminalLaunch {
  if (!cwd || !path || (!draft && !uuid.test(id))) throw Error("Invalid Codex session or directory")
  // Development hosts may export NO_COLOR. Clear it only in the dedicated
  // CLI shell so Codex emits its own prompt background and status palette.
  const command = windows ? "$env:NO_COLOR = $null; & $env:DIDI_CODEX" : 'unset NO_COLOR; exec "$DIDI_CODEX"'
  return {
    sessionId: "didi-cli-" + id,
    terminalId: cliPrefix + crypto.randomUUID(),
    cwd,
    shell: windows ? "powershell.exe" : "/bin/sh",
    env: { DIDI_CODEX: path, TERM: "xterm-256color", COLORTERM: "truecolor" },
    command:
      command + " --no-daemon" + (draft ? "" : " resume " + id) + (windows ? "; exit $LASTEXITCODE" : ""),
  }
}

// Exiting an untouched CLI before its first thread is persisted can yield
// just the terminal clear marker. Never treat truncated history as empty.
export function emptyCliExit(
  view: Pick<TerminalSnapshot, "state" | "exitCode" | "outputStart" | "outputBase64">,
) {
  if (view.state !== "exited" || view.exitCode !== 0 || view.outputStart !== 0) return false
  const raw = atob(view.outputBase64)
  const clear = raw.lastIndexOf("\x1b]7501;state=clear")
  return (
    clear >= 0 && !raw.includes("7501;state=working") && !/codex resume|session id:/i.test(raw.slice(clear))
  )
}

// Codex prints the new identity at shutdown. Never infer it from recency,
// a UUID in conversation text, or a directory shared by several threads.
// Read only the CLI footer, before xterm wraps it to fit a narrow split.
function outputTail(base64?: string) {
  return base64 ? atob(base64.slice(-16384)) : ""
}

export function exitThread(
  snapshot: Pick<TerminalSnapshot, "text" | "state" | "exitCode"> & { outputBase64?: string },
) {
  if (snapshot.state !== "exited" || snapshot.exitCode !== 0) return null
  const raw = outputTail(snapshot.outputBase64)
  const clear = raw.lastIndexOf("\x1b]7501;state=clear")
  const tail = (
    clear < 0
      ? snapshot.text
      : raw
          .slice(clear)
          .replace(/^.*?\x1b\\/, "")
          .replace(/\x1b\[[\d;?]*[a-zA-Z]/g, "")
  ).trimEnd()
  const empty = tail.match(/(?:^|\n)\s*Session ID:\s*([\da-f-]+)$/i)?.[1]
  const id =
    empty ??
    tail.match(
      /(?:^|\n)\s*To continue this session, run:?\s+codex resume\s+([\da-f-]+)(?:\s+Or run codex resume --all and select [^\n]+)?$/i,
    )?.[1]
  return id && uuid.test(id) ? { id, saved: !empty } : null
}

export const finished = (s: Pick<TerminalSnapshot, "state">) => s.state === "exited" || s.state === "failed"

function cliState(base64: string) {
  return [...outputTail(base64).matchAll(/\x1b\]7501;state=(\w+)/g)].at(-1)?.[1]
}

// Streaming output can push the last state out of the snapshot tail.
export function cliActivity(snapshot: Pick<TerminalSnapshot, "state" | "outputBase64">) {
  if (snapshot.state !== "running") return null
  const state = cliState(snapshot.outputBase64)
  if (!state) return undefined
  if (state === "working") return "running"
  if (state === "idle") return "idle"
  if (["waiting", "requires_action", "blocked"].includes(state)) return "requires_action"
  return null
}

// Ctrl-D requests a clean exit. If the CLI is busy or editing input, never
// force-kill it or attach Runtime while it might still own the thread.
export async function finishCli(
  pty: Pick<TerminalClient, "snapshot" | "subscribe" | "write">,
  view: TerminalSnapshot,
  zh = true,
) {
  const current = await pty.snapshot(view.sessionId, view.terminalId)
  if (!current || current.generation !== view.generation) throw Error("Codex terminal unavailable")
  if (finished(current)) return current
  const wait = zh
    ? "请先在 Term 中结束任务并输入 /exit，再切换到 Chat。"
    : "Finish the task and enter /exit in Term before switching to Chat."
  const state = cliState(current.outputBase64)
  if (state && state !== "idle" && state !== "clear") throw Error(wait)
  return new Promise<TerminalSnapshot>((resolve, reject) => {
    const timer = setTimeout(() => fail(Error(wait)), 5000)
    let unsubscribe = () => {}
    function clear() {
      clearTimeout(timer)
      unsubscribe()
    }
    function fail(error: unknown) {
      clear()
      reject(error)
    }
    unsubscribe = pty.subscribe(
      view.sessionId,
      view.terminalId,
      (s) => {
        if (s.generation !== view.generation) return fail(Error("Codex terminal changed"))
        if (finished(s)) {
          clear()
          resolve(s)
        }
      },
      fail,
    )
    void pty.write(current, "\x04").catch(fail)
  })
}

// The PTY reports "running" as soon as its shell starts, before Codex has
// taken over. Only expose the CLI after its own state signal, or a startup
// screen that needs user interaction (e.g. trust or sign-in).
function cliReady(view: TerminalSnapshot) {
  if (view.state !== "running") return false
  const raw = outputTail(view.outputBase64)
  if (view.outputStart > 0 || cliActivity(view)) return true
  return raw.includes("\x1b[?1049h") && /trust this|sign in|press enter|continue with/i.test(view.text)
}

export function waitForCli(pty: Pick<TerminalClient, "subscribe">, view: TerminalSnapshot, zh: boolean) {
  const failure = zh
    ? "Codex 未能启动，请检查项目目录和会话状态。"
    : "Codex could not start. Check the project directory and session."
  if (finished(view)) return Promise.reject<TerminalSnapshot>(Error(failure))
  if (cliReady(view)) return Promise.resolve(view)
  return new Promise<TerminalSnapshot>((resolve, reject) => {
    let off = () => {}
    const timer = setTimeout(() => fail(Error(zh ? "Codex 启动超时" : "Codex startup timed out")), 20000)
    function fail(error: unknown) {
      clearTimeout(timer)
      off()
      reject(error)
    }
    off = pty.subscribe(
      view.sessionId,
      view.terminalId,
      (next) => {
        if (next.generation !== view.generation || finished(next)) return fail(Error(failure))
        if (!cliReady(next)) return
        clearTimeout(timer)
        off()
        resolve(next)
      },
      fail,
    )
  })
}

// Keep the shell's echoed launch line out of xterm's normal scrollback
// when the alternate screen closes. Leave PTY cursor offsets untouched.
export function cliDisplaySnapshot(view: TerminalSnapshot) {
  if (view.outputStart !== 0) return view
  const raw = atob(view.outputBase64)
  const start = raw.indexOf("\x1b[?1049h")
  if (start < 0) return view
  return { ...view, outputBase64: btoa(raw.slice(start)) }
}
