import { memo, useRef, useState, type PointerEvent } from "react"
import { Check, Eraser, Pencil, Plus, Redo2, Undo2, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Switch } from "@nyssance/shadcn/vega/components/ui/switch"
import { SettingRow } from "@alwith/module-desktop-shell/settings"
import {
  blankFish,
  columns,
  fishPath,
  fitFish,
  paint,
  rows,
  saveFish,
  setAquariumVisible,
  templateFish,
  useAquariumVisible,
  useFish,
  type CustomFish,
} from "../layout/fish-data"
import "./aquarium.css"

function MiniFish({ pixels }: { pixels: string }) {
  return (
    <svg
      className="h-6 w-auto"
      viewBox={`0 0 ${columns} ${rows}`}
      fill="currentColor"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <path d={fishPath(pixels)} />
    </svg>
  )
}

// Only rebuild rows touched by a stroke.
const PixelRow = memo(function PixelRow({ line, y }: { line: string; y: number }) {
  return (
    <>
      {Array.from(line, (v, x) => (
        <button
          key={x}
          type="button"
          data-cell={y * columns + x}
          tabIndex={x === 0 && y === 0 ? 0 : -1}
          aria-label={`${x + 1}, ${y + 1}`}
          aria-pressed={v === "#"}
        />
      ))}
    </>
  )
})

