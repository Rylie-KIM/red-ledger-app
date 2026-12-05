// Detector profiling: is the company using an ML model, rules, both, or a third-party service?
//
// Three sources of evidence, strongest first:
//   declared  – the developer's coding agent has read the code and says what it is
//   static    – RedMule pattern-matches the detector source (imports, model files, rule files, vendor APIs)
//   behaviour – the shape of the scores (a handful of distinct values looks like rules; continuous looks like a model)
// The method decides which training RedMule hands back (see @redmule/scoring buildRemediation).

import type { DetectionMethod, DetectorProfile, ProfileEvidence } from "@redmule/shared";

type StaticSignal = { re: RegExp; suggests: DetectionMethod; weight: number; signal: string };

const STATIC_SIGNALS: StaticSignal[] = [
  { re: /\b(xgboost|xgb\.|lightgbm|lgb\.|catboost)\b/i, suggests: "ml_tabular", weight: 0.7, signal: "gradient-boosting library" },
  { re: /\b(sklearn|scikit-learn)\b/i, suggests: "ml_tabular", weight: 0.6, signal: "scikit-learn" },
  { re: /\b(torch|tensorflow|keras|onnxruntime|jax)\b/i, suggests: "ml_tabular", weight: 0.5, signal: "deep-learning runtime" },
  { re: /\b(predict_proba|\.predict\(|joblib\.load|pickle\.load|load_model|Booster\()/, suggests: "ml_tabular", weight: 0.5, signal: "loads or calls a trained model" },
  { re: /\.(pkl|joblib|onnx|pt|pth|h5|ubj|bst)\b/, suggests: "ml_tabular", weight: 0.4, signal: "model artefact file" },
  { re: /\b(torch_geometric|dgl|GCNConv|GATConv|SAGEConv|GraphSAGE|node2vec|stellargraph|HeteroData)\b/, suggests: "ml_graph", weight: 0.9, signal: "graph neural network library" },
  { re: /^\s*(rules|conditions)\s*:/m, suggests: "rules", weight: 0.6, signal: "rule definition file" },
  { re: /\b(json-?logic|drools|rule[_ ]?engine|ruleset|business rules)\b/i, suggests: "rules", weight: 0.6, signal: "rule engine" },
  { re: /\b(threshold|velocity|per_tx_cap|max_per_tx|daily_limit|limit_per)\w*/i, suggests: "rules", weight: 0.35, signal: "threshold / velocity limits" },
  {
    re: /\b(chainalysis|elliptic|trmlabs|trm labs|merkle ?science|scorechain|crystal ?blockchain|blockaid|hypernative|webacy|range\.org)\b/i,
    suggests: "external_vendor",
    weight: 0.8,
    signal: "third-party screening vendor",
  },
];

export type ProfileInput = {
  declared?: DetectionMethod;
  sources?: { path: string; content: string }[];
  scores?: number[];
};

export function profileDetector(input: ProfileInput): DetectorProfile {
  const evidence: ProfileEvidence[] = [];

  if (input.declared) {
    evidence.push({ source: "declared", signal: "declared by the developer's agent", suggests: input.declared, weight: 1.5 });
  }

  for (const src of input.sources ?? []) {
    for (const s of STATIC_SIGNALS) {
      if (s.re.test(src.content) && !evidence.some((e) => e.source === "static" && e.signal.startsWith(s.signal))) {
        evidence.push({ source: "static", signal: `${s.signal} (${src.path})`, suggests: s.suggests, weight: s.weight });
      }
    }
    const comparisons = (src.content.match(/(>=|<=|>|<)\s*\d+(\.\d+)?/g) ?? []).length;
    if (comparisons >= 6 && !evidence.some((e) => e.signal.startsWith("many hard-coded numeric comparisons"))) {
      evidence.push({ source: "static", signal: `many hard-coded numeric comparisons (${src.path})`, suggests: "rules", weight: 0.4 });
    }
  }

  const scores = input.scores ?? [];
  if (scores.length >= 20) {
    const distinct = new Set(scores.map((s) => Math.round(s * 1e4))).size;
    if (distinct <= 3) {
      evidence.push({ source: "behaviour", signal: `only ${distinct} distinct score values: looks like yes/no rules`, suggests: "rules", weight: 0.5 });
    } else if (distinct >= 20) {
      evidence.push({ source: "behaviour", signal: `${distinct} distinct, continuous scores: looks like a model`, suggests: "ml_tabular", weight: 0.35 });
    }
  }

  const totals = new Map<DetectionMethod, number>();
  for (const e of evidence.filter((e) => e.source !== "declared")) totals.set(e.suggests, (totals.get(e.suggests) ?? 0) + e.weight);
  // A graph model is still a model.
  if (totals.has("ml_graph")) totals.set("ml_tabular", Math.max(0, (totals.get("ml_tabular") ?? 0) - 0.5));
  const ml = Math.max(totals.get("ml_tabular") ?? 0, totals.get("ml_graph") ?? 0);
  const rules = totals.get("rules") ?? 0;

  let observed: DetectionMethod = "unknown";
  let observedStrength = 0;
  if (ml >= 0.6 && rules >= 0.6) {
    observed = "hybrid";
    observedStrength = ml + rules;
  } else {
    for (const [m, w] of totals) {
      if (w > observedStrength) {
        observed = m;
        observedStrength = w;
      }
    }
    if (observedStrength < 0.3) observed = "unknown";
  }
  const totalWeight = [...totals.values()].reduce((a, b) => a + b, 0);

  const conflicts: string[] = [];
  if (input.declared) {
    if (observed !== "unknown" && observed !== input.declared && !(input.declared === "hybrid" && (observed === "rules" || observed.startsWith("ml")))) {
      conflicts.push(`Declared "${input.declared}" but the code and scores look like "${observed}". Check the adapter calls the real detector.`);
    }
    return { method: input.declared, confidence: conflicts.length ? 0.7 : 0.95, declared: input.declared, evidence, conflicts };
  }

  const confidence = observed === "unknown" ? 0 : Math.min(0.9, (observedStrength / Math.max(totalWeight, 1e-9)) * Math.min(1, totalWeight / 1.2));
  return { method: observed, confidence: Math.round(confidence * 100) / 100, evidence, conflicts };
}
