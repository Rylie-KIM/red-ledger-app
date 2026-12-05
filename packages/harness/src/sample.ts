// A small labelled sample bundle for the coding agent to build and test its adapter against.
// Input files go in <dir>/input (what the detector sees); labels go in <dir>/labels (for checking only).

import { join } from "node:path";
import { generateDataset, writeDataset, writeDetectorInput } from "@redmule/generator";
import type { Dataset } from "@redmule/shared";

export function sampleDataset(seed = 7, privateMode = false): Dataset {
  return generateDataset(
    { seed, nScenarios: 16, honestRatio: 0.5, difficulty: 1, privateMode, execute: "none", outDir: "" },
    { purpose: "practice", scale: 0.25 },
  );
}

export function writeSampleBundle(dir: string, opts: { seed?: number; privateMode?: boolean } = {}) {
  const ds = sampleDataset(opts.seed, opts.privateMode);
  const input = writeDetectorInput(join(dir, "input"), ds);
  const labelled = writeDataset(join(dir, "labels"), ds, { includeLabels: true });
  return {
    input_dir: input.dir,
    labels_dir: labelled.dir,
    transactions: ds.transactions.length,
    wallets: ds.walletFeatures.length,
    note: "input/ is exactly what your adapter receives. labels/ has the answers so you can sanity-check, but never train on or hard-code from it.",
  };
}
