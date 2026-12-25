import { fileURLToPath } from "node:url";
import { configureProject } from "@alwith/module-desktop-shell/build";
await configureProject(fileURLToPath(new URL("..", import.meta.url)), { icons: false });

// The device MCP carrier is a resource, separate from the native device library.
const manifest = Bun.file(new URL("../src-tauri/tauri.conf.json", import.meta.url))
const config = await manifest.json()
config.bundle.resources["resources/device"] = "device"
await Bun.write(manifest, JSON.stringify(config, null, 2) + "\n")
