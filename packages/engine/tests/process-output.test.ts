import { spawn } from "node:child_process";
import { once } from "node:events";
import { expect, it } from "vitest";
import { drainChildStdout } from "../src/utils/process-output.js";

it("lets a verbose child finish after writing far more than pipe buffering", async () => {
  const child = spawn(
    process.execPath,
    [
      "-e",
      "process.stdout.write('x'.repeat(8*1024*1024), () => process.exit(0))",
    ],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
  try {
    drainChildStdout(child);
    const [code, signal] = await once(child, "exit");
    expect(signal).toBeNull();
    expect(code).toBe(0);
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null) child.kill("SIGKILL");
  }
}, 10000);
