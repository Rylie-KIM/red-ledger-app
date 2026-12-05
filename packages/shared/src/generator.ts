// Generator config (README section 8.9).

import type { PatternKey } from "./patterns";

export type ExecuteMode = "litesvm" | "validator" | "none";

export type GenerateConfig = {
  seed: number;
  nScenarios: number;
  /** Share of scenarios that are honest */
  honestRatio: number;
  /** Weights; default = all core patterns equally */
  patterns?: Partial<Record<PatternKey, number>>;
  /** exam_id: weights come from that exam's coverage map (resolved by the caller, see scoring/computeFocusWeights) */
  focusFromExam?: string;
  difficulty: 1 | 2 | 3;
  privateMode: boolean;
  kycShare?: { verified: number; basic: number; none: number };
  execute: ExecuteMode;
  outDir: string;
  /** redmule.schema.json → export in company format */
  schemaPath?: string;
  /**
   * false = deliberately unrandomised data with simulator quirks (for the overfit demo:
   * "XGBoost trained on unrandomised data"). Default true.
   */
  randomise?: boolean;
};

/**
 * Parameter ranges. Training difficulty ranges live in the generator.
 * Exam ranges live ONLY on the exam server (README section 11).
 */
export type ParamRanges = {
  mulesPerFanOut: [number, number];
  /** "extremes" skews draws towards both ends of the range (exam) */
  mulesSkew: "uniform" | "extremes";
  hopDelayS: [number, number];
  cashoutDelayS: [number, number];
  /** Probability of each modifier being applied to a fraud scenario */
  modifierProbability: { slow_drip: number; camouflage: number; verified_source: number };
  /** Allow combinations of several modifiers on one scenario */
  allowModifierCombos: boolean;
  /** Spread of scenario start times, seconds */
  windowS: number;
};
