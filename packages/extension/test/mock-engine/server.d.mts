import type { Server } from "node:http";
export type MockEngineState = {
  checkDelayMs: number;
  streamDelayMs: number;
  ai: boolean;
  failNext: { path: string; status?: number; error?: string } | null;
  requests: { method: string; path: string; body: any; at: number }[];
  stats: { events: { type: string; category?: string; at: number }[]; words: number };
  originality: { docs: { id: number; title: string; words: number; at: number; shingles: Set<string> }[]; nextId: number };
};
export function createMockEngine(opts?: Partial<Pick<MockEngineState, "checkDelayMs" | "streamDelayMs" | "ai">>): {
  server: Server;
  state: MockEngineState;
  listen(port?: number, host?: string): Promise<number>;
  close(): Promise<void>;
};
export function mockAiWriting(text: string): {
  label: "low" | "medium" | "high";
  likelihood: number;
  evidence: { id: string; label: string; detail: string; weight: number }[];
  summary: string;
  disclaimer: string;
  sentences?: { start: number; end: number; text: string; score: number; note: string }[];
  confidence?: "low" | "medium" | "high";
};
