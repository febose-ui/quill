# Installing the engine-backed Quill extension in Brave (or Chrome)

This is the `packages/extension` lane. It talks to the local Quill engine at
`http://127.0.0.1:8730`. For the offline-only lane in `apps/extension`, see
`../INSTALL.md`.

## 1. Start the engine

From the documented clone location:

```bash
cd ~/quill
pnpm install
pnpm --filter engine run setup   # first time only; downloads LanguageTool
pnpm --filter engine build
pnpm --filter engine start   # foreground
```

On macOS, `pnpm --filter engine install-launchd` can instead start it
automatically at login. The engine's own instructions are in
`packages/engine/README.md`.

Click the Quill icon after loading the extension: the popup shows **Engine
running** (with AI / Rules status) or **Quill engine isn't running**, with the
command to start it and a Retry button.

## 2. Build the extension

```bash
cd ~/quill/packages/extension
npm ci             # first time, or after lockfile changes
npm run build      # writes packages/extension/dist
```

## 3. Load it

1. Open `brave://extensions` (in Chrome: `chrome://extensions`).
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose `~/quill/packages/extension/dist`.
4. Click the puzzle-piece icon in the toolbar and pin **Quill** so its green
   quill icon is always visible.

After a rebuild, press the circular **reload** arrow on Quill's card in
`brave://extensions`, then reload the tabs you were writing in.

## 4. Use it

- Type in any text box (Gmail, Notion, X, Slack, ChatGPT, LinkedIn, Reddit,
  Discord…). Mistakes get coloured underlines: red = correctness, blue =
  clarity, green = engagement, purple = delivery. Hover or click one for the
  card (Accept / Dismiss / Add to dictionary / Learn more).
- The round badge in the corner of the box shows the issue count. Click it, or
  press **Alt+Shift+Q**, to open the sidebar with every suggestion, score,
  tone, goals, Fix all, and weekly stats.
- Select text → click the sparkle button (or **Alt+Shift+R**) → **Rewrite with
  AI**. In an empty reply box, the **Draft a reply / Write with AI** pill
  writes one for you. AI features require the configured model proxy.
- Google Docs works through the sidebar (no underlines on its canvas). See
  `GOOGLE_DOCS.md`.
- Popup (**Alt+Shift+P**): turn Quill on/off for the current site, pick quick
  goals, check the engine.
- Settings (popup → Settings, or right-click the icon → Options): personal
  dictionary, per-site list, language, default AI quality, theme (system /
  light / dark), badge and rewrite button.

## Brave specifics

- **Keyboard shortcuts:** change them at `brave://extensions/shortcuts`. If
  Alt+Shift+Q clashes with another extension, Brave shows it there.
- **Brave Shields** don't affect Quill. It only connects to `127.0.0.1` /
  `localhost`, and its in-page UI lives in its own shadow root.
- **Private windows:** extensions are off there by default. To use Quill
  there, enable "Allow in Private" on Quill's card in `brave://extensions`.
- The side panel opens on the right. Brave's own sidebar (left) is separate.
