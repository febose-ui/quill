# Installing Quill in Brave (or Chrome)

## 1. Build it (only if `packages/extension/dist` is missing or out of date)

```bash
cd /Users/ops/quill/packages/extension
npm install        # first time only
npm run build      # writes packages/extension/dist
```

## 2. Load it

1. Open `brave://extensions` (in Chrome: `chrome://extensions`).
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the folder
   **`/Users/ops/quill/packages/extension/dist`**.
4. Click the puzzle-piece icon in the toolbar and pin **Quill** so its green quill icon is always visible.

After a rebuild, press the circular **reload** arrow on Quill's card in `brave://extensions`, then reload the tabs
you were writing in.

## 3. Make sure the engine is running

Quill talks only to the local Quill engine at `http://127.0.0.1:8730`. Click the Quill icon: the popup shows
**Engine running** (with AI / Rules status) or **Quill engine isn't running**, with the command to start it and a
Retry button. The engine's own instructions are in
`packages/engine/README.md`. In short:

```bash
cd /Users/ops/quill
pnpm --filter engine start              # foreground
pnpm --filter engine install-launchd    # or: start automatically at login
```

## 4. Use it

- Type in any text box (Gmail, Notion, X, Slack, ChatGPT, LinkedIn, Reddit, Discord…). Mistakes get coloured
  underlines: red = correctness, blue = clarity, green = engagement, purple = delivery. Hover or click one for the
  card (Accept / Dismiss / Add to dictionary / Learn more).
- The round badge in the corner of the box shows the issue count. Click it, or press **Alt+Shift+Q**, to open the
  sidebar with every suggestion, score, tone, goals, Fix all, and weekly stats.
- Select text → click the sparkle button (or **Alt+Shift+R**) → **Rewrite with AI**. In an empty reply box, the
  **Draft a reply / Write with AI** pill writes one for you.
- Google Docs works through the sidebar (no underlines on its canvas). See `GOOGLE_DOCS.md`.
- Popup (**Alt+Shift+P**): turn Quill on/off for the current site, pick quick goals, check the engine.
- Settings (popup → Settings, or right-click the icon → Options): personal dictionary, per-site list, language,
  default AI quality, theme (system / light / dark), badge and rewrite button.

## Brave specifics

- **Keyboard shortcuts:** change them at `brave://extensions/shortcuts`. If Alt+Shift+Q clashes with another
  extension, Brave shows it there.
- **Brave Shields** don't affect Quill. It only connects to `127.0.0.1` / `localhost`, and its in-page UI lives in its
  own shadow root.
- **Private windows:** extensions are off there by default. To use Quill there, enable "Allow in Private" on Quill's
  card in `brave://extensions`.
- The side panel opens on the right. Brave's own sidebar (left) is separate.
