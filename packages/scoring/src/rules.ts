// Rule candidates for rule-based detectors. Rules teams don't train weights, so RedMule mines simple,
// readable rules from a labelled calibration set and reports their precision and recall.
// Rough version: greedy decision-stump search, at most two conditions per rule.

import {
  NUMERIC_FEATURE_COLUMNS,
  type Dataset,
  type PatternKey,
  type RuleCondition,
  type RuleSuggestion,
  type WalletFeaturesRow,
} from "@redmule/shared";

type Cond = RuleCondition & { test: (f: WalletFeaturesRow) => boolean };

export function suggestRules(dataset: Pick<Dataset, "labels" | "walletFeatures">, focus: PatternKey[], opts: { beta?: number } = {}): RuleSuggestion[] {
  const beta = opts.beta ?? 0.5; // weight precision over recall: rules teams pay for false alarms
  const features = new Map(dataset.walletFeatures.map((f) => [f.wallet, f]));
  const negatives: WalletFeaturesRow[] = [];
  const positivesByPattern = new Map<string, WalletFeaturesRow[]>();
  for (const l of dataset.labels) {
    const f = features.get(l.wallet);
    if (!f || l.role === "cashout") continue;
    if (l.is_fraud === 1) positivesByPattern.set(l.pattern, [...(positivesByPattern.get(l.pattern) ?? []), f]);
    else negatives.push(f);
  }

  const out: RuleSuggestion[] = [];
  for (const pattern of focus) {
    const pos = positivesByPattern.get(pattern) ?? [];
    if (pos.length < 3) continue;
    const candidates = candidateConditions(pos);
    const evalRule = (conds: Cond[]) => {
      const tp = pos.filter((f) => conds.every((c) => c.test(f))).length;
      const fp = negatives.filter((f) => conds.every((c) => c.test(f))).length;
      const precision = tp + fp ? tp / (tp + fp) : 0;
      const recall = tp / pos.length;
      const b2 = beta * beta;
      const fbeta = precision + recall ? ((1 + b2) * precision * recall) / (b2 * precision + recall) : 0;
      return { precision, recall, fbeta };
    };

    let best: { conds: Cond[]; precision: number; recall: number; fbeta: number } | null = null;
    for (const c of candidates) {
      const r = evalRule([c]);
      if (!best || r.fbeta > best.fbeta) best = { conds: [c], ...r };
    }
    if (!best) continue;
    for (const c of candidates) {
      if (c.feature === best.conds[0].feature) continue;
      const r = evalRule([best.conds[0], c]);
      if (r.fbeta > best.fbeta + 0.02) best = { conds: [best.conds[0], c], ...r };
    }
    out.push({
      pattern,
      rule: best.conds.map(describe).join(" AND "),
      conditions: best.conds.map(({ feature, op, value }) => ({ feature, op, value })),
      precision: round(best.precision),
      recall: round(best.recall),
      note: "Measured on RedMule's calibration set, where fraud is far more common than in production. Expect lower precision live; tune against your own alert budget.",
    });
  }
  return out;
}

function candidateConditions(pos: WalletFeaturesRow[]): Cond[] {
  const conds: Cond[] = [];
  for (const col of NUMERIC_FEATURE_COLUMNS) {
    const vals = pos.map((f) => f[col]).filter((v): v is number => typeof v === "number").sort((a, b) => a - b);
    if (vals.length < 3) continue;
    for (const q of [0.5, 0.75, 0.9]) {
      const hi = vals[Math.min(vals.length - 1, Math.floor(q * vals.length))];
      const lo = vals[Math.max(0, Math.floor((1 - q) * vals.length))];
      conds.push({ feature: col, op: "<=", value: hi, test: (f) => typeof f[col] === "number" && (f[col] as number) <= hi });
      conds.push({ feature: col, op: ">=", value: lo, test: (f) => typeof f[col] === "number" && (f[col] as number) >= lo });
    }
  }
  conds.push({ feature: "cashout_type", op: "not_null", test: (f) => f.cashout_type !== null });
  conds.push({ feature: "kyc_status", op: "==", value: "none", test: (f) => f.kyc_status === "none" });
  return conds;
}

function describe(c: RuleCondition): string {
  if (c.op === "not_null") return `${c.feature} IS NOT NULL`;
  if (c.op === "is_null") return `${c.feature} IS NULL`;
  const v = typeof c.value === "number" ? Math.round(c.value * 1000) / 1000 : JSON.stringify(c.value);
  return `${c.feature} ${c.op} ${v}`;
}

function round(x: number): number {
  return Math.round(x * 1000) / 1000;
}
