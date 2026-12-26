import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

const ENTRY = path.resolve(import.meta.dirname, "../src/index.ts");
let dir: string;
let engine: ChildProcess;
let blocker: net.Server | undefined;

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Starts the engine with a stand-in for Java that writes its pid, then runs `body`. */
async function startEngine(body: string, port: number): Promise<number> {
  const java = path.join(dir, "java");
  const pidFile = path.join(dir, "pid");
  fs.writeFileSync(
    java,
    `#!${process.execPath}\nif (process.argv.includes("-version")) process.exit(0);\n` +
      `require("fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));\n${body}\n`,
    { mode: 0o755 },
  );
  fs.writeFileSync(path.join(dir, "languagetool-server.jar"), "");
  engine = spawn(process.execPath, ["--import", "tsx", ENTRY], {
    cwd: path.resolve(import.meta.dirname, ".."),
    stdio: "ignore",
    env: {
      ...process.env,
      QUILL_JAVA_BIN: java,
      QUILL_LT_DIR: dir,
      QUILL_PORT: String(port),
      QUILL_LT_PORT: String(await freePort()),
      QUILL_DB_PATH: path.join(dir, "stats.db"),
      QUILL_ORIGINALITY_DB_PATH: path.join(dir, "originality.db"),
    },
  });
  const deadline = Date.now() + 10_000;
  while (!fs.existsSync(pidFile) || !fs.readFileSync(pidFile, "utf8")) {
    if (Date.now() > deadline) throw new Error("the stand-in for Java never started");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return Number(fs.readFileSync(pidFile, "utf8"));
}

const exitCode = () => new Promise<number | null>((resolve) => engine.once("exit", resolve));

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "quill-shutdown-"));
});

afterEach(() => {
  engine.kill("SIGKILL");
  blocker?.close();
  blocker = undefined;
  fs.rmSync(dir, { recursive: true, force: true });
});

it("stops LanguageTool when the engine is stopped while still starting", async () => {
  const java = await startEngine("setInterval(() => {}, 1000);", await freePort());
  const exited = exitCode();
  engine.kill("SIGTERM");
  expect(await exited).toBe(0);
  expect(alive(java)).toBe(false);
}, 20_000);

it("stops LanguageTool when the engine cannot open its port", async () => {
  const port = await freePort();
  blocker = net.createServer().listen(port, "127.0.0.1");
  const java = await startEngine(
    `require("http").createServer((req, res) => res.end('{"matches":[]}'))` +
      `.listen(Number(process.argv[process.argv.indexOf("--port") + 1]), "127.0.0.1");`,
    port,
  );
  expect(await exitCode()).toBe(1);
  expect(alive(java)).toBe(false);
}, 20_000);
