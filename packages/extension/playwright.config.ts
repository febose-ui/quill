import { defineConfig } from "@playwright/test";

const real = process.env.QUILL_ENGINE === "real";

export default defineConfig({
  testDir: "test/e2e",
  testMatch: /.*\.spec\.ts/,
  // Bundle the editor fixture apps (React/ProseMirror/Lexical/Slate/Draft) once up front.
  globalSetup: "./test/e2e/global-setup.ts",
  // Each test launches its own Chromium with the unpacked extension.
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: 0,
  timeout: real ? 90_000 : 30_000,
  expect: { timeout: real ? 20_000 : 5_000 },
  reporter: [["list"]],
  use: { trace: "retain-on-failure" },
});
