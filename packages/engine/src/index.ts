import { SERVER_CONFIG } from "./config.js";
import { warmProxyHealth } from "./ai/warmup.js";
import { OriginalityStore } from "./originality/index.js";
import { RulesChecker } from "./rules/languagetool.js";
import { QuillEngineServer, shutdownSharedAgents } from "./server.js";
import { StatsStore } from "./stats/db.js";

async function main() {
  const rules = new RulesChecker();
  const stats = new StatsStore();
  const originality = new OriginalityStore({
    dbPath: SERVER_CONFIG.originalityDbPath,
  });
  const server = new QuillEngineServer({ rules, stats, originality });

  console.log("[quill-engine] Starting LanguageTool rules service...");
  await rules.start();
  console.log("[quill-engine] LanguageTool ready.");

  const addr = await server.listen(SERVER_CONFIG.port, SERVER_CONFIG.host);
  console.log(
    `[quill-engine] Listening on http://${addr.host}:${addr.port}`,
  );

  void warmProxyHealth();

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[quill-engine] Received ${signal}, shutting down...`);
    await Promise.allSettled([
      server.close(),
      rules.stop(),
      shutdownSharedAgents(),
    ]);
    stats.close();
    originality.close();
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  console.error("[quill-engine] Fatal startup error:", err);
  process.exit(1);
});
