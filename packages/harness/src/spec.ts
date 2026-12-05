// The harness spec: everything the developer's coding agent needs to make the team's detector fit
// RedMule's test inputs and outputs. Returned by the `connect_detector` MCP tool and GET /harness/spec.
//
// RedMule doesn't try to understand every company's stack itself. The agent already has the codebase
// open, so RedMule gives it a precise contract and lets it write the glue (an adapter), then checks
// the adapter with `validate_harness`. Every team is tested against the same canonical exam.

import { DETECTION_METHODS, FLAG_THRESHOLD, type DetectionMethod } from "@redmule/shared";
import { ADAPTER_TEMPLATES } from "./templates";

export type ColumnDoc = { name: string; type: string; note: string };

export const TRANSACTION_DOCS: ColumnDoc[] = [
  { name: "tx_id", type: "string", note: "Solana signature from the local run" },
  { name: "slot", type: "int", note: "Local slot number" },
  { name: "timestamp", type: "int", note: "Unix seconds" },
  { name: "from_wallet", type: "string", note: "Base58 public key of the sender" },
  { name: "to_wallet", type: "string", note: "Base58 public key of the receiver" },
  { name: "amount", type: "float | null", note: "Token amount. NULL in private mode (amounts hidden, like a Privacy Ring)" },
  { name: "mint", type: "string", note: "Throwaway token mint for this run (never hard-code it)" },
  { name: "fee_payer", type: "string", note: "Can differ from the sender" },
];

export const WALLET_FEATURE_DOCS: ColumnDoc[] = [
  { name: "wallet", type: "string", note: "Public key. This is the key your predictions must use" },
  { name: "kyc_status", type: "verified | basic | none", note: "No KYC is a signal, not a verdict" },
  { name: "in_degree / out_degree", type: "int", note: "Distinct counterparties in and out" },
  { name: "tx_in_count / tx_out_count", type: "int", note: "Number of transfers" },
  { name: "first_seen / last_seen / age_seconds", type: "int", note: "Wallet lifetime within the data released so far" },
  { name: "funder", type: "string | null", note: "Wallet that first funded it" },
  { name: "shared_funder_count", type: "int", note: "Wallets funded by the same funder" },
  { name: "median_hop_gap_s", type: "float | null", note: "Median time between receiving and forwarding" },
  { name: "pass_through_ratio", type: "float | null", note: "Share of received value forwarded on (NULL in private mode)" },
  { name: "share_from_no_kyc", type: "float | null", note: "Share of incoming value from no-KYC wallets (NULL in private mode)" },
  { name: "cashout_type", type: "swap | offramp | bridge | null", note: "Set if the wallet sent to a cash-out service" },
  { name: "seconds_to_cashout", type: "float | null", note: "Time from last incoming payment to cash-out" },
];

export const DETECTION_METHOD_DOCS: Record<DetectionMethod, string> = {
  ml_tabular: "A trained model on per-wallet or per-transaction features (XGBoost, LightGBM, sklearn, a neural net). RedMule returns labelled training data.",
  ml_graph: "A model that learns from the transaction graph (GNN, graph embeddings). RedMule returns the same scenarios as an edge list with node labels.",
  rules: "Thresholds, velocity limits, allow/deny lists, a rule engine. RedMule returns a calibration set and data-derived rule candidates.",
  hybrid: "Rules plus a model. RedMule returns both.",
  external_vendor: "A third-party screening service the team can't retrain. RedMule returns a report for the vendor; no training applies.",
  unknown: "Not sure. RedMule returns both training data and rule candidates until the method is declared.",
};

export function buildHarnessSpec() {
  return {
    summary:
      "Make your existing fraud detector runnable by RedMule. Write a small adapter (any language) that reads RedMule's canonical files, calls your detector however it normally runs, and writes { wallet, score } predictions. RedMule never imports your code; it runs the adapter as a command.",
    contract: {
      command: "<detector_cmd> --in <input_dir> --out <predictions_file>",
      input_dir: {
        files: ["transactions.csv", "transactions.json", "wallet_features.csv", "wallet_features.json", "manifest.json"],
        note: "Contains ALL data released so far. In a streaming exam the adapter is called once per chunk with the cumulative data, so stay stateless.",
      },
      output: {
        format: 'JSON array: [{ "wallet": "<base58 pubkey>", "score": <0..1> }]',
        flag_threshold: FLAG_THRESHOLD,
        notes: [
          `A wallet is flagged when score >= ${FLAG_THRESHOLD}. Wallets you don't list count as 0.`,
          "Flag attacker wallets (sources, mules, collectors, scammers, poisoners). Flagging a victim or an honest wallet is a false alarm.",
          "Cash-out services (swap / off-ramp / bridge wallets listed in manifest.services) are excluded from scoring.",
        ],
      },
      latency_budget: "Aim for under 5 s per call on 50k transactions.",
      private_mode: "When manifest.private_mode is true, amount and amount-derived features are null. Your adapter must tolerate nulls.",
    },
    columns: { transactions: TRANSACTION_DOCS, wallet_features: WALLET_FEATURE_DOCS },
    adapter_instructions: [
      "1. Find how the team's detector is invoked today (a model file + scoring script, a rules engine, an internal HTTP service, a vendor API).",
      "2. Copy the closest template below into the repo (e.g. redmule/redmule_adapter.py) and fill in the TODOs: map RedMule's columns to the detector's inputs, call the detector, map its output to { wallet, score } in [0, 1].",
      "3. If the detector returns decisions instead of scores, map them: block/deny -> 1.0, review -> 0.6, allow -> 0.0. If it returns 0–100 risk, divide by 100.",
      "4. Don't train, tune or hard-code anything from RedMule's sample, practice or exam data inside the adapter (wallet addresses, mints, amounts, scenario ids). The cheat scanner checks for this.",
      "5. Run it on the sample bundle: <detector_cmd> --in <sample_input_dir> --out /tmp/preds.json",
      "6. Call validate_harness with detector_cmd and detection_method (what the detector actually is). Fix whatever it reports, then call exam.",
      "Alternative for simple column renames: call configure_schema with a sample of your data and RedMule will convert the files for you; the adapter then only has to call the detector.",
    ],
    detection_methods: Object.fromEntries(DETECTION_METHODS.map((m) => [m, DETECTION_METHOD_DOCS[m]])),
    templates: ADAPTER_TEMPLATES,
    harness_api: {
      status: "placeholder",
      note: "A hosted HTTP harness (RedMule calls your scoring endpoint directly) is planned. Today, wrap an HTTP detector with redmule_http_adapter.py and use the command contract.",
      planned_config: { kind: "http", endpoint: "https://<your-scoring-service>/score", auth_env: "DETECTOR_TOKEN", schema_path: "redmule.schema.json" },
    },
  };
}

export type HarnessSpec = ReturnType<typeof buildHarnessSpec>;
