// Playwright globalSetup: bundle the editor fixture apps (React, ProseMirror,
// Lexical, Slate, Draft.js) and the in-page adapter bundle before any spec runs.
// Specs that need them also call ensureEditorsBuilt() in beforeAll, so they work
// without this file being wired into playwright.config.ts; this just builds once
// up front instead of inside the first worker.
import { ensureEditorsBuilt } from "../fixtures/build-editors.mjs";

export default async function globalSetup(): Promise<void> {
  await ensureEditorsBuilt({ quiet: false });
}
