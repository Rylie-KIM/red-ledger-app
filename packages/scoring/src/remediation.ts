// Remediation: turn a coverage map into (1) plain-language findings the developer can show their
// security lead, (2) a training plan matched to how the company detects fraud, and (3) ordered,
// machine-readable next_actions the developer's coding agent can carry out through the MCP tools.
//
// Detection method → what we hand back:
//   ml_tabular       → labelled wallet_features + labels weighted to the gaps; retrain
//   ml_graph         → same scenarios, transactions as an edge list + node labels; retrain
//   rules            → calibration set + data-derived rule candidates (with precision/recall); edit rules
//   hybrid           → both
//   external_vendor  → no training possible; report for the vendor + regression exam
//   unknown          → both, and ask the agent to declare the method
// If nothing is below the "strong" bar, there is nothing to train: keep the exam as a regression check.

import {
  CORE_FRAUD_PATTERNS,
  PATTERN_LABELS,
  type AgentAction,
  type CoverageRow,
  type DetectionMethod,
  type DetectorProfile,
  type ExamMode,
  type FeatureHint,
  type GapSeverity,
  type GapSummary,
  type PatternKey,
  type Remediation,
  type ScoreSummary,
  type TrainingKind,
  type TrainingPlan,
} from "@redmule/shared";

export const FOCUS_FLOOR = 0.1;

/**
 * Default focus_from_exam weighting rule (README 8.9): weight each fraud type by its miss rate
 * (1 − catch rate), with a floor of 10% for every core type so the model doesn't forget what it
 * already does well. Returned weights sum to 1.
 */
export function computeFocusWeights(coverage: Pick<CoverageRow, "pattern" | "caught">[], floor = FOCUS_FLOOR): Partial<Record<PatternKey, number>> {
  const raw: Partial<Record<PatternKey, number>> = {};
  for (const p of CORE_FRAUD_PATTERNS) raw[p] = floor;
  for (const row of coverage) raw[row.pattern] = Math.max(1 - row.caught, floor);
  const total = Object.values(raw).reduce((a, w) => a + (w ?? 0), 0);
  const out: Partial<Record<PatternKey, number>> = {};
  for (const [p, w] of Object.entries(raw)) out[p as PatternKey] = Math.round(((w ?? 0) / total) * 1000) / 1000;
  return out;
}

const SEVERITY_ACTION: Record<GapSeverity, string> = {
  strong: "Nothing; keep as a regression check",
  ok: "Small top-up of training data",
  weak: "Targeted training set",
  critical: "Large targeted training set",
};

const FEATURE_HINTS: Partial<Record<PatternKey, string>> = {
  new_sender:
    "Fresh wallets have no history, so don't rely on history features. Add funder-cluster features (shared_funder_count, how many fresh wallets one funder seeded recently) and 'young wallet receives from several unrelated payers then cashes out fast'.",
  address_poisoning:
    "Add lookalike features: incoming dust (< 0.001) from an address sharing the first and last 3–4 characters with a known counterparty. Flag the lookalike, never the victim.",
  post_drain_dispersal:
    "Add burst features: share of a wallet's balance moved out within 60 s of the first outflow, number of fresh recipients in that burst, multiple mints moved at once.",
  peel_chain:
    "Add chain features: pass_through_ratio between 0.9 and 0.99 with one small side output per hop, and hop depth to the eventual cash-out.",
  fan_out_fan_in:
    "Add funder/collector clustering: many fresh wallets with the same funder forwarding to the same collector within minutes.",
  multi_layer:
    "Look two or three hops out: aggregate funder and collector clusters across layers instead of single-hop degree.",
  round_trip: "Add cycle detection: value returning to its origin wallet within a time window.",
  rug_pull_exit: "Track creator-linked wallets selling and consolidating right after launch.",
  sybil_farming: "Cluster wallets by shared funder and near-identical behaviour.",
  wash_trading: "Detect back-and-forth flows between wallets with a shared funder.",
};

export type RemediationContext = {
  source: "exam" | "practice";
  exam_id?: string;
  mode: ExamMode;
  private_mode: boolean;
  profile?: DetectorProfile | null;
  overfit_gap?: number | null;
  /** Where a practice dataset lives, for practice reports */
  dataset?: string;
};

