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

  // Registered before anything is started: LanguageTool is a separate process
  // and would outlive an engine that is stopped, or fails, during startup.
  let shuttingDown = false;
  const shutdown = async (reason: string, code = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[quill-engine] ${reason}, shutting down...`);
    await Promise.allSettled([
      server.close(),
      rules.stop(),
      shutdownSharedAgents(),
    ]);
    stats.close();
    originality.close();
    process.exit(code);
  };

  process.on("SIGTERM", () => void shutdown("Received SIGTERM"));
  process.on("SIGINT", () => void shutdown("Received SIGINT"));

  try {
    console.log("[quill-engine] Starting LanguageTool rules service...");
    await rules.start();
    console.log("[quill-engine] LanguageTool ready.");

    const addr = await server.listen(SERVER_CONFIG.port, SERVER_CONFIG.host);
    console.log(
      `[quill-engine] Listening on http://${addr.host}:${addr.port}`,
    );

    void warmProxyHealth();
  } catch (err) {
    if (shuttingDown) return;
    console.error("[quill-engine] Fatal startup error:", err);
    await shutdown("Startup failed", 1);
  }
}

main().catch((err) => {
  console.error("[quill-engine] Fatal startup error:", err);
  process.exit(1);
});
