import type { Server } from "node:http";
export type MockEngineState = {
  checkDelayMs: number;
  streamDelayMs: number;
  ai: boolean;
  failNext: { path: string; status?: number; error?: string } | null;
  requests: { method: string; path: string; body: any; at: number }[];
  stats: { events: { type: string; category?: string; at: number }[]; words: number };
};
export function createMockEngine(opts?: Partial<Pick<MockEngineState, "checkDelayMs" | "streamDelayMs" | "ai">>): {
  server: Server;
  state: MockEngineState;
  listen(port?: number, host?: string): Promise<number>;
  close(): Promise<void>;
};
