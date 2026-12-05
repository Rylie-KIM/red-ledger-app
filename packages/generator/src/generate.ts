// Scenario generator entry point: seed + config → labelled dataset of fraud and honest traffic.

import { readFileSync } from "node:fs";
import {
  CORE_FRAUD_PATTERNS,
  MODIFIERS,
  REDMULE_VERSION,
  isFraudPattern,
  type AnyPatternKey,
  type Dataset,
  type GenerateConfig,
  type KycStatus,
  type ModifierKey,
  type ParamRanges,
  type PatternKey,
  type SchemaMapping,
} from "@redmule/shared";
import { executeDataset } from "./execute";
import { writeDataset, type WrittenDataset } from "./export/writer";
import { computeWalletFeatures } from "./features";
import { HONEST_WEIGHTS, PATTERN_BUILDERS } from "./patterns";
import { DIFFICULTY_RANGES } from "./ranges";
import { Rng } from "./rng";
import { ScenarioBuilder, World } from "./world";

export const GENERATOR_VERSION = REDMULE_VERSION;

export type GenerateOptions = {
  /** Exam server passes its hidden ranges here. Defaults to the difficulty ranges. */
  ranges?: ParamRanges;
  /** Resolved weights for config.focusFromExam (see @redmule/scoring computeFocusWeights). */
  focusWeights?: Partial<Record<PatternKey, number>>;
  /** Size multiplier for wallet counts (tests and quick runs). Default 1. */
  scale?: number;
  purpose?: "training" | "practice" | "exam";
  /** Fixed start time; default is randomised from the seed. */
  t0?: number;
};

const DEFAULT_KYC = { verified: 0.4, basic: 0.3, none: 0.3 };

export function generateDataset(config: GenerateConfig, opts: GenerateOptions = {}): Dataset {
  const randomise = config.randomise ?? true;
  const rng = new Rng(config.seed);
  const ranges = opts.ranges ?? DIFFICULTY_RANGES[config.difficulty];
  const t0 = opts.t0 ?? 1_767_225_600 + (randomise ? rng.int(0, 30 * 86_400) : 0);
  const world = new World({ rng: rng.fork("world"), t0, kycShare: config.kycShare ?? DEFAULT_KYC, randomise, scale: opts.scale ?? 1 });

  if (config.focusFromExam && !opts.focusWeights) {
    throw new Error(`focusFromExam="${config.focusFromExam}" must be resolved to weights first (scoring.computeFocusWeights).`);
  }
  const fraudWeights: Partial<Record<PatternKey, number>> =
    opts.focusWeights ?? config.patterns ?? Object.fromEntries(CORE_FRAUD_PATTERNS.map((p) => [p, 1]));

  const nFraud = Math.round(config.nScenarios * (1 - config.honestRatio));
  const nHonest = config.nScenarios - nFraud;
  const plan: AnyPatternKey[] = [
    ...allocate(fraudWeights as Record<string, number>, nFraud),
    ...allocate(HONEST_WEIGHTS, nHonest),
  ] as AnyPatternKey[];
  const order = rng.fork("order").shuffle(plan);
  const idRng = rng.fork("ids");

  for (const pattern of order) {
    const scenarioId = `scenario_${Math.floor(idRng.next() * 2 ** 32).toString(16).padStart(8, "0")}`;
    const start = t0 + rng.float(0, ranges.windowS);
    const modifiers = isFraudPattern(pattern) ? sampleModifiers(rng, ranges) : [];
    const builder = new ScenarioBuilder(world, scenarioId, pattern, modifiers, ranges, start);
    PATTERN_BUILDERS[pattern](builder);
    builder.finish();
  }

  world.transactions.sort((a, b) => a.timestamp - b.timestamp || a.slot - b.slot);
  const kyc = new Map<string, KycStatus>([...world.wallets.values()].map((m) => [m.wallet, m.kyc]));
  const services = new Map(world.services.map((s) => [s.wallet, s.cashout_type]));
  const walletFeatures = computeWalletFeatures(world.transactions, { kyc, services, privateMode: config.privateMode });
  const transactions = config.privateMode ? world.transactions.map((t) => ({ ...t, amount: null })) : world.transactions;

  return {
    manifest: {
      generator_version: GENERATOR_VERSION,
      seed: config.seed,
      purpose: opts.purpose ?? "training",
      config: { ...config, outDir: undefined, focusWeights: opts.focusWeights } as Record<string, unknown>,
      executed: false,
      private_mode: config.privateMode,
      mints: world.mints,
      created_at: new Date().toISOString(),
      services: world.services,
      counts: { transactions: transactions.length, wallets: walletFeatures.length, scenarios: world.scenarios.length },
      formats: ["csv", "json"],
    },
    transactions,
    walletFeatures,
    labels: world.labels(),
    scenarios: world.scenarios,
  };
}

