// MCP tool handlers. Kept separate from MCP registration so they can be tested directly.
//
// Design: RedMule doesn't try to understand every company's stack. The developer's coding agent (the
// MCP client) already has their codebase open, so RedMule gives it a precise contract
// (connect_detector), the agent writes the glue, RedMule checks it (validate_harness), runs the hidden
// exam, and every result comes back with `next_actions` the agent can carry out.

import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, isAbsolute, join, resolve } from "node:path";
import {
  executeDataset,
  generateDataset,
  proposeSchemaMapping,
  validateSchemaMapping,
  writeDataset,
  writeDetectorInput,
} from "@redmule/generator";
import { ADAPTER_TEMPLATES, buildHarnessSpec, createHarness, validateHarness, writeSampleBundle } from "@redmule/harness";
import { buildRemediation, computeFocusWeights, missedScenarios, scoreDataset, suggestRules } from "@redmule/scoring";
import {
  CORE_FRAUD_PATTERNS,
  isFraudPattern,
  type AgentAction,
  type DetectionMethod,
  type ExamMode,
  type ExamReport,
  type HarnessConfig,
  type PatternKey,
  type PracticeReport,
  type SchemaMapping,
} from "@redmule/shared";
import { state, type ToolContext } from "./context";
import { ExamClient } from "./exam-client";
import { runExam } from "./exam-runner";

const client = (c: ToolContext) => new ExamClient(c.examUrl, c.apiKey);

// ── connect_detector ──────────────────────────────────────────────────────────

export async function connectDetector(c: ToolContext, args: { private_mode?: boolean }) {
  const sampleDir = join(c.stateDir, "sample");
  const sample = writeSampleBundle(sampleDir, { privateMode: args.private_mode });
  const templatesDir = join(c.stateDir, "templates");
  mkdirSync(templatesDir, { recursive: true });
  for (const [name, content] of Object.entries(ADAPTER_TEMPLATES)) writeFileSync(join(templatesDir, name), content);
  const spec = buildHarnessSpec();
  const next_actions: AgentAction[] = [
    {
      step: 1,
      kind: "edit_detector",
      title: "Write a RedMule adapter for the team's detector",
      instructions: `Read the contract below, copy the closest template from ${templatesDir} into the repo, and wire it to the real detector. Don't modify the detector's logic, only translate inputs and outputs.`,
    },
    {
      step: 2,
      kind: "edit_detector",
      title: "Run the adapter on the sample bundle",
      instructions: `<detector_cmd> --in ${sample.input_dir} --out /tmp/redmule_preds.json  (labels for sanity-checking are in ${sample.labels_dir}; never train on them)`,
    },
    {
      step: 3,
      kind: "call_tool",
      title: "Validate the adapter and declare the detection method",
      instructions: "Call validate_harness with the command you ran and what the detector actually is (ml_tabular, ml_graph, rules, hybrid, external_vendor).",
      tool: "validate_harness",
      args: { detector_cmd: "<your adapter command>", detection_method: "<ml_tabular|ml_graph|rules|hybrid|external_vendor>" },
    },
  ];
  return { ...spec, sample_bundle: sample, templates_dir: templatesDir, next_actions };
}

// ── validate_harness ─────────────────────────────────────────────────────────

export async function validateHarnessTool(
  c: ToolContext,
  args: {
    detector_cmd?: string;
    cwd?: string;
    kind?: HarnessConfig["kind"];
    endpoint?: string;
    auth_env?: string;
    predictions_path?: string;
    schema_path?: string;
    detection_method?: DetectionMethod;
    source_paths?: string[];
    timeout_ms?: number;
  },
) {
  const config = harnessConfigFromArgs(c, args);
  const validation = await validateHarness({
    config,
    workDir: join(c.stateDir, "work"),
    declared: args.detection_method,
    sourcePaths: args.source_paths?.map((p) => (isAbsolute(p) ? p : resolve(c.cwd, p))),
  });
  if (validation.ok) {
    state.saveHarness(c, { version: 1, config, profile: validation.profile, validated_at: new Date().toISOString(), validation_ok: true });
  }
  const next_actions: AgentAction[] = validation.ok
    ? [
        { step: 1, kind: "call_tool", title: "Scan the detector for hard-coded test artefacts", instructions: "Required for RedMule Verified.", tool: "scan_detector", args: { paths: args.source_paths ?? ["<detector source dir>"] } },
        { step: 2, kind: "call_tool", title: "Run the hidden exam", instructions: "Uses the harness saved in .redmule/harness.json.", tool: "exam", args: { mode: "stream", private_mode: false } },
      ]
    : validation.fix_instructions.map((f, i) => ({ step: i + 1, kind: "edit_detector" as const, title: "Fix the adapter", instructions: f }));
  return { ...validation, saved: validation.ok ? state.harnessPath(c) : null, next_actions };
}

