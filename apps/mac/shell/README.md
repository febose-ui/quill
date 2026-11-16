# Quill macOS shell (`apps/mac/shell`)

Tauri menu-bar scaffold for Quill. It is **offline only**: all communication is
local — Tauri IPC between the webview and Rust, and stdin/stdout between Rust
and the Swift accessibility helper. No HTTP, no network crates, no telemetry.

## Layout

- `tauri.conf.json` — declares the menu-bar (`systemTray`) template icon and the
  global accelerator `Cmd+Shift+.` (`tauri.globalShortcut`). The main window is
  hidden; the app lives in the menu bar.
- `bridge/shortcut.ts` — TS bridge. Maps the shortcut event emitted by Rust to
  the `check-selection` action and invokes the Rust command. Ports (`listen`,
  `invoke`) are injected so it is testable without the Tauri runtime.
- `src-tauri/` — Rust shell.
  - `src/commands.rs` — `check_selection` command: spawns the local Swift helper
    (`../../selection/quill-selection`), writes `{"cmd":"get_selection"}` to its
    stdin and parses the single JSON line on stdout into `{ text, start, end }`.
  - `src/main.rs` — registers `Cmd+Shift+.`, emits `quill://shortcut` to the
    webview, and hosts the tray menu.
  - `icons/icon.png` — 32×32 menu-bar icon (`iconAsTemplate: true`).

## Flow

1. `Cmd+Shift+.` is pressed.
2. Rust's global-shortcut handler emits `quill://shortcut` with payload
   `Cmd+Shift+.` (local Tauri event).
3. `createShortcutBridge` receives it, maps it to `check-selection`, and calls
   `invoke('check_selection')`.
4. The Rust command reads the current selection from the Swift helper and
   returns it to the webview (consumed by the `mac-ui` results panel).

## Contracts needed from other tasks

- `mac-selection` must produce a helper binary at `apps/mac/selection/quill-selection`
  speaking newline-delimited JSON (`get_selection` → `{ text, start, end }`).
- The hidden `main` webview is where `mac-ui` mounts; final wiring belongs to
  the `mac-integration` task.

No changes to lead-owned scaffold files are required.
