// RedMule Score and coverage map (README section 12).
//
//   RedMule Score = 100 × (1 − E) × (1 − F)
//
// E: fraud value cashed out before any attacker wallet in its scenario was flagged ÷ total fraud value.
// F: honest and victim wallets flagged ÷ all honest and victim wallets (cash-out wallets excluded).
// Streaming mode: a scenario is caught only if flagged in a chunk that ends before its cash-out.

import {
  FLAG_THRESHOLD,
  MODIFIERS,
  PATTERN_LABELS,
  isFraudPattern,
  isHonestPattern,
  parseModifiers,
  type AnyPatternKey,
  type Breakdown,
  type CoverageRow,
  type Dataset,
  type ExamMode,
  type GapSeverity,
  type HonestFalseAlarmRow,
  type HonestPatternKey,
  type KycStatus,
  type MissedScenario,
  type PatternKey,
  type Prediction,
  type ScenarioRow,
  type ScoreSummary,
} from "@redmule/shared";

export type ChunkPredictions = { chunkEnd: number; predictions: Prediction[] };

export type ScoringInput =
  | { mode: "batch"; predictions: Prediction[] }
  | { mode: "stream"; timeline: ChunkPredictions[] };

export type ScenarioOutcome = {
  scenario: ScenarioRow;
  attackers: string[];
  caught: boolean;
  flaggedAt: number | null;
  secondsBeforeCashout: number | null;
  bestScore: number;
  kyc: KycStatus;
  cashoutSpeedS: number | null;
};

export type DetailedScore = ScoreSummary & {
  outcomes: ScenarioOutcome[];
  falseAlarmWallets: { wallet: string; pattern: AnyPatternKey; role: string; score: number }[];
};

export function severityFor(caught: number): GapSeverity {
  if (caught >= 0.85) return "strong";
  if (caught >= 0.6) return "ok";
  if (caught >= 0.35) return "weak";
  return "critical";
}

