// Coordinates are normalized against the entire selected display, including its menu bar.
const point = { type: "integer", minimum: 0, maximum: 1000 }
const xy = { x: point, y: point }
const box = { ...xy, x2: point, y2: point }
const choice = (...values: string[]) => ({ type: "string", enum: values })
const effect = {
  ...choice("routine", "sensitive", "uncertain"),
  description:
    "Classify the effect using the visible target and the user's intent. Mark deletion, payment, sending, publishing, permissions, credentials and irreversible changes sensitive. Mark unknown targets uncertain. For drag check both ends. For typing and shortcuts check the focused field. Mark command execution, secret entry, and Enter that sends or submits sensitive.",
}
const specs = {
  computer_open: {
    app: {
      type: "string",
      maxLength: 128,
      description:
        "Exact installed macOS app name, including localized names such as 飞书, Feishu or Lark. Use browser for Safari. No paths, URLs or arguments.",
    },
  },
  computer_url: { url: { type: "string", maxLength: 512 } },
  computer_move: xy,
  computer_click: { ...xy, button: choice("left", "right", "double"), effect },
  computer_drag: { ...box, effect },
  computer_scroll: { ...xy, lines: { type: "integer", minimum: -12, maximum: 12 } },
  computer_type: { effect, text: { type: "string", maxLength: 256 } },
  computer_key: {
    effect,
    key: choice(
      "enter",
      "tab",
      "backspace",
      "left",
      "right",
      "up",
      "down",
      "cmd+l",
      "cmd+f",
      "cmd+t",
      "cmd+a",
    ),
  },
  computer_draw: box,
  computer_mark: { ...box, shape: choice("ellipse", "arrow", "line", "highlight") },
  computer_clear: {},
}
export const driveTools = Object.entries(specs).map(([name, properties]) => ({
  name,
  description:
    "Perform " +
    name +
    " and acknowledge execution. Coordinates 0–1000 from top left. Scroll positive down. Draw highlights a rectangle. URL must be HTTPS. Some actions require local confirmation.",
  inputSchema: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
  annotations: { readOnlyHint: false, destructiveHint: name !== "computer_open", openWorldHint: true },
}))
export function validAction(name: string, args: unknown) {
  if (!Object.hasOwn(specs, name) || !args || typeof args !== "object" || Array.isArray(args)) return false
  const fields = specs[name as keyof typeof specs]
  if (Object.keys(args).length !== Object.keys(fields).length) return false
  for (const [field, rule] of Object.entries(fields)) {
    const v = (args as Record<string, unknown>)[field]
    if ("enum" in rule) {
      if (typeof v !== "string" || !rule.enum.includes(v)) return false
    } else if ("maximum" in rule) {
      if (typeof v !== "number" || !Number.isInteger(v) || v < rule.minimum || v > rule.maximum) return false
    } else {
      if (typeof v !== "string" || !v.trim() || v.length > rule.maxLength || /[\p{Cc}\p{Cf}]/u.test(v))
        return false
      if (field === "app" && (v !== v.trim() || /^[-.~]/.test(v) || /[\\/:]/.test(v))) return false
      if (field === "url") {
        try {
          const url = new URL(v)
          if (
            url.protocol !== "https:" ||
            url.username ||
            url.password ||
            (url.href !== v && url.href !== v + "/")
          )
            return false
        } catch {
          return false
        }
      }
    }
  }
  return true
}
