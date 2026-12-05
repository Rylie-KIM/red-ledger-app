// RedMule's internal data format (README section 9).

import type {
  AnyPatternKey,
  CashoutType,
  KycStatus,
  ModifierKey,
  Role,
} from "./patterns";

export type TransactionRow = {
  tx_id: string;
  slot: number;
  /** Unix seconds, jittered */
  timestamp: number;
  from_wallet: string;
  to_wallet: string;
  /** Null in private mode */
  amount: number | null;
  mint: string;
  fee_payer: string;
};

export type WalletFeaturesRow = {
  wallet: string;
  kyc_status: KycStatus;
  in_degree: number;
  out_degree: number;
  tx_in_count: number;
  tx_out_count: number;
  first_seen: number;
  last_seen: number;
  age_seconds: number;
  funder: string | null;
  shared_funder_count: number;
  median_hop_gap_s: number | null;
  /** Null in private mode */
  pass_through_ratio: number | null;
  /** Null in private mode */
  share_from_no_kyc: number | null;
  cashout_type: CashoutType | null;
  seconds_to_cashout: number | null;
};

/** Training and practice only. Never part of exam data. */
export type LabelRow = {
  wallet: string;
  is_fraud: 0 | 1;
  role: Role;
  pattern: AnyPatternKey;
  /** Comma-separated modifier keys, may be empty */
  modifiers: string;
  scenario_id: string;
};

/** Training and practice only. Never part of exam data. */
export type ScenarioRow = {
  scenario_id: string;
  pattern: AnyPatternKey;
  modifiers: string;
  /** Value the attacker moved or stole (0 for honest scenarios) */
  fraud_value: number;
  /** Timestamp of the first cash-out, or null */
  cashout_time: number | null;
};

export type ServiceWallet = { wallet: string; cashout_type: CashoutType };

export type Manifest = {
  generator_version: string;
  seed: number;
  /** "training" | "practice" | "exam" */
  purpose: "training" | "practice" | "exam";
  config: Record<string, unknown>;
  executed: boolean;
  execution_note?: string;
  private_mode: boolean;
  mints: string[];
  created_at: string;
  /** Simulated swap / off-ramp / bridge wallets. Public, like real DEX and bridge addresses. */
  services: ServiceWallet[];
  counts: { transactions: number; wallets: number; scenarios: number };
  formats: string[];
  /** Set when the dataset was exported in a company's own format (section 14). */
  schema_fingerprint?: string;
};

/** Full labelled dataset as held in memory (server-side for exams). */
export type Dataset = {
  manifest: Manifest;
  transactions: TransactionRow[];
  walletFeatures: WalletFeaturesRow[];
  labels: LabelRow[];
  scenarios: ScenarioRow[];
};

/** What a detector is allowed to see (no labels, no scenarios). */
export type DetectorInput = {
  manifest: Manifest;
  transactions: TransactionRow[];
  walletFeatures: WalletFeaturesRow[];
};

export const TRANSACTION_COLUMNS: (keyof TransactionRow)[] = [
  "tx_id",
  "slot",
  "timestamp",
  "from_wallet",
  "to_wallet",
  "amount",
  "mint",
  "fee_payer",
];

export const WALLET_FEATURE_COLUMNS: (keyof WalletFeaturesRow)[] = [
  "wallet",
  "kyc_status",
  "in_degree",
  "out_degree",
  "tx_in_count",
  "tx_out_count",
  "first_seen",
  "last_seen",
  "age_seconds",
  "funder",
  "shared_funder_count",
  "median_hop_gap_s",
  "pass_through_ratio",
  "share_from_no_kyc",
  "cashout_type",
  "seconds_to_cashout",
];

export const LABEL_COLUMNS: (keyof LabelRow)[] = [
  "wallet",
  "is_fraud",
  "role",
  "pattern",
  "modifiers",
  "scenario_id",
];

export const SCENARIO_COLUMNS: (keyof ScenarioRow)[] = [
  "scenario_id",
  "pattern",
  "modifiers",
  "fraud_value",
  "cashout_time",
];

/** Numeric feature columns usable directly by tabular models. */
export const NUMERIC_FEATURE_COLUMNS: (keyof WalletFeaturesRow)[] = [
  "in_degree",
  "out_degree",
  "tx_in_count",
  "tx_out_count",
  "age_seconds",
  "shared_funder_count",
  "median_hop_gap_s",
  "pass_through_ratio",
  "share_from_no_kyc",
  "seconds_to_cashout",
];

export function parseModifiers(s: string): ModifierKey[] {
  return s ? (s.split(",").filter(Boolean) as ModifierKey[]) : [];
}