export function scoreDataset(dataset: Pick<Dataset, "labels" | "scenarios" | "walletFeatures">, input: ScoringInput): DetailedScore {
  // When was each wallet first flagged? Batch mode: -Infinity (timing doesn't matter).
  const firstFlag = new Map<string, number>();
  const bestScore = new Map<string, number>();
  const record = (p: Prediction, t: number) => {
    if (typeof p.wallet !== "string" || !Number.isFinite(p.score)) return;
    bestScore.set(p.wallet, Math.max(bestScore.get(p.wallet) ?? 0, p.score));
    if (p.score >= FLAG_THRESHOLD && !firstFlag.has(p.wallet)) firstFlag.set(p.wallet, t);
  };
  if (input.mode === "batch") for (const p of input.predictions) record(p, -Infinity);
  else for (const chunk of [...input.timeline].sort((a, b) => a.chunkEnd - b.chunkEnd)) for (const p of chunk.predictions) record(p, chunk.chunkEnd);

  const kyc = new Map(dataset.walletFeatures.map((f) => [f.wallet, f.kyc_status]));
  const toCashout = new Map(dataset.walletFeatures.map((f) => [f.wallet, f.seconds_to_cashout]));

  const attackersByScenario = new Map<string, string[]>();
  for (const l of dataset.labels) {
    if (l.is_fraud !== 1) continue;
    const list = attackersByScenario.get(l.scenario_id) ?? [];
    list.push(l.wallet);
    attackersByScenario.set(l.scenario_id, list);
  }
  const roleOf = new Map(dataset.labels.map((l) => [l.wallet, l.role]));

  const outcomes: ScenarioOutcome[] = [];
  for (const sc of dataset.scenarios) {
    if (!isFraudPattern(sc.pattern)) continue;
    const attackers = attackersByScenario.get(sc.scenario_id) ?? [];
    let flaggedAt: number | null = null;
    let best = 0;
    for (const w of attackers) {
      const t = firstFlag.get(w);
      if (t !== undefined && (flaggedAt === null || t < flaggedAt)) flaggedAt = t;
      best = Math.max(best, bestScore.get(w) ?? 0);
    }
    const caught =
      flaggedAt !== null && (input.mode === "batch" || sc.cashout_time === null || flaggedAt < sc.cashout_time);
    const primary = attackers.find((w) => roleOf.get(w) === "source") ?? attackers.find((w) => roleOf.get(w) !== "mule") ?? attackers[0];
    const speeds = attackers.map((w) => toCashout.get(w)).filter((v): v is number => typeof v === "number");
    outcomes.push({
      scenario: sc,
      attackers,
      caught,
      flaggedAt,
      secondsBeforeCashout:
        caught && input.mode === "stream" && sc.cashout_time !== null && flaggedAt !== null ? sc.cashout_time - flaggedAt : null,
      bestScore: best,
      kyc: (primary && kyc.get(primary)) || "none",
      cashoutSpeedS: speeds.length ? Math.min(...speeds) : null,
    });
  }

  // E: value-weighted escape rate.
  const totalValue = outcomes.reduce((a, o) => a + o.scenario.fraud_value, 0);
  const escapedValue = outcomes.filter((o) => !o.caught).reduce((a, o) => a + o.scenario.fraud_value, 0);
  const E = totalValue > 0 ? escapedValue / totalValue : 0;

  // F: honest + victim wallets flagged (cash-out services excluded).
  const falseAlarmWallets: DetailedScore["falseAlarmWallets"] = [];
  const honestByPattern = new Map<HonestPatternKey, { n: number; f: number }>();
  let innocents = 0;
  let innocentsFlagged = 0;
  let victims = 0;
  let victimsFlagged = 0;
  for (const l of dataset.labels) {
    if (l.is_fraud === 1 || l.role === "cashout") continue;
    innocents++;
    const flagged = firstFlag.has(l.wallet);
    if (flagged) {
      innocentsFlagged++;
      falseAlarmWallets.push({ wallet: l.wallet, pattern: l.pattern, role: l.role, score: bestScore.get(l.wallet) ?? 0 });
    }
    if (l.role === "victim") {
      victims++;
      if (flagged) victimsFlagged++;
    } else if (isHonestPattern(l.pattern)) {
      const agg = honestByPattern.get(l.pattern) ?? { n: 0, f: 0 };
      agg.n++;
      if (flagged) agg.f++;
      honestByPattern.set(l.pattern, agg);
    }
  }
  const F = innocents > 0 ? innocentsFlagged / innocents : 0;

  // Coverage map: one row per fraud type present.
  const byPattern = new Map<PatternKey, ScenarioOutcome[]>();
  for (const o of outcomes) {
    const p = o.scenario.pattern as PatternKey;
    byPattern.set(p, [...(byPattern.get(p) ?? []), o]);
  }
  const coverage: CoverageRow[] = [...byPattern.entries()]
    .map(([pattern, os]) => {
      const caught = os.filter((o) => o.caught).length / os.length;
      const value = os.reduce((a, o) => a + o.scenario.fraud_value, 0);
      const escaped = os.filter((o) => !o.caught).reduce((a, o) => a + o.scenario.fraud_value, 0);
      const lead = os.map((o) => o.secondsBeforeCashout).filter((v): v is number => v !== null);
      return {
        pattern,
        label: PATTERN_LABELS[pattern],
        scenarios: os.length,
        caught: round(caught),
        escaped_value_share: round(value > 0 ? escaped / value : 0),
        median_seconds_before_cashout: lead.length ? median(lead) : null,
        severity: severityFor(caught),
      };
    })
    .sort((a, b) => b.caught - a.caught);

  const false_alarms_by_honest_pattern: HonestFalseAlarmRow[] = [...honestByPattern.entries()]
    .map(([pattern, a]) => ({ pattern, wallets: a.n, flagged: round(a.n ? a.f / a.n : 0) }))
    .sort((a, b) => b.flagged - a.flagged);

  const breakdowns = {
    by_kyc_status: breakdown(outcomes, (o) => o.kyc),
    by_cashout_speed: breakdown(outcomes, (o) => speedBucket(o.cashoutSpeedS)),
    by_modifier: breakdownMulti(outcomes, (o) => {
      const mods = parseModifiers(o.scenario.modifiers);
      return mods.length ? mods : ["none"];
    }),
  };

  const summary: ScoreSummary = {
    score: round(100 * (1 - E) * (1 - F), 1),
    escape_rate: round(E),
    false_alarm_rate: round(F),
    coverage,
    false_alarms_by_honest_pattern,
    victims_flagged: round(victims ? victimsFlagged / victims : 0),
    breakdowns,
    hints: [],
  };
  summary.hints = buildHints(summary, outcomes);
  return { ...summary, outcomes, falseAlarmWallets };
}

