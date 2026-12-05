// Exam server wire types (README section 11.1).

import type { Manifest, TransactionRow, WalletFeaturesRow } from "./data";
import type { Prediction } from "./detector";
import type { DetectorProfile } from "./harness";
import type { ExamMode } from "./report";
import type { SchemaMapping } from "./schema";

export type ExamStartRequest = {
  private_mode: boolean;
  mode: ExamMode;
  /** Optional company mapping. Stored as a fingerprint so reports say which mapping was used. */
  schema?: SchemaMapping;
  /** From validate_harness; drives the remediation in the report */
  detector_profile?: DetectorProfile;
  /** Latest practice score, for the overfit gap */
  practice_score?: number;
};

export type ExamStartResponse = {
  exam_id: string;
  n_chunks: number;
  expires_at: string;
  attempts_left: number;
  mode: ExamMode;
  private_mode: boolean;
};

export type ExamChunk = {
  exam_id: string;
  k: number;
  n_chunks: number;
  window: { start: number; end: number };
  /** New transactions in this time window */
  transactions: TransactionRow[];
  /** Updated features for wallets touched in this window, computed over all data released so far */
  wallet_features: WalletFeaturesRow[];
  manifest: Manifest;
};

export type ExamData = {
  exam_id: string;
  transactions: TransactionRow[];
  wallet_features: WalletFeaturesRow[];
  manifest: Manifest;
};

export type PredictionsBody = Prediction[];
