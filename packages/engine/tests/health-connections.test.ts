import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it } from "vitest";
import { checkProxyHealth, closeProxyAgent } from "../src/ai/client.js";
import { MODELS_CONFIG } from "../src/config.js";
import { RulesChecker } from "../src/rules/languagetool.js";
let server: http.Server;
let checker: RulesChecker;
const originalUrl = MODELS_CONFIG.proxyBaseUrl;
const originalKey = process.env.QUILL_PROXY_API_KEY;
beforeAll(async () => {
  // Larger than stream/socket buffering: abandoning these bodies exhausts
  // the 16-connection pool, even though every endpoint returns HTTP 200.
  const payload = JSON.stringify({ data: "x".repeat(1024 * 1024) });
  server = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(payload);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  (MODELS_CONFIG as { proxyBaseUrl: string }).proxyBaseUrl =
    `http://127.0.0.1:${port}/v1`;
  process.env.QUILL_PROXY_API_KEY = "fake-health-test-key";
  checker = new RulesChecker({ ltHost: "127.0.0.1", ltPort: port });
});
afterAll(async () => {
  (MODELS_CONFIG as { proxyBaseUrl: string }).proxyBaseUrl = originalUrl;
  if (originalKey === undefined) delete process.env.QUILL_PROXY_API_KEY;
  else process.env.QUILL_PROXY_API_KEY = originalKey;
  server.closeAllConnections();
  await Promise.all([checker.stop(), closeProxyAgent()]);
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
it("keeps proxy health reusable beyond the connection-pool limit", async () => {
  for (let i = 0; i < 24; i++) expect(await checkProxyHealth(1000)).toBe(true);
});
it("keeps LT health reusable beyond the connection-pool limit", async () => {
  for (let i = 0; i < 24; i++) expect(await checker.isHealthy()).toBe(true);
}, 15000);
