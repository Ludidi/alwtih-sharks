import { execFileSync } from "node:child_process"
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

const hdi = "/usr/bin/hdiutil"
const disk = "/usr/sbin/diskutil"
function run(command: string, ...args: string[]) {
  return execFileSync(command, args, {
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 15000,
    windowsHide: true,
  })
}
function plist(data: Buffer) {
  return JSON.parse(
    execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", "-"], {
      input: data,
      stdio: ["pipe", "pipe", "ignore"],
    }).toString(),
  )
}
const sectors = 524288
export function isOwnedRam(images: Record<string, unknown>[], device: string) {
  return (
    /^\/dev\/disk\d+$/.test(device) &&
    images.some(
      (image) =>
        image["image-path"] === "ram://" + sectors &&
        Array.isArray(image["system-entities"]) &&
        image["system-entities"].some((entity) => entity["dev-entry"] === device),
    )
  )
}
export function macVolume() {
  const name = "Sharks-" + crypto.randomUUID().slice(0, 12)
  const dev = run(hdi, "attach", "-nomount", "ram://" + sectors)
    .toString()
    .trim()
  let mountDir = ""
  const owned = () => isOwnedRam(plist(run(hdi, "info", "-plist")).images, dev)
  const dispose = () => {
    if (!owned()) throw Error("unmount")
    const mounted = plist(run(disk, "info", "-plist", dev))
    if (mounted.VolumeName && mounted.VolumeName !== name) throw Error("unmount")
    if (mounted.MountPoint && mounted.MountPoint !== join(mountDir, name)) throw Error("unmount")
    run(hdi, "detach", dev, "-force")
    if (mountDir) rmSync(mountDir, { recursive: true, force: true })
  }
  try {
    if (!owned()) throw Error("isolation")
    const info = plist(run(disk, "info", "-plist", dev))
    if (
      info.TotalSize !== sectors * 512 ||
      !info.WholeDisk ||
      info.DeviceNode !== dev ||
      info.VirtualOrPhysical !== "Virtual" ||
      info.MountPoint ||
      info.VolumeName ||
      info.BusProtocol !== "Disk Image" ||
      !owned()
    )
      throw Error("isolation")
    run("/sbin/newfs_hfs", "-v", name, dev)
    // Restrict traversal even if macOS mounts the volume with ownership disabled.
    mountDir = mkdtempSync("/private/tmp/sharks-ram-")
    chmodSync(mountDir, 0o700)
    const root = join(mountDir, name)
    mkdirSync(root, { mode: 0o700 })
    run(disk, "mount", "nobrowse", "-mountPoint", root, dev)
    const mounted = plist(run(disk, "info", "-plist", dev))
    if (mounted.MountPoint !== root || !owned() || statSync(root).dev === statSync(mountDir).dev)
      throw Error("isolation")
    return { root, dispose }
  } catch (e) {
    dispose()
    throw e
  }
}

function windowsVolume() {
  // Never assume TEMP or a drive letter refers to a memory disk.
  const ps = join(
    process.env.SystemRoot || "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  )
  const root = run(
    ps,
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    "[IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Ram' -and $_.IsReady -and $_.AvailableFreeSpace -gt 256MB } | Select-Object -First 1 -ExpandProperty Name",
  )
    .toString()
    .trim()
  if (!/^[A-Za-z]:\\$/.test(root)) throw Error("isolation")
  return { root, dispose: () => {} }
}

export function privateHome() {
  const auth = join(process.env.CODEX_HOME || join(homedir(), ".codex"), "auth.json")
  if (!existsSync(auth)) throw Error("account")
  const volume = process.platform === "darwin" ? macVolume() : windowsVolume()
  let dir = ""
  const dispose = () => {
    try {
      if (dir) rmSync(dir, { recursive: true, force: true })
    } finally {
      volume.dispose()
    }
  }
  try {
    dir = mkdtempSync(join(volume.root, "live-"))
    if (process.platform === "win32") {
      const ps = join(
        process.env.SystemRoot || "C:\\Windows",
        "System32",
        "WindowsPowerShell",
        "v1.0",
        "powershell.exe",
      )
      const sid = run(
        ps,
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "[Security.Principal.WindowsIdentity]::GetCurrent().User.Value",
      )
        .toString()
        .trim()
      if (!/^S-[0-9-]+$/.test(sid)) throw Error("isolation")
      run(
        join(process.env.SystemRoot || "C:\\Windows", "System32", "icacls.exe"),
        dir,
        "/inheritance:r",
        "/grant:r",
        "*" + sid + ":(OI)(CI)F",
      )
    } else chmodSync(dir, 0o700)
    const home = join(dir, "codex"),
      workspace = join(dir, "workspace")
    mkdirSync(home, { mode: 0o700 })
    mkdirSync(workspace, { mode: 0o700 })
    copyFileSync(auth, join(home, "auth.json"))
    chmodSync(join(home, "auth.json"), 0o600)
    return {
      dir,
      workspace,
      dispose,
      env: {
        CODEX_HOME: home,
        ALWITH_RUNTIME_ATTENTION: join(dir, "attention"),
        TMPDIR: dir,
        TEMP: dir,
        TMP: dir,
        CODEX_APP_SERVER_MANAGED_CONFIG_PATH: join(dir, "managed.toml"),
      },
    }
  } catch (e) {
    dispose()
    throw e
  }
}
