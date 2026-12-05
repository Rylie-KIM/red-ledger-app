// Training / practice parameter ranges (README section 8.6).
//
// Exam ranges are deliberately NOT in this package: they live only on the exam server so a coding
// agent reading this repo can't see them. Keep the exam range outside the training range.

import type { ParamRanges } from "@redmule/shared";

export const DIFFICULTY_RANGES: Record<1 | 2 | 3, ParamRanges> = {
  1: {
    mulesPerFanOut: [20, 100],
    mulesSkew: "uniform",
    hopDelayS: [1, 10],
    cashoutDelayS: [1, 30],
    modifierProbability: { slow_drip: 0, camouflage: 0, verified_source: 0 },
    allowModifierCombos: false,
    windowS: 6 * 3600,
  },
  2: {
    mulesPerFanOut: [100, 1000],
    mulesSkew: "uniform",
    hopDelayS: [1, 120],
    cashoutDelayS: [1, 120],
    modifierProbability: { slow_drip: 0, camouflage: 0.35, verified_source: 0 },
    allowModifierCombos: false,
    windowS: 12 * 3600,
  },
  3: {
    mulesPerFanOut: [500, 3000],
    mulesSkew: "uniform",
    hopDelayS: [1, 30 * 60],
    cashoutDelayS: [0.5, 5 * 60],
    modifierProbability: { slow_drip: 0.25, camouflage: 0.3, verified_source: 0.2 },
    allowModifierCombos: false,
    windowS: 24 * 3600,
  },
};

/** Default fraud share of traffic per difficulty (used when a caller doesn't set honestRatio). */
export const DEFAULT_HONEST_RATIO: Record<1 | 2 | 3, number> = { 1: 0.5, 2: 0.6, 3: 0.7 };
