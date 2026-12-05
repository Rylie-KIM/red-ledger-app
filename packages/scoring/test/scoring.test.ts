import { describe, expect, it } from "vitest";
import { generateDataset } from "@redmule/generator";
import type { DetectorProfile, Prediction } from "@redmule/shared";
import { buildRemediation, computeFocusWeights, scoreDataset, suggestRules } from "../src";

const ds = generateDataset({ seed: 5, nScenarios: 40, honestRatio: 0.5, difficulty: 1, privateMode: false, execute: "none", outDir: "" }, { scale: 0.2 });
const truth = new Map(ds.labels.map((l) => [l.wallet, l]));
const perfect: Prediction[] = ds.labels.map((l) => ({ wallet: l.wallet, score: l.is_fraud }));
const profile = (method: DetectorProfile["method"]): DetectorProfile => ({ method, confidence: 1, evidence: [], conflicts: [] });

describe("score", () => {
  it("a perfect detector scores 100", () => {
    expect(scoreDataset(ds, { mode: "batch", predictions: perfect }).score).toBe(100);
  });
  it("flagging everything or nothing collapses the score", () => {
    expect(scoreDataset(ds, { mode: "batch", predictions: ds.labels.map((l) => ({ wallet: l.wallet, score: 1 })) }).score).toBeLessThan(10);
    expect(scoreDataset(ds, { mode: "batch", predictions: [] }).score).toBe(0);
  });
  it("streaming only counts catches made before cash-out", () => {
    const late = scoreDataset(ds, { mode: "stream", timeline: [{ chunkEnd: Number.MAX_SAFE_INTEGER, predictions: perfect }] });
    expect(late.escape_rate).toBe(1);
  });
  it("builds a per-fraud-type coverage map", () => {
    const missNewSender = perfect.map((p) => (truth.get(p.wallet)?.pattern === "new_sender" ? { ...p, score: 0 } : p));
    const s = scoreDataset(ds, { mode: "batch", predictions: missNewSender });
    const row = s.coverage.find((c) => c.pattern === "new_sender")!;
    expect(row.caught).toBe(0);
    expect(row.severity).toBe("critical");
    expect(s.coverage.find((c) => c.pattern === "fan_out_fan_in")!.caught).toBe(1);
    expect(s.hints).toContain("weak on new_sender");
  });
});

describe("remediation", () => {
  const missNewSender = perfect.map((p) => (truth.get(p.wallet)?.pattern === "new_sender" ? { ...p, score: 0 } : p));
  const summary = scoreDataset(ds, { mode: "batch", predictions: missNewSender });
  const ctx = { source: "exam" as const, exam_id: "ex_test", mode: "batch" as const, private_mode: false };

  it("weights focus by miss rate with a 10% floor", () => {
    const w = computeFocusWeights(summary.coverage);
    expect(w.new_sender!).toBeGreaterThan(w.fan_out_fan_in!);
    expect(Math.min(...Object.values(w).map(Number))).toBeGreaterThan(0);
  });
  it("tells the team what got through in plain language", () => {
    const r = buildRemediation(summary, { ...ctx, profile: profile("ml_tabular") });
    expect(r.findings.join(" ")).toMatch(/You let through 100% of New-sender fraud/);
    expect(r.headline).toMatch(/Biggest gap: New-sender/);
  });
  it("gives ML teams a labelled dataset and retrain steps", () => {
    const r = buildRemediation(summary, { ...ctx, profile: profile("ml_tabular") });
    expect(r.training_plan.kind).toBe("labelled_dataset");
    expect(r.training_plan.generate_args).toMatchObject({ focus_from_exam: "ex_test" });
    expect(r.next_actions.map((a) => a.kind)).toContain("retrain");
  });
  it("gives rules teams a rule-tuning pack, graph teams an edge list, vendors no training", () => {
    expect(buildRemediation(summary, { ...ctx, profile: profile("rules") }).training_plan.kind).toBe("rule_tuning_pack");
    expect(buildRemediation(summary, { ...ctx, profile: profile("ml_graph") }).training_plan.kind).toBe("graph_dataset");
    const vendor = buildRemediation(summary, { ...ctx, profile: profile("external_vendor") });
    expect(vendor.training_plan.kind).toBe("none");
    expect(vendor.training_plan.no_training_reason).toBeTruthy();
  });
  it("asks an unknown detector to declare its method", () => {
    const r = buildRemediation(summary, { ...ctx, profile: null });
    expect(r.next_actions[0].kind).toBe("declare_method");
  });
  it("has nothing to train when every type is strong", () => {
    const r = buildRemediation(scoreDataset(ds, { mode: "batch", predictions: perfect }), { ...ctx, profile: profile("ml_tabular") });
    expect(r.training_plan.kind).toBe("none");
  });
  it("mines readable rule candidates", () => {
    const rules = suggestRules(ds, ["new_sender", "fan_out_fan_in"]);
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) expect(r.rule.length).toBeGreaterThan(3);
  });
});