export function missedScenarios(detail: DetailedScore, mode: ExamMode): MissedScenario[] {
  return detail.outcomes
    .filter((o) => !o.caught)
    .map((o) => ({
      scenario_id: o.scenario.scenario_id,
      pattern: o.scenario.pattern,
      attacker_wallets: o.attackers,
      best_score: round(o.bestScore),
      reason:
        o.flaggedAt === null
          ? `never flagged: highest score on any attacker wallet was ${round(o.bestScore)} (threshold ${FLAG_THRESHOLD})`
          : mode === "stream"
            ? `flagged ${Math.round((o.flaggedAt ?? 0) - (o.scenario.cashout_time ?? 0))} s after the money was already cashed out`
            : "flagged too late",
    }));
}

function buildHints(s: ScoreSummary, outcomes: ScenarioOutcome[]): string[] {
  const hints: string[] = [];
  for (const row of s.coverage) if (row.caught < 0.6) hints.push(`weak on ${row.pattern}`);
  const overall = outcomes.length ? outcomes.filter((o) => o.caught).length / outcomes.length : 1;
  for (const m of MODIFIERS) {
    const b = s.breakdowns.by_modifier[m];
    if (b && b.scenarios >= 3 && b.caught < overall - 0.15) hints.push(`${m} scenarios escape more often`);
  }
  const escapes = outcomes.filter((o) => !o.caught);
  const fast = escapes.filter((o) => o.cashoutSpeedS !== null && o.cashoutSpeedS <= 30).length;
  if (escapes.length >= 3 && fast / escapes.length >= 0.5) {
    hints.push(`${Math.round((100 * fast) / escapes.length)}% of escapes cashed out within 30 seconds`);
  }
  const noisy = s.false_alarms_by_honest_pattern.find((r) => r.flagged >= 0.1 && r.wallets >= 5);
  if (noisy) hints.push(`false alarms concentrated on ${noisy.pattern} (${Math.round(noisy.flagged * 100)}% of its wallets flagged)`);
  if (s.victims_flagged >= 0.1) hints.push(`victim wallets are being flagged (${Math.round(s.victims_flagged * 100)}%); flag the attacker, not the person who lost money`);
  return hints;
}

function breakdown(outcomes: ScenarioOutcome[], key: (o: ScenarioOutcome) => string): Breakdown {
  return breakdownMulti(outcomes, (o) => [key(o)]);
}

function breakdownMulti(outcomes: ScenarioOutcome[], keys: (o: ScenarioOutcome) => string[]): Breakdown {
  const agg: Record<string, { n: number; c: number }> = {};
  for (const o of outcomes) {
    for (const k of keys(o)) {
      agg[k] ??= { n: 0, c: 0 };
      agg[k].n++;
      if (o.caught) agg[k].c++;
    }
  }
  return Object.fromEntries(Object.entries(agg).map(([k, a]) => [k, { scenarios: a.n, caught: round(a.c / a.n) }]));
}

function speedBucket(s: number | null): string {
  if (s === null) return "unknown";
  if (s <= 30) return "under_30s";
  if (s <= 120) return "30s_to_2m";
  if (s <= 600) return "2m_to_10m";
  return "over_10m";
}

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function round(x: number, dp = 4): number {
  const f = 10 ** dp;
  return Math.round(x * f) / f;
}
