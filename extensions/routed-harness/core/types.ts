// Shared types. Pure data, no Pi imports, so everything under core/ and engines/ is unit-testable.
export type Effort = "low" | "medium" | "high";
export type Tier = 1 | 2 | 3; // 1 = cheapest, 3 = strongest

export interface ModelPrice {
  id: string;                 // "provider/model-id", as Pi names it
  provider: string;
  tier: Tier;
  inputPerMTok: number;       // USD per million uncached input tokens
  outputPerMTok: number;
  cacheWritePerMTok: number;  // premium price for writing a new cache entry
  cacheReadPerMTok: number;
  cacheTtlSec: number;        // provider cache lifetime
  priceSource: string;        // where the numbers came from and when
  verified: boolean;          // false = placeholder the author must fill in
}

export interface SessionFeatures {
  turnIndex: number;
  prefixTokens: number;
  failedCommandsRecent: number;   // failed bash/tool results in the last window
  failingTests: boolean;
  sameRegionEdits: number;        // max edits to one file in the last window
  turnsWithoutProgress: number;
  cleanTurnsInARow: number;
  touchedSensitivePath: boolean;
}

export interface Advice {         // an engine's answer is advice only
  engine: string;
  tier: Tier;
  effort: Effort;
  confidence: number;             // 0..1
  inputs: Record<string, unknown>;
  reasons: string[];
}

export interface Engine {
  name: string;
  advise(f: SessionFeatures, current: { tier: Tier; effort: Effort }): Advice;
}

export interface Usage {          // what the provider actually reported
  inputUncached: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  costReported?: number;
}

export interface Estimate {
  prefixTokens: number;
  cacheWarm: boolean;
  warmTokensIfStay: number;
  warmTokensIfSwitch: number;
  stayCallUsd: number;
  switchCallUsd: number;
  stayHorizonUsd: number;
  switchHorizonUsd: number;
  horizonCalls: number;
}

export interface Decision {
  model: string;
  effort: Effort;
  tier: Tier;
  rule: string;                   // the policy rule that fired
  floorApplied: boolean;
  switched: boolean;
  reason: string;
}
