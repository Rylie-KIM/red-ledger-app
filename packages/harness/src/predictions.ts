// Normalising detector output into RedMule predictions, with errors the coding agent can act on.

import { readFileSync } from "node:fs";
import type { Prediction, SchemaMapping } from "@redmule/shared";
import { convertCompanyOutput } from "@redmule/generator";

export type NormalisedPredictions = { predictions: Prediction[]; errors: string[]; warnings: string[] };

export function normalisePredictions(raw: unknown, schema?: SchemaMapping): NormalisedPredictions {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (schema) {
    try {
      return { predictions: convertCompanyOutput(raw, schema.output), errors, warnings };
    } catch (e) {
      return { predictions: [], errors: [`Could not convert output with the schema mapping: ${(e as Error).message}`], warnings };
    }
  }

  let data = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return { predictions: [], errors: ["Output is not valid JSON. Write a JSON array of { \"wallet\", \"score\" }."], warnings };
    }
  }
  if (data && !Array.isArray(data) && typeof data === "object" && Array.isArray((data as { predictions?: unknown }).predictions)) {
    warnings.push('Output was wrapped in { "predictions": [...] }; write the bare array instead.');
    data = (data as { predictions: unknown[] }).predictions;
  }
  if (!Array.isArray(data)) return { predictions: [], errors: ["Output must be a JSON array of { \"wallet\", \"score\" }."], warnings };

  const predictions: Prediction[] = [];
  let badWallet = 0;
  let badScore = 0;
  let outOfRange = 0;
  for (const rec of data) {
    const wallet = (rec as Prediction)?.wallet;
    const score = Number((rec as Prediction)?.score);
    if (typeof wallet !== "string" || !wallet) {
      badWallet++;
      continue;
    }
    if (!Number.isFinite(score)) {
      badScore++;
      continue;
    }
    if (score < 0 || score > 1) outOfRange++;
    predictions.push({ wallet, score: Math.min(1, Math.max(0, score)) });
  }
  if (badWallet) errors.push(`${badWallet} records have no "wallet" string.`);
  if (badScore) errors.push(`${badScore} records have a non-numeric "score".`);
  if (outOfRange) errors.push(`${outOfRange} scores are outside [0, 1]. Normalise them (e.g. divide 0–100 risk by 100) before writing.`);
  return { predictions, errors, warnings };
}

export function readPredictionsFile(path: string, schema?: SchemaMapping): NormalisedPredictions {
  return normalisePredictions(readFileSync(path, "utf8"), schema);
}
