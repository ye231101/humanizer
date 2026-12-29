# Humanizer

A small cross-platform desktop app that rewrites AI-sounding text.

Built with **Tauri 2**: a Rust core plus the operating system's own web view, so there is no bundled browser. Each platform gets **one portable file, with no installer**.

## Download and run

| Platform | File | How to run |
| --- | --- | --- |
| Windows 10/11 (x64) | `Humanizer_windows_v1.0.0.exe` (~6 MB) | Double-click it. It uses the Edge WebView2 runtime that ships with Windows 10/11. |
| macOS 10.15+ (Apple silicon and Intel) | `Humanizer_macos_v1.0.0.zip` | Unzip and open `Humanizer.app`. The app is signed ad hoc but not notarized, so macOS blocks the first launch. Right-click it and choose **Open**. On macOS 15+, go to **System Settings → Privacy & Security → Open Anyway**, or run `xattr -cr Humanizer.app`. |

The files are produced by [`.github/workflows/build.yml`](.github/workflows/build.yml). Every push to `main` builds both platforms and uploads the files as workflow artifacts. Pushing a tag such as `v1.0.0` also attaches them to a GitHub release. The version in the file names comes from `src-tauri/tauri.conf.json`.

## Features

- **Humanize** the whole text in one request, so the service sees the full context. Code blocks, inline code, and patterns the site's firewall rejects (`${{ }}`, `%{ %}`, `<TAGS>`, Bison directives) are replaced with placeholders before sending and restored unchanged afterwards. These are the same rules as in `humanize.py`.
- **Rewrite options** in a bar above the editors. The app remembers your choices, and each history entry records the options it used.
  - Rewrite level: Quality, Balanced or Max (default: Max)
  - Writing level: Default, Easy to read, Fairly easy, Fairly difficult or Very difficult (default: Default)
  - Tone: Standard, Academic, Simple, Flowing, Informal, Formal, Expand or Shorten (default: Standard)
- **See what changed:** words the rewrite changed are highlighted in green in the result. Turn **Changes** off to edit the result as plain text.
- **Reliable requests:** busy or unavailable responses are retried up to three times. Long requests can be cancelled, and errors are shown in plain language.
- **History:** every result is saved on this device. You can search it, star entries, delete them (with undo), clear everything (optionally keeping starred entries), and export it to Markdown or JSON. A size limit removes the oldest unstarred entries first.
- **Settings window:**
  - theme (System / Light / Dark)
  - accent color (presets or any custom color)
  - font size (12–24 px)
  - history options

  Changes apply live in every window.
- **Tray icon:** closing the main window keeps the app running in the system tray (the menu bar on macOS). Click the icon to open the app again, or right-click it for **Open** and **Exit**.
- **Text files:** open or drag in a text file, paste, copy, save the result, or use **Use as input** to run a second pass.
- **Keyboard shortcuts:**

  | Shortcut | Action |
  | --- | --- |
  | Ctrl/⌘ + Enter | Humanize |
  | Ctrl/⌘ + B | Show or hide history |
  | Ctrl/⌘ + , | Settings |
  | Ctrl/⌘ + O | Open a file |
  | Ctrl/⌘ + S | Save the result |
  | Ctrl/⌘ + F | Search history |
  | Esc | Cancel a running request |

## Where data is stored

`settings.json` and `history.json` live in the app's data folder:

- Windows: `%APPDATA%\com.humanizer.desktop`
- macOS: `~/Library/Application Support/com.humanizer.desktop`

## Building from source

Requirements:

- Rust (stable) and Node.js 18+
- The C++ toolchain for your platform:
  - Windows: Visual Studio Build Tools with the C++ workload (MSVC and the Windows SDK)
  - macOS: Xcode Command Line Tools

```sh
npm ci                     # installs the Tauri CLI (the frontend needs no build step)
npm run dev                # run the app in development mode

.\build.cmd                # Windows: build the current version into dist\

# The same release builds by hand (one portable file each)
npx tauri build --no-bundle                                    # Windows → src-tauri/target/release/humanizer.exe
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npx tauri build --target universal-apple-darwin --bundles app   # macOS  → .../bundle/macos/Humanizer.app
```

Tests: `cargo test --manifest-path src-tauri/Cargo.toml`. Add `-- --ignored live_service` to also call the real service.
