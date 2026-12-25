import { expect, test } from "bun:test"
import type { TerminalSnapshot } from "@alwith/module-terminal"
import {
  cliDisplaySnapshot,
  emptyCliExit,
  waitForCli,
  codexLaunch,
  exitThread,
  finishCli,
  preferredMode,
} from "../src/workspace/codex-cli"
import { readEditorPreferences } from "../src/workspace/editor-preferences"

const id = "01a29d46-8997-7532-902b-70824346c9c3"
const cwd = "/tmp/a $(echo bad) 'b'"
test("CLI uses an isolated PTY and never interpolates paths or draft IDs", () => {
  const launch = codexLaunch("/Applications/DIDI App/codex", id, cwd, true, false)
  expect(launch.cwd).toBe(cwd)
  expect(launch.command).toStartWith("unset NO_COLOR; exec ")
  expect(codexLaunch("codex.exe", id, cwd, false, true).command).toStartWith("$env:NO_COLOR = $null; & ")
  expect(launch.env?.COLORTERM).toBe("truecolor")
  expect(launch.command).not.toContain(cwd)
  expect(launch.command).not.toContain(id)
  expect(launch.command).not.toContain("resume")
  expect(launch.command).not.toContain("--no-alt-screen")
  expect(launch.sessionId).not.toBe(id)
  const resume = codexLaunch("/codex", id, cwd, false, false)
  expect(resume.terminalId).not.toBe(launch.terminalId)
  expect(resume.command).toEndWith("resume " + id)
  expect(resume.command).not.toContain("--no-alt-screen")
  expect(() => codexLaunch("/codex", id + ";whoami", cwd, false, false)).toThrow()
})

test("Codex shutdown distinguishes empty drafts and persisted CLI threads even on narrow screens", () => {
  const done = { state: "exited" as const, exitCode: 0, text: "Session ID: " + id }
  expect(exitThread(done)).toEqual({ id, saved: false })
  const text =
    "To continue this session, run:\n  codex resume " +
    id +
    "\nOr run codex resume --all and select local test."
  expect(exitThread({ ...done, text })).toEqual({ id, saved: true })
  const outputBase64 = btoa("\x1b]7501;state=clear\x1b\\\x1b[?25h" + text + "\r\n")
  expect(exitThread({ ...done, text: "wrapped", outputBase64 })).toEqual({ id, saved: true })
  expect(exitThread({ ...done, text: "user: codex resume " + id })).toBeNull()
  expect(exitThread({ ...done, text, exitCode: 1 })).toBeNull()
  expect(exitThread({ ...done, state: "running" })).toBeNull()
})

test("handoff waits for process exit and never writes into a running task", async () => {
  const view = {
    state: "running",
    generation: 1,
    sessionId: "cli",
    terminalId: "t",
    outputBase64: btoa("\x1b]7501;state=working"),
  } as TerminalSnapshot
  let notify = (s: TerminalSnapshot) => {
    void s
  }
  let writes = ""
  const port = {
    snapshot: async () => view,
    subscribe: (_a: string, _b: string, on: (s: TerminalSnapshot) => void) => {
      notify = on
      return () => {}
    },
    write: async (_view: unknown, data: string) => {
      writes += data
      notify({ ...view, state: "exited" })
    },
  }
  await expect(finishCli(port, view)).rejects.toThrow()
  expect(writes).toBe("")
  view.outputBase64 = btoa("\x1b]7501;state=idle")
  expect((await finishCli(port, view)).state).toBe("exited")
  expect(writes).toBe("\x04")
})

test("manual mode wins over defaults and invalid settings fall back to Chat", () => {
  expect(preferredMode("chat", "term")).toBe("chat")
  expect(preferredMode("term", "chat")).toBe("term")
  expect(preferredMode(null, "term")).toBe("term")
  expect(preferredMode("invalid", null)).toBe("chat")
})
test("editor preferences validate each value independently", () => {
  const defaults = readEditorPreferences(null)
  expect(readEditorPreferences("{")).toEqual(defaults)
  expect(defaults).toEqual({
    fontSize: 13,
    fontLigatures: false,
    wordWrap: false,
    minimap: true,
    lineNumbers: true,
    whitespace: false,
    iconTheme: "vscode-icons",
  })
  expect(
    readEditorPreferences(
      JSON.stringify({ fontSize: 200, lineNumbers: "off", iconTheme: "bad", wordWrap: true }),
    ),
  ).toEqual({ ...defaults, fontSize: 48, wordWrap: true })
  expect(readEditorPreferences(JSON.stringify({ iconTheme: "material-icon-theme" })).iconTheme).toBe(
    "material-icon-theme",
  )
})

test("CLI startup waits for the app and removes shell echo only from the displayed buffer", async () => {
  const shell = 'sh-3.2$ unset NO_COLOR; exec "$DIDI_CODEX" --no-daemon\r\n'
  const screen = "\x1b[?1049hCodex\x1b]7501;state=idle:app=codex\x1b\\"
  const initial = {
    state: "running",
    generation: 1,
    outputBase64: btoa(shell),
    outputStart: 0,
    text: shell,
  } as TerminalSnapshot
  let receive: (snapshot: TerminalSnapshot) => void = () => {}
  let disposed = false
  const ready = waitForCli(
    {
      subscribe: (_a, _b, listener) => {
        receive = listener
        return () => {
          disposed = true
        }
      },
    },
    initial,
    true,
  )
  receive(initial)
  expect(disposed).toBe(false)
  receive({ ...initial, outputBase64: btoa(shell + screen) })
  const snapshot = await ready
  expect(disposed).toBe(true)
  expect(atob(cliDisplaySnapshot(snapshot).outputBase64)).toBe(screen)
  expect(atob(snapshot.outputBase64)).toBe(shell + screen)
  await expect(
    waitForCli({ subscribe: () => () => {} }, { ...initial, state: "failed" }, true),
  ).rejects.toThrow()
})
test("only a clean empty CLI can omit its thread id on exit", () => {
  const clear = "\x1b]7501;state=clear\x1b\\"
  const empty = { state: "exited" as const, exitCode: 0, outputStart: 0, outputBase64: btoa(clear) }
  expect(emptyCliExit(empty)).toBe(true)
  expect(emptyCliExit({ ...empty, exitCode: 1 })).toBe(false)
  expect(emptyCliExit({ ...empty, outputStart: 12 })).toBe(false)
  expect(emptyCliExit({ ...empty, outputBase64: btoa("7501;state=working" + clear) })).toBe(false)
  expect(emptyCliExit({ ...empty, outputBase64: btoa(clear + "codex resume " + id) })).toBe(false)
})
