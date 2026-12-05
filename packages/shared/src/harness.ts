// Detector harness: how RedMule reaches a company's detector, and what kind of detector it is.
//
// Primary path: the developer's own coding agent (the MCP client) writes a small adapter that
// wraps their detector so it satisfies the detector contract (section 10). RedMule gives the agent
// the contract and a sample bundle (`connect_detector`), then checks the adapter (`validate_harness`).

/** How the company detects fraud. Drives which kind of training RedMule hands back. */
export const DETECTION_METHODS = [
  "ml_tabular", // XGBoost / LightGBM / sklearn / neural net on per-wallet features
  "ml_graph", // GNN or other model that consumes the transaction graph
  "rules", // thresholds, velocity limits, rule engine, heuristics
  "hybrid", // rules + a model
  "external_vendor", // a third-party screening API the team can't retrain
  "unknown",
] as const;
export type DetectionMethod = (typeof DETECTION_METHODS)[number];

export type ProfileEvidence = {
  source: "declared" | "static" | "behaviour";
  signal: string;
  suggests: DetectionMethod;
  weight: number;
};

export type DetectorProfile = {
  method: DetectionMethod;
  /** 0–1 */
  confidence: number;
  declared?: DetectionMethod;
  evidence: ProfileEvidence[];
  /** Where the declared method disagrees with what RedMule observed */
  conflicts: string[];
};

export type HarnessConfig =
  | {
      kind: "command";
      /** Runs as `<detector_cmd> --in <dir> --out <file>` */
      detector_cmd: string;
      cwd?: string;
      timeout_ms?: number;
      /** Optional redmule.schema.json: RedMule converts input/output for the adapter */
      schema_path?: string;
    }
  | {
      /** PLACEHOLDER: hosted scoring endpoint. Request building works; transport is not wired yet. */
      kind: "http";
      endpoint: string;
      /** Name of the env var holding the bearer token (never the token itself) */
      auth_env?: string;
      timeout_ms?: number;
      schema_path?: string;
    }
  | {
      kind: "predictions_file";
      predictions_path: string;
      schema_path?: string;
    };

export type HarnessCheck = { name: string; ok: boolean; detail: string };

export type HarnessValidation = {
  ok: boolean;
  checks: HarnessCheck[];
  errors: string[];
  warnings: string[];
  latency_ms: number | null;
  wallets_scored: number;
  wallets_in_input: number;
  distinct_scores: number;
  profile: DetectorProfile;
  /** RedMule Score on the small labelled sample bundle (sanity check only, not a practice score) */
  sample_score: number | null;
  /** Concrete fixes for the coding agent to make if not ok */
  fix_instructions: string[];
};

export type SavedHarness = {
  version: 1;
  config: HarnessConfig;
  profile: DetectorProfile;
  validated_at: string;
  validation_ok: boolean;
};