export type GenerateSummary = {
  out_dir: string;
  files: Record<string, string>;
  scenarios_by_pattern: Record<string, number>;
  transactions: number;
  wallets: number;
  fraud_wallets: number;
  executed: boolean;
  execution_note: string;
  private_mode: boolean;
};

/** Generate, (optionally) execute on a local runtime, and write to config.outDir. */
export async function generateToDisk(config: GenerateConfig, opts: GenerateOptions = {}): Promise<GenerateSummary> {
  const dataset = generateDataset(config, opts);
  const exec = await executeDataset(dataset, config.execute);
  dataset.manifest.executed = exec.executed;
  dataset.manifest.execution_note = exec.note;
  const schema = config.schemaPath ? (JSON.parse(readFileSync(config.schemaPath, "utf8")) as SchemaMapping) : undefined;
  const written: WrittenDataset = writeDataset(config.outDir, dataset, { includeLabels: opts.purpose !== "exam", schema });
  return summarise(dataset, written, exec);
}

export function summarise(dataset: Dataset, written: WrittenDataset, exec: { executed: boolean; note: string }): GenerateSummary {
  const byPattern: Record<string, number> = {};
  for (const s of dataset.scenarios) byPattern[s.pattern] = (byPattern[s.pattern] ?? 0) + 1;
  return {
    out_dir: written.dir,
    files: written.files,
    scenarios_by_pattern: byPattern,
    transactions: dataset.transactions.length,
    wallets: dataset.walletFeatures.length,
    fraud_wallets: dataset.labels.filter((l) => l.is_fraud === 1).length,
    executed: exec.executed,
    execution_note: exec.note,
    private_mode: dataset.manifest.private_mode,
  };
}

/** Largest-remainder allocation so every weighted pattern gets its fair share (and ≥1 when possible). */
export function allocate(weights: Record<string, number>, n: number): string[] {
  const entries = Object.entries(weights).filter(([, w]) => w > 0);
  if (n <= 0 || entries.length === 0) return [];
  const total = entries.reduce((a, [, w]) => a + w, 0);
  const raw = entries.map(([k, w]) => ({ k, exact: (w / total) * n }));
  const counts = raw.map((r) => ({ k: r.k, c: Math.floor(r.exact), rem: r.exact - Math.floor(r.exact) }));
  let left = n - counts.reduce((a, c) => a + c.c, 0);
  for (const c of [...counts].sort((a, b) => b.rem - a.rem)) {
    if (left <= 0) break;
    c.c++;
    left--;
  }
  if (n >= counts.length) {
    for (const c of counts) {
      if (c.c === 0) {
        const donor = counts.reduce((a, b) => (b.c > a.c ? b : a));
        donor.c--;
        c.c++;
      }
    }
  }
  return counts.flatMap((c) => Array(c.c).fill(c.k));
}

function sampleModifiers(rng: Rng, ranges: ParamRanges): ModifierKey[] {
  const picked = MODIFIERS.filter((m) => rng.chance(ranges.modifierProbability[m]));
  if (!ranges.allowModifierCombos && picked.length > 1) return [rng.pick(picked)];
  return picked;
}
