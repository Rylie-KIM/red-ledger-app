// Runs a hidden exam against the team's detector through the harness. Streaming mode calls the
// detector once per chunk with all data released so far, so detectors can stay stateless.

import { join } from "node:path";
import type { DetectorHarness } from "@redmule/harness";
import type { DetectorProfile, ExamMode, ExamReport, Prediction, TransactionRow, WalletFeaturesRow } from "@redmule/shared";
import type { ExamClient } from "./exam-client";

export type ExamRunOptions = {
  mode: ExamMode;
  privateMode: boolean;
  profile?: DetectorProfile;
  practiceScore?: number | null;
  workDir: string;
};

export type ExamRunResult = { report: ExamReport; harness_errors: string[]; detector_calls: number; total_latency_ms: number };

export async function runExam(client: ExamClient, harness: DetectorHarness, opts: ExamRunOptions): Promise<ExamRunResult> {
  const start = await client.start({
    mode: opts.mode,
    private_mode: opts.privateMode,
    detector_profile: opts.profile,
    practice_score: opts.practiceScore ?? undefined,
  });
  const errors: string[] = [];
  let calls = 0;
  let latency = 0;
  const predict = async (input: Parameters<DetectorHarness["predict"]>[0], k: number): Promise<Prediction[]> => {
    calls++;
    const r = await harness.predict(input, { workDir: join(opts.workDir, start.exam_id, `chunk-${k}`) });
    latency += r.latency_ms;
    if (r.errors.length) errors.push(`chunk ${k}: ${r.errors.join("; ")}`);
    return r.predictions;
  };

  if (opts.mode === "batch") {
    const data = await client.data(start.exam_id);
    const preds = await predict({ manifest: data.manifest, transactions: data.transactions, walletFeatures: data.wallet_features }, 0);
    return { report: await client.submit(start.exam_id, preds), harness_errors: errors, detector_calls: calls, total_latency_ms: latency };
  }

  const txs: TransactionRow[] = [];
  const features = new Map<string, WalletFeaturesRow>();
  for (let k = 0; k < start.n_chunks; k++) {
    const chunk = await client.chunk(start.exam_id, k);
    txs.push(...chunk.transactions);
    for (const f of chunk.wallet_features) features.set(f.wallet, f);
    const preds = await predict({ manifest: chunk.manifest, transactions: txs, walletFeatures: [...features.values()] }, k);
    await client.predictions(start.exam_id, k, preds);
  }
  return { report: await client.finish(start.exam_id), harness_errors: errors, detector_calls: calls, total_latency_ms: latency };
}
