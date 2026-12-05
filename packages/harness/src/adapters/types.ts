import type { DetectorInput, Prediction } from "@redmule/shared";

export type HarnessResult = {
  predictions: Prediction[];
  raw: unknown;
  latency_ms: number;
  errors: string[];
  warnings: string[];
  stderr?: string;
};

/** Anything RedMule can send exam data to and get { wallet, score } back from. */
export interface DetectorHarness {
  readonly kind: "command" | "http" | "predictions_file";
  describe(): string;
  predict(input: DetectorInput, opts: { workDir: string }): Promise<HarnessResult>;
}

export class HarnessNotConnectedError extends Error {
  constructor(
    message: string,
    readonly requestPreview?: unknown,
  ) {
    super(message);
    this.name = "HarnessNotConnectedError";
  }
}