export function buildRemediation(summary: ScoreSummary, ctx: RemediationContext): Remediation {
  const method: DetectionMethod = ctx.profile?.method ?? "unknown";
  const gaps: GapSummary[] = [...summary.coverage]
    .sort((a, b) => a.caught - b.caught)
    .map((r) => ({ pattern: r.pattern, label: r.label, severity: r.severity, caught: r.caught, action: SEVERITY_ACTION[r.severity] }));
  const needsWork = gaps.filter((g) => g.severity !== "strong");
  const worst = needsWork[0];

  // ── Findings, in plain language ──
  const findings: string[] = [];
  for (const row of [...summary.coverage].sort((a, b) => a.caught - b.caught)) {
    const escaped = Math.round(row.scenarios * (1 - row.caught));
    if (row.severity === "strong") {
      findings.push(`Strong on ${row.label}: caught ${pct(row.caught)} of scenarios.`);
    } else {
      findings.push(
        `You let through ${pct(1 - row.caught)} of ${row.label} (${escaped} of ${row.scenarios} scenarios${ctx.mode === "stream" ? " escaped before cash-out" : " were missed"}; ${pct(row.escaped_value_share)} of its value got away).`,
      );
    }
  }
  if (summary.false_alarm_rate >= 0.05) {
    const top = summary.false_alarms_by_honest_pattern[0];
    findings.push(
      `${pct(summary.false_alarm_rate)} of honest and victim wallets were flagged${top && top.flagged > 0 ? `, mostly ${PATTERN_LABELS[top.pattern]} (${pct(top.flagged)})` : ""}.`,
    );
  }
  for (const h of summary.hints) if (!h.startsWith("weak on ")) findings.push(capitalise(h) + ".");

  const overfit_warning =
    ctx.overfit_gap !== undefined && ctx.overfit_gap !== null && ctx.overfit_gap >= 10
      ? `Your practice score is ${Math.round(ctx.overfit_gap)} points above your exam score: the detector learnt RedMule's practice data, not fraud. Retrain on fresh seeds at difficulty 3 with randomisation on, and don't reuse practice data as validation.`
      : null;

  const headline = worst
    ? `RedMule Score ${summary.score}. Biggest gap: ${worst.label}, only ${pct(worst.caught)} caught. RedMule is providing ${planNoun(method)} aimed at ${needsWork.length === 1 ? "that gap" : `your ${needsWork.length} weak fraud types`}.`
    : `RedMule Score ${summary.score}. No fraud type is below ${pct(0.85)} caught, so there's nothing to train; keep this exam as a regression check.`;

  const training_plan = buildTrainingPlan(summary, ctx, method, needsWork);
  const next_actions = buildActions(training_plan, ctx, needsWork, summary, overfit_warning);

  return { headline, findings, gaps, training_plan, next_actions, overfit_warning };
}

