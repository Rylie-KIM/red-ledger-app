// Exam server configuration. Seeds and exam ranges are server-only (README section 11).

import { randomBytes } from "node:crypto";
import type { ParamRanges } from "@redmule/shared";

/**
 * DEV DEFAULT ONLY. In production the hidden exam ranges come from REDMULE_EXAM_RANGES_JSON on the
 * server, so nobody reading this repository can see them. They must sit outside the training ranges.
 */
const DEV_EXAM_RANGES: ParamRanges = {
  mulesPerFanOut: [50, 5000],
  mulesSkew: "extremes",
  hopDelayS: [1, 6 * 3600],
  cashoutDelayS: [0.2, 600],
  modifierProbability: { slow_drip: 0.3, camouflage: 0.4, verified_source: 0.3 },
  allowModifierCombos: true,
  windowS: 8 * 3600,
};

export type ExamServerConfig = {
  apiKeys: Set<string>;
  secretSeedKey: string;
  examRanges: ParamRanges;
  attemptsPerHour: number;
  nChunks: number;
  timeLimitS: number;
  /** Scenarios per exam and wallet-count scale (keep the dev box fast; raise for the real demo). */
  examScenarios: number;
  examHonestRatio: number;
  examScale: number;
  n8nWebhookUrl?: string;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ExamServerConfig {
  const keys = (env.REDMULE_API_KEYS || env.REDMULE_API_KEY || "dev-key-change-me")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
  let secret = env.REDMULE_SECRET_SEED_KEY;
  if (!secret) {
    secret = randomBytes(32).toString("hex");
    console.warn("[exam-server] REDMULE_SECRET_SEED_KEY not set: using a random per-process secret (dev only).");
  }
  return {
    apiKeys: new Set(keys),
    secretSeedKey: secret,
    examRanges: env.REDMULE_EXAM_RANGES_JSON ? (JSON.parse(env.REDMULE_EXAM_RANGES_JSON) as ParamRanges) : DEV_EXAM_RANGES,
    attemptsPerHour: Number(env.REDMULE_EXAM_ATTEMPTS_PER_HOUR ?? 3),
    nChunks: Number(env.REDMULE_EXAM_CHUNKS ?? 20),
    timeLimitS: Number(env.REDMULE_EXAM_TIME_LIMIT_S ?? 600),
    examScenarios: Number(env.REDMULE_EXAM_SCENARIOS ?? 120),
    examHonestRatio: Number(env.REDMULE_EXAM_HONEST_RATIO ?? 0.55),
    examScale: Number(env.REDMULE_EXAM_SCALE ?? 0.2),
    n8nWebhookUrl: env.N8N_WEBHOOK_URL || undefined,
  };
}
