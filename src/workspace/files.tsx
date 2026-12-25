import app from "../../alwith.app.json"
import {useEditorPreferences} from "./editor-preferences"
import { useRef, useEffect, useState, useSyncExternalStore, useId } from "react"
import { ask, message } from "@tauri-apps/plugin-dialog"
import { openPath, openUrl, revealItemsInDir } from "@tauri-apps/plugin-opener"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { basename, createFileSystem } from "@alwith/module-fs"
import { commands } from "@alwith/module-fs/commands"
import { createTauriAdapter } from "@alwith/module-fs/tauri"
import {
  createEditorController,
  NewTabPage,
  EditorWorkbench,
  imagePreview,
  type EditorController,
} from "@alwith/module-editor"
import { FileTabs } from "@alwith/module-editor/tabs"
import { createFileTabs, type FileTabsController } from "@alwith/module-editor/tabs/core"
import { TabActionButton } from "@alwith/module-tabs/react"
import {
  getFileVisual,
  useFileIconTheme,
  FileVisualIcon,
  createFileTreeController,
  FileTree,
  type FileTreeController,
} from "@alwith/module-file-tree"
import { CodexMarkdownRenderer } from "@alwith/module-chat/markdown"
import { Allotment, type AllotmentHandle, LayoutPriority } from "allotment"
import { openDesktopGuide } from "@alwith/module-desktop-shell/native"
import { FolderTreeIcon, XIcon, FileTextIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useTheme } from "../theme"
import { report } from "./shared"

const editorMinimum = 200
const treeMinimum = 185

type Engine = ReturnType<typeof import("./code-editor").codeEditor>
type Project = {
  editor: EditorController
  tree: FileTreeController
  workspace: FileTabsController
  collapsed?: boolean
  engine?: Engine
}
type Controls = { width: number; setWidth: (width: number) => void; zh: boolean; sizeButton: React.ReactNode; close: () => void }
const projects = new Map<string, Project>()
function create(root: string, zh: boolean) {
  const fs = createFileSystem({ adapter: createTauriAdapter({ root }), reportError: report })
  const editor = createEditorController({
    fs,
    reportError: report,
    confirmClose: async (doc) => {
      const yes = zh ? "保存" : "Save",
        no = zh ? "不保存" : "Discard"
      const result = await message(zh ? "保存对 " + doc.path + " 的更改？" : "Save changes to " + doc.path + "?", {
        buttons: { yes, no, cancel: zh ? "取消" : "Cancel" },
      })
      return result === yes || result === "Yes" ? "save" : result === no || result === "No" ? "discard" : "cancel"
    },
  })
  const tree = createFileTreeController({
    fs,
    root,
    reportError: report,
    confirmReplace: (paths) =>
      ask((zh ? "替换以下文件？" : "Replace these files?") + "\n" + paths.join("\n"), { kind: "warning" }),
  })
  return { tree, editor, workspace: createFileTabs(editor) }
}

export function useWorkspaceShutdown(beforeClose?: () => Promise<void>) {
  const handoff = useRef(beforeClose)
  handoff.current = beforeClose
  useEffect(() => {
    const window = getCurrentWindow()
    let busy = false
    const stop = window.onCloseRequested(async (event) => {
      const dirty = [...projects.values()].filter((p) => p.editor.getSnapshot().documents.some((d) => d.dirty))
      if (!dirty.length && !handoff.current && !busy) return
      event.preventDefault()
      if (busy) return
      busy = true
      try {
        for (const p of dirty) if (!(await p.editor.prepareShutdown())) return
        await handoff.current?.()
        await window.destroy()
      } catch (e) {
        report(e)
      } finally {
        busy = false
      }
    })
    return () => {
      void stop.then((fn) => fn(), report)
    }
  }, [])
}

