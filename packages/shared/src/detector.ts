// Detector contract (README section 10).
//
//   <detector_cmd> --in <input_dir> --out <predictions_file>
//
// input_dir holds transactions + wallet_features (CSV and JSON) for ALL data released so far,
// plus manifest.json. The detector writes a JSON array of { wallet, score }.

export type Prediction = { wallet: string; score: number };

/** A wallet is flagged when score >= FLAG_THRESHOLD. Wallets not listed count as 0. */
export const FLAG_THRESHOLD = 0.5;

export const DETECTOR_INPUT_FILES = {
  transactionsCsv: "transactions.csv",
  transactionsJson: "transactions.json",
  walletFeaturesCsv: "wallet_features.csv",
  walletFeaturesJson: "wallet_features.json",
  manifest: "manifest.json",
} as const;

/** Soft latency budget per detector call (README: under 5 s on 50k transactions). */
export const DETECTOR_LATENCY_BUDGET_MS = 5_000;
