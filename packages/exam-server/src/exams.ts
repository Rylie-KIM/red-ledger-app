// Exam lifecycle: start → (stream chunks ↔ predictions) → finish → report. Exams are single-use,
// time-limited and deleted after scoring; only the aggregate report is kept.

import { generateDataset, schemaFingerprint } from "@redmule/generator";
import { buildRemediation, featureSeparation, scoreDataset, type ChunkPredictions, type FeatureSeparation } from "@redmule/scoring";
import {
  CORE_FRAUD_PATTERNS,
  type CheatFinding,
  type Dataset,
  type DetectorProfile,
  type ExamChunk,
  type ExamData,
  type ExamMode,
  type ExamReport,
  type ExamStartRequest,
  type ExamStartResponse,
  type Prediction,
} from "@redmule/shared";
import { chunkBoundaries, chunkTransactions, cumulativeFeatures } from "./chunking";
import type { ExamServerConfig } from "./config";
import { emptyRegistry, type PracticeRegistry } from "./scanner";
import { deriveExamSeed, newExamId } from "./seeds";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

type ExamState = {
  id: string;
  apiKey: string;
  mode: ExamMode;
  privateMode: boolean;
  expiresAt: number;
  dataset: Dataset;
  ends: number[];
  served: Set<number>;
  predictions: Map<number, Prediction[]>;
  released: Set<string>;
  profile: DetectorProfile | null;
  practiceScore: number | null;
  schemaFingerprint: string | null;
};

type StoredReport = { report: ExamReport; separation: FeatureSeparation[] };

export class ExamService {
  private exams = new Map<string, ExamState>();
  private attempts = new Map<string, number[]>();
  private history = new Map<string, StoredReport[]>();
  private registries = new Map<string, PracticeRegistry>();
  private lastScan = new Map<string, CheatFinding[]>();

  constructor(
    readonly config: ExamServerConfig,
    private onReport?: (r: ExamReport) => void,
  ) {}

  // ── Attempts ──

  attemptsLeft(apiKey: string, now = Date.now()): number {
    const recent = (this.attempts.get(apiKey) ?? []).filter((t) => now - t < 3_600_000);
    this.attempts.set(apiKey, recent);
    return Math.max(0, this.config.attemptsPerHour - recent.length);
  }

  // ── Start ──

  start(apiKey: string, req: ExamStartRequest): ExamStartResponse {
    const now = Date.now();
    if (this.attemptsLeft(apiKey, now) <= 0) {
      const oldest = Math.min(...(this.attempts.get(apiKey) ?? [now]));
      throw new HttpError(429, "No exam attempts left this hour.", { retry_after_s: Math.ceil((oldest + 3_600_000 - now) / 1000) });
    }
    if (req.mode !== "stream" && req.mode !== "batch") throw new HttpError(400, 'mode must be "stream" or "batch"');
    this.attempts.get(apiKey)!.push(now);

    const id = newExamId();
    const seed = deriveExamSeed(this.config.secretSeedKey, apiKey, id);
    const t0 = 1_767_225_600 + (seed % (60 * 86_400));
    const dataset = generateDataset(
      {
        seed,
        nScenarios: this.config.examScenarios,
        honestRatio: this.config.examHonestRatio,
        patterns: Object.fromEntries(CORE_FRAUD_PATTERNS.map((p) => [p, 1])),
        difficulty: 3,
        privateMode: !!req.private_mode,
        execute: "none",
        outDir: "",
      },
      { ranges: this.config.examRanges, scale: this.config.examScale, purpose: "exam", t0 },
    );
    // Never expose the seed or config in exam data.
    dataset.manifest.seed = 0;
    dataset.manifest.config = { purpose: "exam" };

    const nChunks = req.mode === "stream" ? this.config.nChunks : 1;
    const state: ExamState = {
      id,
      apiKey,
      mode: req.mode,
      privateMode: !!req.private_mode,
      expiresAt: now + this.config.timeLimitS * 1000,
      dataset,
      ends: chunkBoundaries(dataset.transactions, t0, nChunks),
      served: new Set(),
      predictions: new Map(),
      released: new Set(),
      profile: req.detector_profile ?? null,
      practiceScore: typeof req.practice_score === "number" ? req.practice_score : null,
      schemaFingerprint: req.schema ? schemaFingerprint(req.schema) : null,
    };
    this.exams.set(id, state);
    return {
      exam_id: id,
      n_chunks: nChunks,
      expires_at: new Date(state.expiresAt).toISOString(),
      attempts_left: this.attemptsLeft(apiKey),
      mode: req.mode,
      private_mode: state.privateMode,
    };
  }

  // ── Streaming ──

  chunk(apiKey: string, id: string, k: number): ExamChunk {
    const ex = this.get(apiKey, id);
    if (ex.mode !== "stream") throw new HttpError(400, "Batch exam: use GET /exam/{id}/data.");
    if (!Number.isInteger(k) || k < 0 || k >= ex.ends.length) throw new HttpError(404, `No chunk ${k}; this exam has ${ex.ends.length}.`);
    for (let j = 0; j < k; j++) {
      if (!ex.predictions.has(j)) throw new HttpError(409, `Submit predictions for chunk ${j} before requesting chunk ${k}.`);
    }
    const transactions = chunkTransactions(ex.dataset.transactions, ex.ends, k);
    const touched = new Set<string>();
    for (const t of transactions) {
      touched.add(t.from_wallet);
      touched.add(t.to_wallet);
    }
    ex.served.add(k);
    return {
      exam_id: id,
      k,
      n_chunks: ex.ends.length,
      window: { start: k === 0 ? (transactions[0]?.timestamp ?? ex.ends[0]) : ex.ends[k - 1], end: ex.ends[k] },
      transactions,
      wallet_features: cumulativeFeatures(ex.dataset, ex.ends[k], touched),
      manifest: ex.dataset.manifest,
    };
  }

