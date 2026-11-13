// How to start the local Quill engine, shown when the side panel can't reach it.
// Source: packages/engine/README.md ("Running" section). Keep every user-facing
// command in this one constant so it can be updated in a single place.
export const ENGINE_HELP = {
  /** Starts an already set-up engine in the foreground, from the Quill repository root. */
  command: "pnpm --filter engine start",
  /** First-time setup (LanguageTool download + TypeScript build), run once before `command`. */
  setupCommand: "pnpm --filter engine setup && pnpm --filter engine build",
  /** Where the full instructions live, relative to the repository root. */
  readme: "packages/engine/README.md",
  /** One-line summary shown under the heading. */
  summary: "Start the Quill engine from the Quill repository, then press Retry.",
} as const;
