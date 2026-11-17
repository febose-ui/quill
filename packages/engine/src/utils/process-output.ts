import type { ChildProcess } from "node:child_process";

/** LT stdout is diagnostic noise, not a protocol. Never let its pipe fill. */
export function drainChildStdout(child: ChildProcess): void {
  child.stdout?.resume();
}
