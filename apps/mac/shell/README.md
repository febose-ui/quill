# Quill macOS shell (`apps/mac/shell`)

Tauri menu-bar scaffold for Quill. It is **offline only**: all communication is
local — Tauri IPC between the webview and Rust, and stdin/stdout between Rust
and the Swift accessibility helper. No HTTP, no network crates, no telemetry.

## Layout

- `src-tauri/tauri.conf.json` — the config Tauri actually builds with (the copy
  at the shell root is kept in agreement by `tauri.config.test.ts`). It declares
  the menu-bar (`systemTray`) template icon. The global accelerator
  `Cmd+Shift+.` is registered at runtime in `src/main.rs`; Tauri v1 has no
  `tauri.globalShortcut` config field. The main window is hidden; the app lives
  in the menu bar.
- `bridge/shortcut.ts` — TS bridge. Maps the shortcut event emitted by Rust to
  the `check-selection` action and invokes the Rust command. Ports (`listen`,
  `invoke`) are injected so it is testable without the Tauri runtime.
- `src-tauri/` — Rust shell.
  - `src/commands.rs` — `check_selection` and `replace_selection` commands: spawn
    the local Swift helper (`../../selection/quill-selection`), write one NDJSON
    request to its stdin and parse the single JSON reply line. Replies are a
    typed `Selection`, `{"ok":bool}` or `{"error":"..."}`; errors (e.g. missing
    Accessibility permission) become a clear message in the webview.
  - `src/main.rs` — registers `Cmd+Shift+.`, emits `quill://shortcut` to the
    webview, and hosts the tray menu.
  - `icons/icon.png` — 32×32 menu-bar icon (`iconAsTemplate: true`).

## Flow

1. `Cmd+Shift+.` is pressed.
2. Rust's global-shortcut handler emits `quill://shortcut` with payload
   `Cmd+Shift+.` (local Tauri event).
3. The webview's `createShortcutBridge` receives it, maps it to
   `check-selection`, and calls `invoke('check_selection')`.
4. The Rust command reads the current selection from the Swift helper and
   returns it to the webview. The webview runs the local TypeScript check and
   renders both the results and insights panels; Apply writes fixes back via
   `invoke('replace_selection')`.

## Contracts needed from other tasks

- `mac-selection` must produce a helper binary at `apps/mac/selection/quill-selection`
  speaking newline-delimited JSON (`get_selection` → `{ text, start, end }`).
- The hidden `main` webview is where `mac-ui` mounts; final wiring belongs to
  the `mac-integration` task.

No changes to lead-owned scaffold files are required.