function buildTrainingPlan(summary: ScoreSummary, ctx: RemediationContext, method: DetectionMethod, needsWork: GapSummary[]): TrainingPlan {
  const focus_weights = computeFocusWeights(summary.coverage);
  const feature_hints: FeatureHint[] = needsWork
    .filter((g) => FEATURE_HINTS[g.pattern])
    .map((g) => ({ pattern: g.pattern, hint: FEATURE_HINTS[g.pattern]! }));
  if (summary.hints.some((h) => h.startsWith("slow_drip"))) {
    feature_hints.push({ pattern: needsWork[0]?.pattern ?? "fan_out_fan_in", hint: "Slow-drip attacks escape: use time windows of 24–72 h, not just minutes." });
  }
  if (ctx.private_mode) {
    feature_hints.push({ pattern: needsWork[0]?.pattern ?? "fan_out_fan_in", hint: "Private mode: amounts are null. Rely on timing, counterparties and graph shape only." });
  }

  if (needsWork.length === 0) {
    return {
      kind: "none",
      method,
      rationale: "Every fraud type in the exam was caught at least 85% of the time.",
      focus_weights,
      generate_args: null,
      deliverables: [],
      feature_hints: [],
      no_training_reason: "No gaps to close. Re-run the exam on every deploy to catch regressions.",
    };
  }

  const worstSeverity = needsWork[0].severity;
  const baseN = worstSeverity === "critical" ? 2000 : worstSeverity === "weak" ? 1200 : 500;
  const difficulty = (ctx.overfit_gap ?? 0) >= 10 || summary.hints.some((h) => h.includes("slow_drip")) ? 3 : 2;
  const honest_ratio = summary.false_alarm_rate >= 0.1 ? 0.65 : 0.5;
  const focusArg = ctx.exam_id ? { focus_from_exam: ctx.exam_id } : { patterns: focus_weights };

  const kind: TrainingKind = {
    ml_tabular: "labelled_dataset",
    ml_graph: "graph_dataset",
    rules: "rule_tuning_pack",
    hybrid: "hybrid_pack",
    unknown: "hybrid_pack",
    external_vendor: "none",
  }[method] as TrainingKind;

  if (kind === "none") {
    return {
      kind,
      method,
      rationale: "Your detector is a third-party service, so there is no model or rule set on your side for RedMule to train.",
      focus_weights,
      generate_args: null,
      deliverables: ["Coverage map to send to your vendor", "Regression exam on every deploy"],
      feature_hints: [],
      no_training_reason:
        "External vendor detectors can't be retrained by your team. If you add an in-house layer for the weak types, re-run validate_harness with detection_method 'rules' or 'hybrid' and RedMule will produce training for it.",
    };
  }

  const isRules = kind === "rule_tuning_pack";
  const generate_args: Record<string, unknown> = {
    ...focusArg,
    n_scenarios: isRules ? Math.round(baseN / 3) : baseN,
    honest_ratio,
    difficulty,
    private_mode: ctx.private_mode,
    suggest_rules: kind !== "labelled_dataset" && kind !== "graph_dataset",
    out_dir: `data/redmule-focus-${ctx.exam_id ?? "practice"}`,
  };

  const deliverables: Record<Exclude<TrainingKind, "none">, string[]> = {
    labelled_dataset: ["wallet_features (CSV + JSON)", "labels (is_fraud, role, pattern)", "scenarios", "manifest.json"],
    graph_dataset: ["transactions as an edge list (from_wallet → to_wallet, timestamp, amount)", "labels as node labels", "wallet_features as node attributes"],
    rule_tuning_pack: ["Labelled calibration set for the weak fraud types", "Rule candidates with measured precision and recall", "Honest look-alike traffic to check false alarms"],
    hybrid_pack: ["Labelled wallet_features + labels for the model", "Rule candidates with precision and recall for the rules layer"],
  };

  const rationale: Record<Exclude<TrainingKind, "none">, string> = {
    labelled_dataset: "Your detector is a tabular ML model, so the most useful fix is more labelled examples of exactly the fraud types it misses, in the features it already reads.",
    graph_dataset: "Your detector learns from the transaction graph, so the targeted scenarios are delivered as an edge list with node labels.",
    rule_tuning_pack: "Your detector is rule-based, so labelled data is used to calibrate rules rather than train weights: RedMule mines candidate rules for the weak fraud types and measures their precision and recall.",
    hybrid_pack:
      method === "unknown"
        ? "RedMule couldn't tell how your detector works, so you get both a labelled dataset and rule candidates. Declare the method with validate_harness to get a tailored plan."
        : "Your detector combines rules and a model, so you get labelled data for the model and rule candidates for the rules layer.",
  };

  return {
    kind,
    method,
    rationale: rationale[kind],
    focus_weights,
    generate_args,
    deliverables: deliverables[kind],
    feature_hints,
  };
}

