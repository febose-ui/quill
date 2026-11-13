// How to start the local Quill engine, shown when the side panel can't reach it.
// Derived from the shared constants (src/shared/engineHelp.ts) so the popup,
// options page and side panel always show the same commands.
import { ENGINE_FIRST_RUN_COMMAND, ENGINE_README, ENGINE_START_COMMAND } from "../shared/engineHelp";

export const ENGINE_HELP = {
  /** Starts an already set-up engine in the foreground. */
  command: ENGINE_START_COMMAND,
  /** First-time setup + start. */
  setupCommand: ENGINE_FIRST_RUN_COMMAND,
  /** Where the full instructions live, relative to the repository root. */
  readme: ENGINE_README,
  /** One-line summary shown under the heading. */
  summary: "Start the Quill engine from the Quill repository, then press Retry.",
} as const;