function harnessConfigFromArgs(
  c: ToolContext,
  args: { detector_cmd?: string; cwd?: string; kind?: HarnessConfig["kind"]; endpoint?: string; auth_env?: string; predictions_path?: string; schema_path?: string; timeout_ms?: number },
): HarnessConfig {
  const schema_path = args.schema_path ?? (existsSync(state.schemaPath(c)) ? state.schemaPath(c) : undefined);
  const kind = args.kind ?? (args.detector_cmd ? "command" : args.endpoint ? "http" : args.predictions_path ? "predictions_file" : undefined);
  if (kind === "command" && args.detector_cmd) return { kind, detector_cmd: args.detector_cmd, cwd: args.cwd ?? c.cwd, timeout_ms: args.timeout_ms, schema_path };
  if (kind === "http" && args.endpoint) return { kind, endpoint: args.endpoint, auth_env: args.auth_env, timeout_ms: args.timeout_ms, schema_path };
  if (kind === "predictions_file" && args.predictions_path) return { kind, predictions_path: resolve(c.cwd, args.predictions_path), schema_path };
  const saved = state.loadHarness(c);
  if (saved) return saved.config;
  throw new Error("No detector given and no saved harness. Call connect_detector, write an adapter, then validate_harness with detector_cmd.");
}

// ── configure_schema ─────────────────────────────────────────────────────────

export async function configureSchema(c: ToolContext, args: { input_sample?: string; output_sample?: string; mapping?: SchemaMapping; save?: boolean }) {
  if (args.mapping) {
    const errors = validateSchemaMapping(args.mapping);
    if (errors.length) return { ok: false, errors };
    if (args.save) writeFileSync(state.schemaPath(c), JSON.stringify(args.mapping, null, 2));
    return { ok: true, saved: args.save ? state.schemaPath(c) : null, note: "Every later dataset and exam input uses this mapping. Re-run configure_schema if your schema changes." };
  }
  if (!args.input_sample) throw new Error("Give input_sample (CSV, JSON or a table definition), or a full mapping to save.");
  const proposal = proposeSchemaMapping(args.input_sample, args.output_sample);
  return {
    ...proposal,
    next_actions: [
      {
        step: 1,
        kind: "inform_human",
        title: "Confirm the mapping with the developer",
        instructions: "Show the matched fields and the unsimulatable fields (filled with placeholders). Adjust anything wrong.",
      },
      { step: 2, kind: "call_tool", title: "Save the confirmed mapping", instructions: "Pass the confirmed mapping back with save: true.", tool: "configure_schema", args: { mapping: "<confirmed mapping>", save: true } },
    ] satisfies AgentAction[],
  };
}

// ── generate_training_data ───────────────────────────────────────────────────

export type GenerateArgs = {
  n_scenarios?: number;
  honest_ratio?: number;
  patterns?: Partial<Record<PatternKey, number>>;
  focus_from_exam?: string;
  difficulty?: 1 | 2 | 3;
  private_mode?: boolean;
  seed?: number;
  out_dir?: string;
  schema_path?: string;
  suggest_rules?: boolean;
  randomise?: boolean;
};

