import { appendFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { dirname } from "node:path";

export interface TraceRecord {
  ts: string; kind: "loaded" | "start" | "decision" | "call" | "compaction" | "subtask" | "switch_off" | "switch_on" | "receipt" | "note";
  sessionId: string; turn: number; [k: string]: unknown;
}

export class Trace {
  constructor(public path: string) { mkdirSync(dirname(path), { recursive: true }); }
  write(r: TraceRecord) { appendFileSync(this.path, JSON.stringify(r) + "\n"); }
  static read(path: string): TraceRecord[] {
    if (!existsSync(path)) return [];
    return readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  }
}
