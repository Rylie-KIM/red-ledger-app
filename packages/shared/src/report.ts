// Scoring, coverage map and remediation (README section 12).

import type { AnyPatternKey, HonestPatternKey, PatternKey } from "./patterns";
import type { DetectionMethod, DetectorProfile } from "./harness";

export type GapSeverity = "strong" | "ok" | "weak" | "critical";

export type CoverageRow = {
  pattern: PatternKey;
  label: string;
  scenarios: number;
  /** Share of scenarios caught (before cash-out in streaming mode) */
  caught: number;
  /** Share of this pattern's fraud value that escaped */
  escaped_value_share: number;
  median_seconds_before_cashout: number | null;
  severity: GapSeverity;
};

export type HonestFalseAlarmRow = { pattern: HonestPatternKey; wallets: number; flagged: number };

export type Breakdown = Record<string, { scenarios: number; caught: number }>;

export type ExamMode = "stream" | "batch";

export type ScoreSummary = {
  score: number;
  escape_rate: number;
  false_alarm_rate: number;
  coverage: CoverageRow[];
  false_alarms_by_honest_pattern: HonestFalseAlarmRow[];
  victims_flagged: number;
  breakdowns: {
    by_kyc_status: Breakdown;
    by_cashout_speed: Breakdown;
    by_modifier: Breakdown;
  };
  hints: string[];
};

export type ExamReport = ScoreSummary & {
  exam_id: string;
  mode: ExamMode;
  private_mode: boolean;
  overfit_gap: number | null;
  practice_score: number | null;
  cheat_findings: CheatFinding[];
  attempts_left: number;
  generated_at: string;
  schema_fingerprint: string | null;
  detector_profile: DetectorProfile | null;
  verified: boolean;
  remediation: Remediation;
};

/** Practice reports are local and include every missed wallet and why. */
export type MissedScenario = {
  scenario_id: string;
  pattern: AnyPatternKey;
  attacker_wallets: string[];
  best_score: number;
  reason: string;
};

export type PracticeReport = ScoreSummary & {
  dataset: string;
  missed: MissedScenario[];
  false_alarm_wallets: { wallet: string; pattern: AnyPatternKey; role: string; score: number }[];
  remediation: Remediation;
};

export type CheatFinding = { path: string; line: number; finding: string };

// ─── Remediation: what the developer's agent should do next ────────────────────────────────

export type TrainingKind =
  | "labelled_dataset" // tabular ML: wallet_features + labels weighted to the gaps
  | "graph_dataset" // graph ML: transactions as edge list + node labels weighted to the gaps
  | "rule_tuning_pack" // rules: labelled calibration set + data-derived rule candidates
  | "hybrid_pack" // both
  | "none"; // nothing to train (e.g. third-party vendor); report + regression exam only

export type AgentAction = {
  step: number;
  kind: "call_tool" | "retrain" | "edit_detector" | "inform_human" | "declare_method";
  title: string;
  instructions: string;
  /** For call_tool: the RedMule MCP tool to call next and its arguments */
  tool?: string;
  args?: Record<string, unknown>;
};

export type RuleCondition = { feature: string; op: "<" | "<=" | ">" | ">=" | "==" | "is_null" | "not_null"; value?: number | string };

export type RuleSuggestion = {
  pattern: PatternKey;
  rule: string;
  conditions: RuleCondition[];
  /** Measured on the generated calibration set */
  precision: number;
  recall: number;
  note: string;
};

export type FeatureHint = { pattern: PatternKey; hint: string };

export type TrainingPlan = {
  kind: TrainingKind;
  method: DetectionMethod;
  rationale: string;
  focus_weights: Partial<Record<PatternKey, number>>;
  /** Arguments for the generate_training_data MCP tool (snake_case, as the agent will send them) */
  generate_args: Record<string, unknown> | null;
  deliverables: string[];
  feature_hints: FeatureHint[];
  no_training_reason?: string;
};

export type GapSummary = {
  pattern: PatternKey;
  label: string;
  severity: GapSeverity;
  caught: number;
  action: string;
};

export type Remediation = {
  headline: string;
  /** Plain-language findings: "You let through 78% of new-sender fraud…" */
  findings: string[];
  gaps: GapSummary[];
  training_plan: TrainingPlan;
  /** Ordered, machine-readable steps for the developer's coding agent */
  next_actions: AgentAction[];
  overfit_warning: string | null;
};

export type Insights = {
  exam_id: string;
  where_it_failed: string[];
  features_that_work: { feature: string; separation: number }[];
  features_that_mislead: { feature: string; your_importance: number; separation: number }[];
  suggested_next_steps: string[];
};