export async function generateTrainingData(c: ToolContext, args: GenerateArgs) {
  let focusWeights: Partial<Record<PatternKey, number>> | undefined;
  if (args.focus_from_exam) {
    const report = state.loadReport(c, args.focus_from_exam) ?? (await client(c).history().catch(() => [])).find((r) => r.exam_id === args.focus_from_exam);
    if (!report) throw new Error(`No report for exam ${args.focus_from_exam}. Run exam first (reports are saved in .redmule/exams/).`);
    focusWeights = computeFocusWeights(report.coverage);
  }
  const seed = args.seed ?? Math.floor(Math.random() * 2 ** 31);
  const outDir = resolve(c.cwd, args.out_dir ?? `data/redmule-train-${seed}`);
  const schemaPath = args.schema_path ?? (existsSync(state.schemaPath(c)) ? state.schemaPath(c) : undefined);
  const config = {
    seed,
    nScenarios: args.n_scenarios ?? 300,
    honestRatio: args.honest_ratio ?? 0.5,
    patterns: args.patterns,
    focusFromExam: args.focus_from_exam,
    difficulty: args.difficulty ?? 2,
    privateMode: args.private_mode ?? false,
    execute: "none" as const,
    outDir,
    schemaPath,
    randomise: args.randomise ?? true,
  };
  const dataset = generateDataset(config, { focusWeights, scale: c.scale, purpose: "training" });
  const exec = await executeDataset(dataset, config.execute);
  dataset.manifest.executed = exec.executed;
  dataset.manifest.execution_note = exec.note;
  const schema = schemaPath ? (JSON.parse(readFileSync(schemaPath, "utf8")) as SchemaMapping) : undefined;
  const written = writeDataset(outDir, dataset, { includeLabels: true, schema });

  // Tell the exam server what practice artefacts look like, so the cheat scanner can spot them.
  const fraudWallets = dataset.labels.filter((l) => l.is_fraud === 1).map((l) => l.wallet);
  await client(c)
    .registerPractice({
      mints: dataset.manifest.mints,
      wallets: fraudWallets.slice(0, 2000),
      amounts: dataset.transactions.slice(0, 500).map((t) => t.amount ?? 0).filter(Boolean),
      timestamps: dataset.transactions.slice(0, 500).map((t) => t.timestamp),
    })
    .catch(() => undefined);

  const saved = state.loadHarness(c);
  const method = saved?.profile.method ?? "unknown";
  const wantRules = args.suggest_rules ?? ["rules", "hybrid", "unknown", "external_vendor"].includes(method);
  const focusPatterns = (focusWeights
    ? (Object.entries(focusWeights) as [PatternKey, number][]).sort((a, b) => b[1] - a[1]).filter(([, w]) => w > 0.1).map(([p]) => p)
    : Object.keys(args.patterns ?? {}).length
      ? (Object.keys(args.patterns!) as PatternKey[])
      : [...CORE_FRAUD_PATTERNS]
  ).filter(isFraudPattern);
  const rule_suggestions = wantRules ? suggestRules(dataset, focusPatterns) : undefined;

  const byPattern: Record<string, number> = {};
  for (const s of dataset.scenarios) byPattern[s.pattern] = (byPattern[s.pattern] ?? 0) + 1;

  return {
    out_dir: outDir,
    files: written.files,
    seed,
    scenarios_by_pattern: byPattern,
    focus_weights: focusWeights ?? null,
    transactions: dataset.transactions.length,
    wallets: dataset.walletFeatures.length,
    fraud_wallets: fraudWallets.length,
    private_mode: config.privateMode,
    executed: exec.executed,
    execution_note: exec.note,
    company_format: schema ? schemaPath : null,
    rule_suggestions,
    next_actions: [
      method === "rules"
        ? { step: 1, kind: "edit_detector", title: "Apply rule candidates", instructions: "Add or tighten rules using rule_suggestions; check precision against your own alert budget." }
        : {
            step: 1,
            kind: "retrain",
            title: "Retrain on this data",
            instructions: `Join ${outDir}/wallet_features.csv with labels.csv on wallet, drop role = cashout, and mix with your existing training data.`,
          },
      { step: 2, kind: "call_tool", title: "Check on practice", instructions: "Score the retrained detector on a fresh practice set.", tool: "practice_eval", args: {} },
      { step: 3, kind: "call_tool", title: "Re-run the hidden exam", instructions: "Confirm the gaps closed.", tool: "exam", args: {} },
    ] satisfies AgentAction[],
  };
}

// ── practice_eval ────────────────────────────────────────────────────────────

