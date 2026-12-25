<h1 align="center">ALwith Sharks</h1>

<p align="center">
  <img src="./assets/icon.png" alt="ALwith Sharks 像素鲨鱼图标" width="160" height="160">
</p>

<p align="center">🦈 用 <a href="https://github.com/ALwith-ai/alwith-u">ALwith U</a> 养了条桌面鲨鱼。每次我写出 bug，它都给我竖大拇指。</p>

## 本地开发

安装 Bun、Rust 和对应平台的原生构建工具后，在项目根目录运行以下命令。

```sh
bun install --frozen-lockfile
bun run app-config
bun run dev:tauri
```

项目使用 [AGPL-3.0](LICENSE) 许可证。第三方组件的授权及来源见 [第三方声明](THIRD_PARTY_NOTICES.md)。

## Development notes

Install Bun, Rust and your platform's native build tools (Xcode command line tools on macOS; Visual Studio C++ Build Tools and WebView2 on Windows), then install the locked dependencies:

```sh
bun install --frozen-lockfile
```

For the optional Fabric commands, install Python and Fabric:

```sh
uv tool install fabric
fab u      # Update Bun and Cargo dependencies within declared ranges; report newer releases
fab dev    # Run the desktop app with Hasgard enabled
fab check  # Check frontend and native compilation without starting a chat
fab build  # Build the desktop app and installer using local signing settings
```

`fab tauri` is an alias for `fab dev`; `fab u` is an alias for `fab upgrade`. Dependency updates change lockfiles and do not require a Git remote. Commands run from this project's directory and stop on failure. Tauri's hooks stage the published Runtime and build or serve the frontend. No maintainer checkout is required.

The template stages macOS Apple Silicon and Windows x64 binaries. Windows uses NSIS for local installer builds; the optional release workflow below currently covers macOS only.

Fabric is optional: `bun run app-config` followed by `bun run dev:tauri` or `bun run tauri build` uses the same workflow.

Edit `alwith.app.json` to change your app's branding. Edit the generated pages directly to customize the interface.

## Application tests

Run `bun run test` for isolated application wiring tests, `bun run verify` for frontend gates, and `bun run verify:native` (also `fab check`) for staging, vendor signatures and native compilation. Tests are included in generated projects. See [testing and acceptance](docs/testing.md) for Hasgard scenarios, enabled-module checks and separately authorized live acceptance.
