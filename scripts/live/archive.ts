import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

// There is no default archive path. Only the native host can supply one after opt-in.
export function saveFrame(folder: string | undefined, data: string, sequence: number) {
  if (!folder) return
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  writeFileSync(join(folder, Date.now() + "-" + sequence + ".jpg"), Buffer.from(data, "base64"), {
    mode: 0o600,
    flag: "wx",
  })
}
