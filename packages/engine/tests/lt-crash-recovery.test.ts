import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, it, vi } from "vitest";
import { RulesChecker } from "../src/rules/languagetool.js";

const CONCURRENT = 8;
let server: http.Server;
let checker: RulesChecker;

afterEach(async () => {
  vi.unstubAllEnvs();
  await checker.stop();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

it("recovers when LanguageTool dies while every slot is busy", async () => {
  const waiting: http.IncomingMessage[] = [];
  let crashedAt: number | undefined;
  server = http.createServer((req, res) => {
    if (crashedAt !== undefined) {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ matches: [] }));
      return;
    }
    waiting.push(req);
    if (waiting.length === CONCURRENT) {
      crashedAt = Date.now();
      for (const request of waiting) request.socket.destroy();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  vi.stubEnv("QUILL_LT_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  checker = new RulesChecker();
  // Down for a moment after the crash, so that each check asks for a restart.
  vi.spyOn(checker, "isHealthy").mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
    return crashedAt === undefined || Date.now() > crashedAt + 80;
  });

  const checks = Array.from({ length: CONCURRENT }, (_, i) =>
    checker.check({ text: `The report number ${i} was finished on time.`, language: "en-GB" }),
  );
  await expect(Promise.all(checks)).resolves.toHaveLength(CONCURRENT);
}, 5_000);