function buildActions(
  plan: TrainingPlan,
  ctx: RemediationContext,
  needsWork: GapSummary[],
  summary: ScoreSummary,
  overfit: string | null,
): AgentAction[] {
  const actions: Omit<AgentAction, "step">[] = [];
  const weak = needsWork.map((g) => g.pattern).join(", ");
  const outDir = (plan.generate_args?.out_dir as string) ?? "data/redmule-focus";
  const examArgs = { private_mode: ctx.private_mode, mode: ctx.mode };

  if (plan.method === "unknown") {
    actions.push({
      kind: "declare_method",
      title: "Tell RedMule how your detector works",
      instructions:
        "Look at the detector code and call validate_harness again with detection_method set to ml_tabular, ml_graph, rules, hybrid or external_vendor. RedMule tailors the training it gives back to that.",
      tool: "validate_harness",
      args: { detection_method: "<ml_tabular|ml_graph|rules|hybrid|external_vendor>" },
    });
  }

  if (plan.kind === "none") {
    if (needsWork.length) {
      actions.push({
        kind: "inform_human",
        title: "Send the coverage map to your vendor",
        instructions: `Your vendor's detector misses: ${weak}. Share this report with them and ask how they cover these fraud types. RedMule can't train a third-party service.`,
      });
      actions.push({
        kind: "edit_detector",
        title: "Optional: add an in-house layer for the gaps",
        instructions: `If you want to cover ${weak} yourselves, call generate_training_data with suggest_rules: true to get rule candidates, then re-run validate_harness with detection_method 'hybrid'.`,
        tool: "generate_training_data",
        args: { ...(ctx.exam_id ? { focus_from_exam: ctx.exam_id } : {}), n_scenarios: 1000, suggest_rules: true },
      });
    } else {
      actions.push({
        kind: "inform_human",
        title: "Report the result",
        instructions: "No gaps found. Show this report to your security lead, and run the exam on every deploy (CI) to catch regressions.",
      });
    }
    actions.push({ kind: "call_tool", title: "Re-run the exam after your next change", instructions: "Run a fresh hidden exam to check for regressions.", tool: "exam", args: examArgs });
    return number(actions);
  }

  actions.push({
    kind: "call_tool",
    title: `Generate targeted training data for ${weak}`,
    instructions:
      plan.kind === "rule_tuning_pack"
        ? "Generate a labelled calibration set weighted to the weak fraud types. The result includes rule_suggestions mined from it."
        : "Generate labelled training data weighted to the fraud types your detector missed. Exam scenarios are never reused.",
    tool: "generate_training_data",
    args: plan.generate_args ?? {},
  });

  if (plan.kind === "labelled_dataset" || plan.kind === "hybrid_pack" || plan.kind === "graph_dataset") {
    actions.push({
      kind: "retrain",
      title: "Retrain the model on the targeted data",
      instructions:
        (plan.kind === "graph_dataset"
          ? `Load ${outDir}/transactions.csv as the edge list and ${outDir}/labels.csv as node labels (join on wallet). `
          : `Join ${outDir}/wallet_features.csv with ${outDir}/labels.csv on wallet and train on is_fraud. `) +
        "Drop rows with role = cashout (they are excluded from scoring). Mix it with your existing training data, keeping at least half of the original mix, so the fraud types you're already strong on don't regress." +
        (overfit ? " " + overfit : ""),
    });
  }
  if (plan.kind === "rule_tuning_pack" || plan.kind === "hybrid_pack") {
    actions.push({
      kind: "edit_detector",
      title: "Add or tighten rules for the weak fraud types",
      instructions:
        "Start from the rule_suggestions returned by generate_training_data. Each one has precision and recall measured on the calibration set; check them against your own false-alarm budget before shipping, and never hard-code wallet addresses, mints or amounts from RedMule data (the cheat scanner will flag them).",
    });
  }
  if (plan.feature_hints.length) {
    actions.push({
      kind: "edit_detector",
      title: "Add features that carry signal for the gaps",
      instructions: plan.feature_hints.map((h) => `${h.pattern}: ${h.hint}`).join("\n"),
    });
  }
  actions.push({
    kind: "call_tool",
    title: "Check on practice data",
    instructions: "Run practice_eval on a fresh practice set to see per-wallet misses before spending an exam attempt.",
    tool: "practice_eval",
    args: { private_mode: ctx.private_mode },
  });
  actions.push({
    kind: "call_tool",
    title: "Run a fresh hidden exam",
    instructions: `Confirm ${weak} improved without losing the fraud types you were already strong on.`,
    tool: "exam",
    args: examArgs,
  });
  if (summary.score < 80 || needsWork.some((g) => g.severity === "critical")) {
    actions.push({
      kind: "inform_human",
      title: "Tell your security lead",
      instructions: "Share the coverage map and the plan above; the weak fraud types are a launch risk until the retest closes them.",
    });
  }
  return number(actions);
}

function number(actions: Omit<AgentAction, "step">[]): AgentAction[] {
  return actions.map((a, i) => ({ step: i + 1, ...a }));
}

function planNoun(method: DetectionMethod): string {
  switch (method) {
    case "rules":
      return "a rule-tuning pack (calibration data plus rule candidates)";
    case "external_vendor":
      return "a vendor report (no training applies to third-party detectors)";
    case "ml_graph":
      return "graph training data";
    case "hybrid":
    case "unknown":
      return "training data and rule candidates";
    default:
      return "targeted training data";
  }
}

function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