export function AquariumSettings({ zh }: { zh: boolean }) {
  const visible = useAquariumVisible()
  const visibilityLabel = zh ? "显示鱼缸" : "Show aquarium"
  const list = useFish()
  const [editing, edit] = useState<string>()
  const [pixels, setPixels] = useState(blankFish)
  const [erase, setErase] = useState(false)
  const [past, setPast] = useState<string[]>([])
  const [future, setFuture] = useState<string[]>([])
  const stroke = useRef<{ pointer: number; ink: string; prev: number } | undefined>(undefined)
  if (pixels.length !== blankFish.length) setPixels(fitFish(pixels))
  const selected = list.find((item) => item.id === editing)
  const title = selected ? (zh ? "更新小鱼" : "Update fish") : zh ? "添加到鱼缸" : "Add to tank"
  function remember() {
    setPast((old) => [...old.slice(-49), pixels])
    setFuture([])
  }
  function replace(value: string) {
    if (value === pixels) return
    remember()
    setPixels(value)
  }
  function load(item?: CustomFish) {
    edit(item?.id)
    setPixels(item?.pixels ?? blankFish)
    setPast([])
    setFuture([])
    setErase(false)
  }
  function commit(next: CustomFish[]) {
    try {
      saveFish(next)
      return true
    } catch {
      toast.error(zh ? "无法保存小鱼" : "Could not save fish")
      return false
    }
  }
  function add() {
    if (!pixels.trim()) return
    const next = selected
      ? list.map((item) => (item.id === editing ? { ...item, pixels } : item))
      : [...list, { id: crypto.randomUUID(), pixels }]
    if (commit(next)) {
      load()
      toast.success(
        selected
          ? zh
            ? "已更新小鱼"
            : "Fish updated"
          : zh
            ? "已添加到鱼缸"
            : "Added to the sidebar aquarium",
      )
    }
  }
  function cell(e: PointerEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    const x = Math.floor(((e.clientX - r.left) * columns) / r.width)
    const y = Math.floor(((e.clientY - r.top) * rows) / r.height)
    return x < 0 || x >= columns || y < 0 || y >= rows ? -1 : y * columns + x
  }
  function begin(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || stroke.current || !(e.button === 0 || e.button === 2)) return
    const index = cell(e)
    if (index < 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const ink = e.button === 2 || erase ? " " : "#"
    stroke.current = { pointer: e.pointerId, ink, prev: index }
    remember()
    setPixels(paint(pixels, index, index, ink))
  }
  function draw(e: PointerEvent<HTMLDivElement>) {
    const active = stroke.current
    if (!active || active.pointer !== e.pointerId) return
    const index = cell(e)
    const { prev, ink } = active
    active.prev = index
    if (index >= 0 && index !== prev) setPixels((value) => paint(value, prev < 0 ? index : prev, index, ink))
  }
  function end(e: PointerEvent<HTMLDivElement>) {
    if (stroke.current?.pointer === e.pointerId) stroke.current = undefined
  }
  const controls = [
    { name: zh ? "画笔" : "Pencil", icon: Pencil, pressed: !erase, run: () => setErase(false) },
    { name: zh ? "橡皮擦" : "Eraser", icon: Eraser, pressed: erase, run: () => setErase(true) },
    {
      name: zh ? "撤销" : "Undo",
      icon: Undo2,
      disabled: !past.length,
      run: () => {
        setFuture([...future, pixels])
        setPixels(fitFish(past.at(-1)!))
        setPast(past.slice(0, -1))
      },
    },
    {
      name: zh ? "重做" : "Redo",
      icon: Redo2,
      disabled: !future.length,
      run: () => {
        setPast([...past, pixels])
        setPixels(fitFish(future.at(-1)!))
        setFuture(future.slice(0, -1))
      },
    },
  ]
  return (
    <section data-fish-editor="" className="flex flex-col gap-3 text-sm">
      <SettingRow title={visibilityLabel}>
        <Switch
          aria-label={visibilityLabel}
          checked={visible}
          className="data-checked:bg-blue-500"
          onCheckedChange={(enabled) => {
            try {
              setAquariumVisible(enabled)
            } catch {
              toast.error(zh ? "无法保存鱼缸设置" : "Could not save aquarium settings")
            }
          }}
        />
      </SettingRow>
      <div className="flex items-center gap-2">
        <h2 className="font-medium">{zh ? "绘制小鱼" : "Draw a fish"}</h2>
        <span className="text-xs text-muted-foreground">
          {columns} × {rows}
        </span>
        <div className="ms-auto flex items-center gap-1">
          {controls.map(({ name, icon: Icon, pressed, disabled, run }) => (
            <button
              key={name}
              type="button"
              onClick={run}
              title={name}
              aria-label={name}
              disabled={disabled}
              aria-pressed={pressed}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted aria-pressed:bg-blue-500/10 aria-pressed:text-blue-500 disabled:pointer-events-none disabled:opacity-30"
            >
              <Icon size={15} />
            </button>
          ))}
          <button
            className="ms-2 cursor-pointer text-xs text-muted-foreground hover:text-foreground disabled:opacity-40"
            disabled={!pixels.trim()}
            onClick={() => replace(blankFish)}
          >
            {zh ? "清空" : "Clear"}
          </button>
        </div>
      </div>
      <div
        className="fish-grid"
        style={{ gridTemplateColumns: `repeat(${columns},1fr)`, aspectRatio: `${columns}/${rows}` }}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={begin}
        onPointerMove={draw}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onClick={(e) => {
          if (e.detail !== 0 || !(e.target instanceof HTMLButtonElement)) return
          const index = Number(e.target.dataset.cell)
          replace(paint(pixels, index, index, erase || pixels[index] === "#" ? " " : "#"))
        }}
        onKeyDown={(e) => {
          if (!(e.target instanceof HTMLButtonElement)) return
          const index = Number(e.target.dataset.cell)
          const x = index % columns
          const offset: Record<string, number> = {
            ArrowLeft: x === 0 ? 0 : -1,
            ArrowRight: x === columns - 1 ? 0 : 1,
            ArrowUp: -columns,
            ArrowDown: columns,
          }
          if (!(e.key in offset)) return
          e.preventDefault()
          e.currentTarget.querySelector<HTMLButtonElement>(`[data-cell="${index + offset[e.key]}"]`)?.focus()
        }}
      >
        {Array.from({ length: rows }, (_, y) => (
          <PixelRow key={y} y={y} line={pixels.slice(y * columns, (y + 1) * columns)} />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {zh ? "鱼头朝右画。按住拖动绘制，右键擦除。" : "Face right. Drag to draw, right-click to erase."}
      </p>
      <div className="flex items-center gap-2">
        <div className="fish-preview min-w-0 flex-1 overflow-hidden">
          {pixels.trim() ? (
            <MiniFish pixels={pixels} />
          ) : (
            <button
              className="cursor-pointer text-xs text-muted-foreground hover:text-foreground"
              onClick={() => {
                replace(templateFish)
                setErase(false)
              }}
            >
              {zh ? "从线框鱼开始" : "Use fish template"}
            </button>
          )}
        </div>
        {selected && (
          <Button variant="ghost" size="sm" onClick={() => load()}>
            {zh ? "取消" : "Cancel"}
          </Button>
        )}
        <Button size="sm" disabled={!pixels.trim() || pixels === selected?.pixels} onClick={add}>
          {selected ? <Check /> : <Plus />}
          {title}
        </Button>
      </div>
      {list.length > 0 && (
        <div className="mt-2 border-t pt-4">
          <h3 className="mb-2 font-medium">
            {zh ? "我的小鱼" : "My fish"} <span className="text-xs text-muted-foreground">{list.length}</span>
          </h3>
          <div className="flex flex-wrap gap-2">
            {list.map((item, i) => (
              <div
                className="flex items-center rounded-lg border px-1 has-[button[aria-pressed=true]]:border-blue-500"
                key={item.id}
              >
                <button
                  className="cursor-pointer px-3 py-3"
                  aria-label={(zh ? "编辑小鱼 " : "Edit fish ") + (i + 1)}
                  title={zh ? "编辑" : "Edit"}
                  aria-pressed={editing === item.id}
                  onClick={() => load(item)}
                >
                  <MiniFish pixels={item.pixels} />
                </button>
                <button
                  className="cursor-pointer rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label={(zh ? "移除小鱼 " : "Remove fish ") + (i + 1)}
                  title={zh ? "移除" : "Remove"}
                  onClick={() => {
                    if (commit(list.filter((f) => f.id !== item.id)) && item.id === editing) load()
                  }}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
