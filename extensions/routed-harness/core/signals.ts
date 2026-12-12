import type { SessionFeatures } from "./types.ts";

export interface TurnObs {
  toolName?: string;
  isError?: boolean;
  outputText?: string;
  editedPath?: string;
  touchedPaths?: string[];
}

const FAIL_RE = /(\bFAILED\b|\bAssertionError\b|\d+ failed|Traceback \(most recent call last\)|error TS\d+|\bnpm ERR!)/i;
const PASS_RE = /(\d+ passed|\bOK\b\s*$|all tests passed)/i;

export class SignalTracker {
  private window: TurnObs[] = [];
  private editCounts = new Map<string, number>();
  private cleanRun = 0;
  private noProgress = 0;
  private lastTestFailing = false;
  turnIndex = 0;
  prefixTokens = 0;
  sensitiveWords: string[];
  // sensitive: plain words from the policy file's sensitivePaths, matched as case-insensitive substrings of a path
  constructor(sensitive: string[] = ["auth", "payment", "migration", ".env", "secret", "Dockerfile", ".github/"], private windowSize = 8) {
    this.sensitiveWords = sensitive.map((s) => s.toLowerCase());
  }

  isSensitive(path: string): boolean {
    const p = path.toLowerCase();
    return this.sensitiveWords.some((w) => p.includes(w));
  }

  observe(o: TurnObs) {
    this.window.push(o);
    if (this.window.length > this.windowSize) {
      const old = this.window.shift()!;
      if (old.editedPath) this.editCounts.set(old.editedPath, Math.max(0, (this.editCounts.get(old.editedPath) ?? 1) - 1));
    }
    if (o.editedPath) this.editCounts.set(o.editedPath, (this.editCounts.get(o.editedPath) ?? 0) + 1);
    const text = o.outputText ?? "";
    const failed = !!o.isError || FAIL_RE.test(text);
    if (o.toolName === "bash" || /test|pytest|jest|vitest/i.test(text)) {
      if (FAIL_RE.test(text)) this.lastTestFailing = true;
      else if (PASS_RE.test(text)) this.lastTestFailing = false;
    }
    if (failed) { this.cleanRun = 0; this.noProgress++; }
    else { this.cleanRun++; if (o.editedPath || PASS_RE.test(text)) this.noProgress = 0; else this.noProgress++; }
  }

  features(): SessionFeatures {
    const failed = this.window.filter((w) => w.isError || FAIL_RE.test(w.outputText ?? "")).length;
    const touched = this.window.flatMap((w) => [w.editedPath, ...(w.touchedPaths ?? [])]).filter(Boolean) as string[];
    return {
      turnIndex: this.turnIndex,
      prefixTokens: this.prefixTokens,
      failedCommandsRecent: failed,
      failingTests: this.lastTestFailing,
      sameRegionEdits: Math.max(0, ...this.editCounts.values(), 0),
      turnsWithoutProgress: this.noProgress,
      cleanTurnsInARow: this.cleanRun,
      touchedSensitivePath: touched.some((p) => this.isSensitive(p)),
    };
  }
}