export async function practiceEval(
  c: ToolContext,
  args: { detector_cmd?: string; predictions_path?: string; practice_dir?: string; private_mode?: boolean; seed?: number; difficulty?: 1 | 2 | 3 },
): Promise<PracticeReport & { practice_dir: string }> {
  const config = harnessConfigFromArgs(c, args);
  const seed = args.seed ?? Math.floor(Math.random() * 2 ** 31);
  const dataset = generateDataset(
    { seed, nScenarios: 60, honestRatio: 0.5, difficulty: args.difficulty ?? 2, privateMode: args.private_mode ?? false, execute: "none", outDir: "" },
    { scale: c.scale, purpose: "practice" },
  );
  const practiceDir = args.practice_dir ?? join(c.stateDir, "practice", `seed-${seed}`);
  writeDataset(practiceDir, dataset, { includeLabels: true });
  const harness = createHarness(config);
  const result = await harness.predict(dataset, { workDir: join(c.stateDir, "work", "practice") });
  if (result.errors.length && result.predictions.length === 0) throw new Error(`Detector failed on practice data: ${result.errors.join("; ")}`);

  const detail = scoreDataset(dataset, { mode: "batch", predictions: result.predictions });
  const { outcomes: _o, falseAlarmWallets, ...summary } = detail;
  state.savePracticeScore(c, summary.score);
  const remediation = buildRemediation(summary, {
    source: "practice",
    mode: "batch",
    private_mode: dataset.manifest.private_mode,
    profile: state.loadHarness(c)?.profile ?? null,
    dataset: practiceDir,
  });
  return {
    ...summary,
    dataset: practiceDir,
    practice_dir: practiceDir,
    missed: missedScenarios(detail, "batch"),
    false_alarm_wallets: falseAlarmWallets.slice(0, 200),
    remediation,
  };
}

// ── exam ─────────────────────────────────────────────────────────────────────

export async function exam(
  c: ToolContext,
  args: { detector_cmd?: string; private_mode?: boolean; mode?: ExamMode; auto_remediate?: boolean; detection_method?: DetectionMethod },
) {
  const config = harnessConfigFromArgs(c, args);
  const saved = state.loadHarness(c);
  let profile = saved?.profile;
  if (args.detection_method) profile = { method: args.detection_method, confidence: 0.95, declared: args.detection_method, evidence: [], conflicts: [] };
  if (!profile && !saved) {
    // Not validated yet: quick profile from behaviour only (the remediation will ask the agent to declare).
    profile = { method: "unknown", confidence: 0, evidence: [], conflicts: [] };
  }
  const harness = createHarness(config);
  const run = await runExam(client(c), harness, {
    mode: args.mode ?? "stream",
    privateMode: args.private_mode ?? false,
    profile,
    practiceScore: state.loadPracticeScore(c),
    workDir: join(c.stateDir, "work", "exam"),
  });
  const report: ExamReport = run.report;
  state.saveReport(c, report);

  // Close the loop straight away: generate the training the plan calls for (unless there is none).
  let training_data: Awaited<ReturnType<typeof generateTrainingData>> | null = null;
  const plan = report.remediation.training_plan;
  if ((args.auto_remediate ?? true) && plan.kind !== "none" && plan.generate_args) {
    training_data = await generateTrainingData(c, plan.generate_args as GenerateArgs);
  }

  return {
    headline: report.remediation.headline,
    findings: report.remediation.findings,
    report,
    training_data,
    harness_errors: run.harness_errors,
    detector_calls: run.detector_calls,
    next_actions: training_data
      ? report.remediation.next_actions.filter((a) => a.tool !== "generate_training_data").map((a, i) => ({ ...a, step: i + 1 }))
      : report.remediation.next_actions,
    note: training_data
      ? `Targeted training data is already generated in ${training_data.out_dir}; the generate step is done.`
      : plan.no_training_reason ?? null,
  };
}

// ── get_insights / scan_detector ─────────────────────────────────────────────

export async function getInsights(c: ToolContext, args: { exam_id: string; feature_importances_path?: string }) {
  const imp = args.feature_importances_path
    ? (JSON.parse(readFileSync(resolve(c.cwd, args.feature_importances_path), "utf8")) as Record<string, number>)
    : undefined;
  return client(c).insights(args.exam_id, imp);
}

