// validate_harness: run the agent-written adapter on a labelled sample, check it honours the detector
// contract, and profile what kind of detector sits behind it. Returns concrete fixes for the agent.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, isAbsolute, join, resolve } from "node:path";
import { FLAG_THRESHOLD, type DetectionMethod, type HarnessCheck, type HarnessConfig, type HarnessValidation } from "@redmule/shared";
import { scoreDataset } from "@redmule/scoring";
import { createHarness, HarnessNotConnectedError } from "./adapters";
import { profileDetector } from "./profile";
import { sampleDataset } from "./sample";

export type ValidateOptions = {
  config: HarnessConfig;
  workDir: string;
  declared?: DetectionMethod;
  /** Detector source files for static profiling. Default: discovered from detector_cmd. */
  sourcePaths?: string[];
  seed?: number;
};

const CODE_EXT = new Set([".py", ".ts", ".js", ".mjs", ".cjs", ".go", ".rs", ".java", ".kt", ".rb", ".yaml", ".yml", ".sql"]);

export async function validateHarness(opts: ValidateOptions): Promise<HarnessValidation> {
  const checks: HarnessCheck[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const fixes: string[] = [];
  const harness = createHarness(opts.config);
  const sample = sampleDataset(opts.seed ?? 7, false);

  let result;
  try {
    result = await harness.predict(sample, { workDir: join(opts.workDir, "validate-public") });
  } catch (e) {
    if (e instanceof HarnessNotConnectedError) {
      errors.push(e.message);
      fixes.push("Copy redmule_http_adapter.py from connect_detector, point it at your endpoint, and validate it as kind 'command'.");
      return finish();
    }
    throw e;
  }

  const runOk = result.errors.length === 0 || result.predictions.length > 0;
  checks.push({ name: "runs", ok: runOk && !result.errors.some((e) => /exited|timed out|wrote nothing/.test(e)), detail: result.errors[0] ?? `ran in ${result.latency_ms} ms` });
  errors.push(...result.errors);
  warnings.push(...result.warnings);
  for (const e of result.errors) fixes.push(fixFor(e));

  const inputWallets = new Set(sample.walletFeatures.map((f) => f.wallet));
  const known = result.predictions.filter((p) => inputWallets.has(p.wallet)).length;
  const scored = result.predictions.length;
  checks.push({ name: "output_valid", ok: result.errors.length === 0, detail: result.errors.length ? result.errors.join(" ") : `${scored} predictions parsed` });
  checks.push({ name: "lists_wallets", ok: scored > 0, detail: scored ? `${scored} wallets scored of ${inputWallets.size}` : "no wallets listed: everything counts as 0" });
  if (scored === 0 && result.errors.length === 0) {
    warnings.push("The adapter listed no wallets. Every wallet will count as 0 and every fraud will escape.");
    fixes.push("Make the adapter return a score for every wallet the detector evaluates (at least every wallet in wallet_features).");
  }
  const knownShare = scored ? known / scored : 1;
  checks.push({ name: "wallet_keys_match", ok: knownShare >= 0.95, detail: `${Math.round(knownShare * 100)}% of predicted wallets exist in the input` });
  if (knownShare < 0.95) {
    errors.push("Predictions use wallet keys that aren't in the input. You're probably emitting the wrong column (e.g. tx_id or an internal id).");
    fixes.push('Use the "wallet" column from wallet_features (or from_wallet / to_wallet) as the prediction key.');
  }

  const flagged = result.predictions.filter((p) => p.score >= FLAG_THRESHOLD).length;
  const flaggedShare = inputWallets.size ? flagged / inputWallets.size : 0;
  checks.push({ name: "not_flag_everything", ok: flaggedShare < 0.6, detail: `${Math.round(flaggedShare * 100)}% of wallets flagged` });
  if (flaggedShare >= 0.6) warnings.push("The adapter flags most wallets. Honest look-alike traffic makes that score badly; check the score mapping and threshold.");

  checks.push({ name: "latency", ok: result.latency_ms < 5000, detail: `${result.latency_ms} ms on ${sample.transactions.length} transactions` });
  if (result.latency_ms >= 5000) warnings.push("Slow on a small sample; exams call the adapter once per chunk on up to ~50k transactions.");

  // Private mode: amounts are null. The adapter must not crash.
  try {
    const priv = await harness.predict(sampleDataset(opts.seed ?? 7, true), { workDir: join(opts.workDir, "validate-private") });
    const ok = !priv.errors.some((e) => /exited|timed out|wrote nothing/.test(e));
    checks.push({ name: "private_mode_nulls", ok, detail: ok ? "handles null amounts" : priv.errors[0] });
    if (!ok) {
      errors.push("Adapter fails in private mode (amount and amount-derived features are null).");
      fixes.push("Handle nulls in amount, pass_through_ratio and share_from_no_kyc (e.g. fill with NaN / 0 or drop those features when manifest.private_mode is true).");
    }
  } catch {
    // HTTP placeholder already handled above.
  }

  const sampleScore = scored ? scoreDataset(sample, { mode: "batch", predictions: result.predictions }).score : null;
  return finish(result.predictions.map((p) => p.score), result.latency_ms, scored, inputWallets.size, sampleScore);

  function finish(scores: number[] = [], latency: number | null = null, nScored = 0, nInput = 0, sScore: number | null = null): HarnessValidation {
    const sources = loadSources(opts);
    const profile = profileDetector({ declared: opts.declared, sources, scores });
    if (!opts.declared) {
      warnings.push(
        `detection_method not declared; RedMule inferred "${profile.method}" (confidence ${profile.confidence}). Declare it so the training RedMule gives back fits your detector.`,
      );
    }
    warnings.push(...profile.conflicts);
    const ok = errors.length === 0 && checks.every((c) => c.ok || ["not_flag_everything", "latency"].includes(c.name));
    return {
      ok,
      checks,
      errors,
      warnings,
      latency_ms: latency,
      wallets_scored: nScored,
      wallets_in_input: nInput,
      distinct_scores: new Set(scores.map((s) => Math.round(s * 1e4))).size,
      profile,
      sample_score: sScore,
      fix_instructions: [...new Set(fixes)],
    };
  }
}

function fixFor(err: string): string {
  if (/exited with code/.test(err)) return "The adapter crashed. Run it by hand on the sample input dir and fix the stack trace (stderr is included above).";
  if (/wrote nothing/.test(err)) return "Write the predictions JSON to the path passed as --out.";
  if (/timed out/.test(err)) return "Speed up the adapter: load the model once per call, avoid per-row network calls, vectorise feature mapping.";
  if (/outside \[0, 1\]/.test(err)) return "Normalise scores into [0, 1] before writing.";
  if (/not valid JSON|JSON array/.test(err)) return 'Write a bare JSON array: [{"wallet": "...", "score": 0.93}].';
  return "See the error above.";
}

function loadSources(opts: ValidateOptions): { path: string; content: string }[] {
  const cwd = opts.config.kind === "command" ? (opts.config.cwd ?? process.cwd()) : process.cwd();
  let paths = opts.sourcePaths ?? [];
  if (!opts.sourcePaths && opts.config.kind === "command") {
    const tokens = opts.config.detector_cmd.split(/\s+/).filter((t) => CODE_EXT.has(extname(t)));
    const files = tokens.map((t) => (isAbsolute(t) ? t : resolve(cwd, t))).filter((p) => existsSync(p));
    const dirs = new Set(files.map((f) => dirname(f)));
    const siblings = [...dirs].flatMap((d) =>
      readdirSync(d)
        .map((n) => join(d, n))
        .filter((p) => CODE_EXT.has(extname(p)) && statSync(p).isFile()),
    );
    paths = [...new Set([...files, ...siblings])].slice(0, 40);
  }
  return paths
    .map((p) => (isAbsolute(p) ? p : resolve(cwd, p)))
    .filter((p) => existsSync(p) && statSync(p).size < 512_000)
    .map((p) => ({ path: p, content: readFileSync(p, "utf8") }));
}
