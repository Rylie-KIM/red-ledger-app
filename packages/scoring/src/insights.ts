// Improvement insights (README 12.4). The exam is deleted after scoring, so feature separation is
// computed at report time and stored with the report (aggregate only, never per-wallet).

import { NUMERIC_FEATURE_COLUMNS, type Dataset, type Insights, type Remediation, type ScoreSummary } from "@redmule/shared";

export type FeatureSeparation = { feature: string; auc: number; separation: number };

/** Rank-based AUC of each numeric feature between attacker wallets and honest/victim wallets. */
export function featureSeparation(dataset: Pick<Dataset, "labels" | "walletFeatures">): FeatureSeparation[] {
  const label = new Map(dataset.labels.filter((l) => l.role !== "cashout").map((l) => [l.wallet, l.is_fraud]));
  const out: FeatureSeparation[] = [];
  for (const col of NUMERIC_FEATURE_COLUMNS) {
    const pts: { v: number; y: number }[] = [];
    for (const f of dataset.walletFeatures) {
      const y = label.get(f.wallet);
      const v = f[col];
      if (y === undefined || typeof v !== "number") continue;
      pts.push({ v, y });
    }
    const auc = rankAuc(pts);
    if (auc === null) continue;
    out.push({ feature: col, auc: r(auc), separation: r(Math.abs(auc - 0.5) * 2) });
  }
  return out.sort((a, b) => b.separation - a.separation);
}

function rankAuc(pts: { v: number; y: number }[]): number | null {
  const P = pts.filter((p) => p.y === 1).length;
  const N = pts.length - P;
  if (P === 0 || N === 0) return null;
  const sorted = [...pts].sort((a, b) => a.v - b.v);
  let rankSum = 0;
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j < sorted.length && sorted[j].v === sorted[i].v) j++;
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) if (sorted[k].y === 1) rankSum += avgRank;
    i = j;
  }
  return (rankSum - (P * (P + 1)) / 2) / (P * N);
}

export function buildInsights(
  examId: string,
  summary: ScoreSummary,
  remediation: Remediation,
  separation: FeatureSeparation[],
  importances?: Record<string, number>,
): Insights {
  const where: string[] = [];
  for (const row of summary.coverage.filter((c) => c.severity !== "strong")) {
    where.push(`${row.pattern}: ${Math.round(row.caught * 100)}% caught, ${Math.round(row.escaped_value_share * 100)}% of its value escaped`);
  }
  const speed = summary.breakdowns.by_cashout_speed;
  for (const [bucket, b] of Object.entries(speed)) {
    if (b.scenarios >= 3 && b.caught < 0.5) where.push(`cash-out ${bucket.replace(/_/g, " ")}: ${Math.round(b.caught * 100)}% caught`);
  }
  for (const [kyc, b] of Object.entries(summary.breakdowns.by_kyc_status)) {
    if (b.scenarios >= 3 && b.caught < 0.5) where.push(`attacks from ${kyc}-KYC wallets: ${Math.round(b.caught * 100)}% caught`);
  }

  let misleading: Insights["features_that_mislead"] = [];
  if (importances && Object.keys(importances).length) {
    const total = Object.values(importances).reduce((a, v) => a + Math.abs(v), 0) || 1;
    const sep = new Map(separation.map((s) => [s.feature, s.separation]));
    misleading = Object.entries(importances)
      .map(([feature, v]) => ({ feature, your_importance: r(Math.abs(v) / total), separation: sep.get(feature) ?? 0 }))
      .filter((m) => m.your_importance >= 0.15 && m.separation < 0.2)
      .sort((a, b) => b.your_importance - a.your_importance);
  }

  return {
    exam_id: examId,
    where_it_failed: where,
    features_that_work: separation.slice(0, 5).map(({ feature, separation }) => ({ feature, separation })),
    features_that_mislead: misleading,
    suggested_next_steps: remediation.next_actions.slice(0, 3).map((a) => a.title),
  };
}

function r(x: number): number {
  return Math.round(x * 1000) / 1000;
}
