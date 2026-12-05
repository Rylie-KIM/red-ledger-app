// Static predictions file (practice only; can't be used for a streaming exam).
import type { DetectorInput, SchemaMapping } from "@redmule/shared";
import { readPredictionsFile } from "../predictions";
import type { DetectorHarness, HarnessResult } from "./types";

export class PredictionsFileHarness implements DetectorHarness {
  readonly kind = "predictions_file" as const;
  constructor(readonly opts: { predictions_path: string; schema?: SchemaMapping }) {}

  describe(): string {
    return `predictions file: ${this.opts.predictions_path}`;
  }

  async predict(_input: DetectorInput): Promise<HarnessResult> {
    const started = Date.now();
    const norm = readPredictionsFile(this.opts.predictions_path, this.opts.schema);
    return { predictions: norm.predictions, raw: null, latency_ms: Date.now() - started, errors: norm.errors, warnings: norm.warnings };
  }
}
