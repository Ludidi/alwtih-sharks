import type { EditorPreferences } from "./editor-preferences"
import { createMonacoEngine } from "@alwith/module-editor/monaco"
import type { EditorController, TextEditorProps } from "@alwith/module-editor"
import * as monaco from "monaco-editor"
import EditorWorker from "monaco-editor/editor/editor.worker?worker"
import TSWorker from "monaco-editor/languages/features/typescript/ts.worker?worker"
import HTMLWorker from "monaco-editor/languages/features/html/html.worker?worker"
import CSSWorker from "monaco-editor/languages/features/css/css.worker?worker"
import JSONWorker from "monaco-editor/languages/features/json/json.worker?worker"

self.MonacoEnvironment = {
  getWorker(_, label) {
    switch (label) {
      case "typescript":
      case "javascript":
        return new TSWorker()
      case "css":
      case "scss":
      case "less":
        return new CSSWorker()
      case "html":
      case "handlebars":
      case "razor":
        return new HTMLWorker()
      case "json":
        return new JSONWorker()
      default:
        return new EditorWorker()
    }
  },
}
export function codeEditor(editor: EditorController) {
  const engine = createMonacoEngine(monaco, editor)
  return {
    render: (props: TextEditorProps, dark: boolean, prefs: EditorPreferences) => (
      <engine.Editor
        {...props}
        theme={dark ? "dark" : "light"}
        options={{
          fontSize: prefs.fontSize,
          fontLigatures: prefs.fontLigatures,
          wordWrap: prefs.wordWrap ? "on" : "off",
          minimap: { enabled: prefs.minimap },
          lineNumbers: prefs.lineNumbers ? "on" : "off",
          renderWhitespace: prefs.whitespace ? "all" : "none",
        }}
      />
    ),
    dispose: engine.dispose,
  }
}