  submitChunk(apiKey: string, id: string, k: number, preds: unknown): void {
    const ex = this.get(apiKey, id);
    if (!ex.served.has(k)) throw new HttpError(409, `Chunk ${k} hasn't been released yet.`);
    if (ex.predictions.has(k)) throw new HttpError(409, `Predictions for chunk ${k} were already submitted.`);
    ex.predictions.set(k, parsePredictions(preds));
  }

  finish(apiKey: string, id: string): ExamReport {
    const ex = this.get(apiKey, id);
    if (ex.mode !== "stream") throw new HttpError(400, "Batch exam: use POST /exam/{id}/submit.");
    const timeline: ChunkPredictions[] = [...ex.predictions.entries()].map(([k, predictions]) => ({ chunkEnd: ex.ends[k], predictions }));
    return this.report(ex, { mode: "stream", timeline });
  }

  // ── Batch ──

  data(apiKey: string, id: string): ExamData {
    const ex = this.get(apiKey, id);
    if (ex.mode !== "batch") throw new HttpError(400, "Streaming exam: use GET /exam/{id}/chunk/{k}.");
    ex.served.add(0);
    return { exam_id: id, transactions: ex.dataset.transactions, wallet_features: ex.dataset.walletFeatures, manifest: ex.dataset.manifest };
  }

  submitBatch(apiKey: string, id: string, preds: unknown): ExamReport {
    const ex = this.get(apiKey, id);
    if (ex.mode !== "batch") throw new HttpError(400, "Streaming exam: submit per chunk, then POST /exam/{id}/finish.");
    if (!ex.served.has(0)) throw new HttpError(409, "Fetch the exam data first.");
    return this.report(ex, { mode: "batch", predictions: parsePredictions(preds) });
  }

  // ── Reports, history, insights ──

  private report(ex: ExamState, input: Parameters<typeof scoreDataset>[1]): ExamReport {
    const detail = scoreDataset(ex.dataset, input);
    const { outcomes: _o, falseAlarmWallets: _f, ...summary } = detail; // aggregate only: no per-wallet results, ever
    const overfit_gap = ex.practiceScore !== null ? Math.max(0, Math.round((ex.practiceScore - summary.score) * 10) / 10) : null;
    const cheat_findings = this.lastScan.get(ex.apiKey) ?? [];
    const remediation = buildRemediation(summary, {
      source: "exam",
      exam_id: ex.id,
      mode: ex.mode,
      private_mode: ex.privateMode,
      profile: ex.profile,
      overfit_gap,
    });
    const report: ExamReport = {
      exam_id: ex.id,
      ...summary,
      mode: ex.mode,
      private_mode: ex.privateMode,
      overfit_gap,
      practice_score: ex.practiceScore,
      cheat_findings,
      attempts_left: this.attemptsLeft(ex.apiKey),
      generated_at: new Date().toISOString(),
      schema_fingerprint: ex.schemaFingerprint,
      detector_profile: ex.profile,
      verified: ex.mode === "stream" && ex.privateMode && summary.score >= 80 && overfit_gap !== null && overfit_gap < 10 && cheat_findings.length === 0,
      remediation,
    };
    const separation = featureSeparation(ex.dataset);
    this.history.set(ex.apiKey, [...(this.history.get(ex.apiKey) ?? []), { report, separation }]);
    this.exams.delete(ex.id); // single-use: the exam itself is gone
    this.onReport?.(report);
    return report;
  }

  historyFor(apiKey: string): ExamReport[] {
    return (this.history.get(apiKey) ?? []).map((h) => h.report);
  }

  stored(apiKey: string, examId: string): StoredReport {
    const s = (this.history.get(apiKey) ?? []).find((h) => h.report.exam_id === examId);
    if (!s) throw new HttpError(404, `No report for ${examId} under this key.`);
    return s;
  }

  registry(apiKey: string): PracticeRegistry {
    let r = this.registries.get(apiKey);
    if (!r) this.registries.set(apiKey, (r = emptyRegistry()));
    return r;
  }

  setLastScan(apiKey: string, findings: CheatFinding[]): void {
    this.lastScan.set(apiKey, findings);
  }

  private get(apiKey: string, id: string): ExamState {
    const ex = this.exams.get(id);
    if (!ex || ex.apiKey !== apiKey) throw new HttpError(404, `No active exam ${id}. Exams are single-use and deleted after scoring.`);
    if (Date.now() > ex.expiresAt) {
      this.exams.delete(id);
      throw new HttpError(410, "Exam expired.");
    }
    return ex;
  }
}

function parsePredictions(body: unknown): Prediction[] {
  if (!Array.isArray(body)) throw new HttpError(400, 'Body must be a JSON array of { "wallet", "score" }.');
  const out: Prediction[] = [];
  for (const p of body) {
    const wallet = (p as Prediction)?.wallet;
    const score = Number((p as Prediction)?.score);
    if (typeof wallet !== "string" || !Number.isFinite(score)) throw new HttpError(400, 'Each prediction needs a string "wallet" and a numeric "score".');
    if (score < 0 || score > 1) throw new HttpError(400, `Score for ${wallet} is outside [0, 1].`);
    out.push({ wallet, score });
  }
  return out;
}
