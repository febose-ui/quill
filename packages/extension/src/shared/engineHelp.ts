// How to start the local Quill engine. Shown by the popup and the options page
// when the engine can't be reached. Source: packages/engine/README.md (the engine
// lives in the Quill monorepo; its package name is "engine").

/** Folder the commands are run from (the Quill repository root). */
export const ENGINE_REPO_DIR = "/Users/ops/quill";

/** Where the full instructions live, relative to the repository root. */
export const ENGINE_README = "packages/engine/README.md";

/** Command that starts an already set-up engine in the foreground. */
export const ENGINE_START_COMMAND = `cd ${ENGINE_REPO_DIR} && pnpm --filter engine start`;

/** First-time setup + start (install deps, fetch LanguageTool, compile, start). */
export const ENGINE_FIRST_RUN_COMMAND =
  `cd ${ENGINE_REPO_DIR} && pnpm install && pnpm --filter engine setup && pnpm --filter engine build && pnpm --filter engine start`;

/** Installs a login item so the engine is always running. */
export const ENGINE_AUTOSTART_COMMAND = `cd ${ENGINE_REPO_DIR} && pnpm --filter engine install-launchd`;

export type EngineHelpStep = { text: string; command?: string };

/** Step-by-step instructions, in order. */
export const ENGINE_START_STEPS: readonly EngineHelpStep[] = [
  { text: "Open Terminal." },
  { text: "Start the engine (keep the window open):", command: ENGINE_START_COMMAND },
  { text: "First time on this Mac? Set it up and start it in one go:", command: ENGINE_FIRST_RUN_COMMAND },
  { text: "Optional: start it automatically every time you log in:", command: ENGINE_AUTOSTART_COMMAND },
];

export const ENGINE_HELP_FOOTNOTE = `Needs Node.js 22+, pnpm and Java 17+. Full instructions: ${ENGINE_README}.`;