export function Files({ cwd, active: visible, ...controls }: { cwd: string; active: boolean } & Controls) {
  const { zh } = controls
  const [current, set] = useState<Project | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let disposed = false
    void commands
      .workspaceOpen(cwd)
      .then((root) => {
        if (disposed) return
        const active = projects.get(root) ?? create(root, zh)
        projects.set(root, active)
        set(active)
      })
      .catch((err) => {
        if (!disposed) {
          setFailed(true)
          report(err)
        }
      })
    return () => {
      disposed = true
    }
  }, [cwd, zh])
  useEffect(() => {
    if (!current) return
    current.tree.setActive(visible)
    if (visible) void current.tree.refresh().catch(report)
    return () => current.tree.setActive(false)
  }, [current, visible])
  if (!current)
    return (
      <div className="p-4 text-muted-foreground">
        {failed ? (zh ? "工作区打开失败" : "Could not open workspace") : zh ? "正在打开…" : "Opening…"}
      </div>
    )
  return <ProjectView project={current} {...controls} />
}
function ProjectView({ project, zh, sizeButton, close, width, setWidth }: { project: Project } & Controls) {
  const { editor, tree, workspace } = project
  const prefix = useId()
  const tabs = useSyncExternalStore(workspace.subscribe, workspace.getSnapshot)
  const [engine, setEngine] = useState(project.engine)

  const settings = useEditorPreferences()
  const iconTheme = useFileIconTheme(settings.iconTheme, report)
  const dark = useTheme() === "dark"
  const state = useSyncExternalStore(editor.subscribe, editor.getSnapshot)
  const doc = state.documents.find((d) => d.id === tabs.activeId)
  const [collapsed, collapse] = useState(project.collapsed ?? false)
  const [request, setRequest] = useState<{
    title: string
    value: string
    resolve: (s: string | null) => void
  } | null>(null)
  useEffect(() => () => request?.resolve(null), [request])
  const toggle = collapsed ? (zh ? "显示文件树" : "Show file tree") : zh ? "隐藏文件树" : "Hide file tree"
  const hide = zh ? "关闭工作区" : "Close workspace"
  const treeButton = (
    <Button
      size="icon"
      variant="ghost"
      className="size-7"
      title={toggle}
      aria-label={toggle}
      onClick={() => { project.collapsed = !collapsed; collapse(!collapsed) }}
    >
      <FolderTreeIcon className="size-4" />
    </Button>
  )
  const surface = useRef<HTMLDivElement>(null)
  const split = useRef<AllotmentHandle>(null)
  const treeColumn = useRef<HTMLDivElement>(null)
  // A narrow split may temporarily squeeze the tree. Restore the user's width
  // when space returns without treating a container resize as a sash drag.
  useEffect(() => {
    const container = surface.current
    if (!container || collapsed) return
    const observer = new ResizeObserver(([entry]) => {
      const total = Math.round(entry.contentRect.width)
      if (total < editorMinimum + treeMinimum) return
      const desired = Math.max(treeMinimum, Math.min(Math.round(width), total - editorMinimum))
      if (treeColumn.current?.offsetWidth !== desired) split.current?.resize([total - desired, desired])
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [collapsed, width])
  useEffect(() => {
    if (engine || doc?.kind !== "text") return
    let alive = true
    void import("./code-editor")
      .then((m) => {
        if (!alive) return
        project.engine ??= m.codeEditor(editor)
        setEngine(project.engine)
      })
      .catch(report)
    return () => {
      alive = false
    }
  }, [project, editor, doc?.kind, engine])
  const tabLabels = zh
    ? {
        newTab: "新标签页",
        close: "关闭",
        closeOthers: "关闭其他",
        closeRight: "关闭右侧",
        closeSaved: "关闭已保存",
        closeAll: "关闭全部",
        copyPath: "复制路径",
        reveal: "在文件管理器显示",
      }
    : {
        newTab: "New tab",
        close: "Close",
        closeOthers: "Close others",
        closeRight: "Close to right",
        closeSaved: "Close saved",
        closeAll: "Close all",
        copyPath: "Copy path",
        reveal: "Reveal",
      }

  const save = async () => {
    if (doc?.dirty) await editor.save(doc.id)
  }
  return (
    <div
      ref={surface}
      className="workspace-preview-surface h-full min-h-0 min-w-0"
      onKeyDownCapture={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "t") {
          e.preventDefault()
          e.stopPropagation()
          if (e.shiftKey) void workspace.reopenClosed().catch(report)
          else workspace.openNewTab()
          return
        }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s" && !e.shiftKey && doc) {
          e.preventDefault()
          e.stopPropagation()
          void save().catch(report)
        }
      }}
    >
      <Allotment
        ref={split}
        proportionalLayout={false}
        onDragEnd={(sizes) => {
          if (sizes?.[1]) {
            setWidth(sizes[1])
          }
        }}
      >
        <Allotment.Pane minSize={editorMinimum} priority={LayoutPriority.High}>
          <div className="workspace-editor-column flex h-full min-w-0 flex-col">
            <div className="workspace-tab-host alwith-editor">
              <FileTabs
                workspace={workspace}
                editor={editor}
                labels={tabLabels}
                prefix={prefix}
                renderFileIcon={(file) => (
                  <FileVisualIcon icon={getFileVisual(basename(file.path), dark, iconTheme)} width={16} height={16} />
                )}
                newTabIcon={<FileTextIcon className="size-4" />}
                onError={report}
                onCopyPath={(d) => navigator.clipboard.writeText(d.path)}
                onReveal={(d) => revealItemsInDir(d.path)}
                trailing={
                  <>
                    {collapsed && treeButton}
                    {sizeButton}
                    <TabActionButton title={hide} aria-label={hide} onClick={close}>
                      <XIcon className="size-4" />
                    </TabActionButton>
                  </>
                }
              />
            </div>
            <div className="file-workspace-editor min-h-0 flex-1">
              <EditorWorkbench
                controller={editor}
                tabBar={() => null}
                contentOverride={
                  doc
                    ? undefined
                    : () => (
                        <NewTabPage
                          title={zh ? `了解 ${app.productName}` : `Discover ${app.productName}`}
                          link={zh ? `${app.productName} 指南` : `${app.productName} guide`}
                          onTutorial={() => void openDesktopGuide(zh ? "使用指南" : "User guide").catch(report)}
                        />
                      )
                }
                renderTextEditor={engine ? (props) => engine.render(props, dark, settings) : undefined}
                actionsLabel={zh ? "更多操作" : "More actions"}
                onRevealPath={async (path) => {
                  collapse(false)
                  await tree.reveal(path)
                }}
                rootPath={tree.root}
                compactToolbar
                previews={[
                  imagePreview,
                  {
                    id: "markdown",
                    supports: (d) => d.kind === "text" && /\.(md|mdx|markdown)$/i.test(d.path),
                    render: (d) => (
                      <div className="h-full overflow-auto px-5 py-4">
                        <CodexMarkdownRenderer
                          text={d.text}
                          streaming={false}
                          host={{
                            theme: dark ? "dark" : "light",
                            copyLabel: zh ? "复制" : "Copy",
                            openLink: (url) => {
                              if (/^https?:\/\//i.test(url)) void openUrl(url).catch(report)
                            },
                          }}
                        />
                      </div>
                    ),
                  },
                ]}
                onError={report}
                onReveal={(d) => revealItemsInDir(d.path)}
                onOpenExternal={(d) => openPath(d.path)}
                labels={
                  zh
                    ? {
                        empty: "选择文件",
                        save: "保存",
                        saveAs: "另存为",
                        saving: "保存中",
                        close: "关闭",
                        edit: "编辑",
                        preview: "预览",
                        reload: "重新加载",
                        changed: "文件已在外部修改",
                        unsupported: "不支持预览此文件",
                        openExternal: "在外部打开",
                        loading: "加载中…",
                        tooLarge: "文件过大",
                        openAnyway: "仍要打开",
                        loadFailed: "读取失败",
                        retry: "重新加载",
                      }
                    : undefined
                }
              />
            </div>
          </div>
        </Allotment.Pane>
        <Allotment.Pane minSize={treeMinimum} priority={LayoutPriority.Low} preferredSize={width} visible={!collapsed}>
          <div ref={treeColumn} className="file-workspace-tree h-full">
            <FileTree
              controller={tree}
              explorerControl={treeButton}
              isDark={dark}
              iconTheme={iconTheme}
              activePath={doc?.path}
              onError={report}
              onOpenFile={async (path) => {
                await workspace.openFile(path)
              }}
              onPinFile={async (path) => {
                await workspace.openFile(path, true)
              }}
              onReveal={revealItemsInDir}
              onOpenExternal={openPath}
              onCopyPath={(p) => navigator.clipboard.writeText(p)}
              requestName={(action, value) =>
                new Promise((resolve) =>
                  setRequest({
                    resolve,
                    value,
                    title:
                      action === "rename"
                        ? zh
                          ? "重命名"
                          : "Rename"
                        : action === "file"
                          ? zh
                            ? "新建文件"
                            : "New file"
                          : zh
                            ? "新建文件夹"
                            : "New folder",
                  }),
                )
              }
              confirmDelete={(paths) =>
                ask((zh ? "确认删除以下内容？" : "Delete these items?") + "\n" + paths.join("\n"), {
                  kind: "warning",
                })
              }
              labels={
                zh
                  ? {
                      files: "文件",
                      filter: "筛选文件",
                      empty: "空文件夹",
                      loading: "加载中…",
                      refresh: "刷新",
                      newFile: "新建文件",
                      newFolder: "新建文件夹",
                      rename: "重命名",
                      remove: "删除",
                      copy: "复制",
                      cut: "剪切",
                      paste: "粘贴",
                      hidden: "隐藏文件",
                      openExternal: "在外部打开",
                    }
                  : undefined
              }
              explorerLabels={
                zh
                  ? {
                      search: "搜索文件",
                      collapse: "全部折叠",
                      more: "更多操作",
                      ignored: "忽略的文件",
                      newMarkdown: "新建 Markdown",
                      copyPath: "复制路径",
                      copyRelativePath: "复制相对路径",
                      reveal: "在文件管理器显示",
                      open: "打开",
                      explorer: "文件",
                      previousMatch: "上一个",
                      nextMatch: "下一个",
                      closeSearch: "关闭搜索",
                    }
                  : undefined
              }
            />
          </div>
        </Allotment.Pane>
      </Allotment>
      {request && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal()
          }}
          className="m-auto w-80 rounded-xl bg-background text-foreground shadow-xl backdrop:bg-black/25"
          onCancel={() => setRequest(null)}
        >
          <form
            className="grid gap-4 p-4"
            onSubmit={(e) => {
              e.preventDefault()
              const name = String(new FormData(e.currentTarget).get("name")).trim()
              if (name) {
                request.resolve(name)
                setRequest(null)
              }
            }}
          >
            <label>
              {request.title}
              <input
                name="name"
                autoFocus
                required
                defaultValue={request.value}
                className="mt-2 w-full rounded-lg border p-2"
                onFocus={(e) => e.currentTarget.select()}
              />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" type="button" onClick={() => setRequest(null)}>
                {zh ? "取消" : "Cancel"}
              </Button>
              <Button type="submit">{zh ? "确定" : "OK"}</Button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  )
}