const SCAN_EXT = new Set([".py", ".ts", ".js", ".mjs", ".cjs", ".go", ".rs", ".java", ".kt", ".rb", ".yaml", ".yml", ".json", ".sql", ".sh"]);

export async function scanDetector(c: ToolContext, args: { paths: string[] }) {
  const files: { path: string; content: string }[] = [];
  const walk = (p: string) => {
    if (!existsSync(p) || files.length > 500) return;
    const st = statSync(p);
    if (st.isDirectory()) {
      for (const n of readdirSync(p)) if (!["node_modules", ".git", "data", ".redmule", "__pycache__", "dist"].includes(n)) walk(join(p, n));
    } else if (SCAN_EXT.has(extname(p)) && st.size < 1_000_000) {
      files.push({ path: p, content: readFileSync(p, "utf8") });
    }
  };
  for (const p of args.paths) walk(resolve(c.cwd, p));
  const findings = await client(c).scan(files);
  return {
    files_scanned: files.length,
    findings,
    clean: findings.length === 0,
    next_actions: findings.length
      ? [{ step: 1, kind: "edit_detector", title: "Remove hard-coded test artefacts", instructions: "Detectors must generalise: remove every finding above, then scan again." }]
      : [{ step: 1, kind: "call_tool", title: "Run the hidden exam", instructions: "No findings.", tool: "exam", args: {} }],
  };
}

// ── visualise (placeholder) ──────────────────────────────────────────────────

export async function visualise(c: ToolContext, args: { exam_id?: string; scenario_id?: string }) {
  // TODO(workstream 5): the real graph view lives in demo-ui/. This writes a minimal local page.
  const dir = join(c.stateDir, "visualise");
  mkdirSync(dir, { recursive: true });
  if (args.exam_id) {
    const r = state.loadReport(c, args.exam_id);
    if (!r) throw new Error(`No saved report for ${args.exam_id}.`);
    const rows = r.coverage.map((x) => `<tr><td>${x.label}</td><td>${Math.round(x.caught * 100)}%</td><td>${x.severity}</td></tr>`).join("");
    const html = `<!doctype html><meta charset="utf-8"><title>RedMule ${r.exam_id}</title><style>body{font:14px system-ui;margin:2rem}td,th{padding:.3rem .8rem;border-bottom:1px solid #ddd}</style><h1>RedMule Score ${r.score}</h1><p>${r.remediation.headline}</p><table><tr><th>Fraud type</th><th>Caught</th><th>Severity</th></tr>${rows}</table><ul>${r.remediation.findings.map((f) => `<li>${f}</li>`).join("")}</ul>`;
    const path = join(dir, `${r.exam_id}.html`);
    writeFileSync(path, html);
    return { url: `file://${path}` };
  }
  return { url: null, note: "Scenario graph view is not built yet (demo-ui/ has the graph page). Pass exam_id for a coverage-map page." };
}

// ── run_model_demo (Hein's ringer.py Model A vs B) ───────────────────────────

export async function runModelDemo(c: ToolContext, args: { private_mode?: boolean; demo_seed?: number }) {
  const script = join(c.repoRoot, "ringer.py");
  if (!existsSync(script)) throw new Error(`ringer.py not found in ${c.repoRoot}. Set REDMULE_REPO_ROOT.`);
  const cliArgs = ["ringer.py", ...(args.private_mode === false ? ["--public"] : []), ...(args.demo_seed !== undefined ? ["--demo-seed", String(args.demo_seed)] : [])];
  await new Promise<void>((res, rej) =>
    execFile(process.env.REDMULE_PYTHON ?? "python3", cliArgs, { cwd: c.repoRoot, timeout: 300_000, maxBuffer: 10 * 1024 * 1024 }, (err, _o, stderr) =>
      err ? rej(new Error(`ringer.py failed: ${err.message}\n${String(stderr).slice(-2000)}`)) : res(),
    ),
  );
  const results = JSON.parse(readFileSync(join(c.repoRoot, "results.json"), "utf8"));
  return results;
}

/** Writes canonical detector input for a dataset dir (helper for agents testing adapters by hand). */
export function writeInputFor(dir: string, dataset: Parameters<typeof writeDetectorInput>[1]) {
  return writeDetectorInput(dir, dataset);
}
