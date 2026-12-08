import { execFile } from "node:child_process";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PYTHON = process.env.REDMULE_PYTHON || "python3";
const RESULTS_PATH = path.join(REPO_ROOT, "results.json");
const API_URL = (process.env.REDMULE_API_URL || "http://localhost:8000").replace(/\/+$/, "");
const API_KEY = process.env.REDMULE_API_KEY || "ws_demo_keane_payments";
const EXAM_URL = (process.env.EXAM_SERVER_URL || "http://localhost:8001").replace(/\/+$/, "");
const EXAM_KEY = process.env.EXAM_DEMO_KEY || "rm_demo_keane_payments";
const TIMEOUT_MS = 300_000;
const API_TIMEOUT_MS = 180_000;
const MAX_BUFFER = 10 * 1024 * 1024;
const MAX_SCAN_BYTES = 2 * 1024 * 1024;

type Json = Record<string, unknown>;
type Mode = "api" | "local-fallback";

class Unreachable extends Error {}
class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly detail: unknown,
    where: string,
  ) {
    super(`${where} returned HTTP ${status}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
  }
}

async function httpJson(base: string, key: string, method: "GET" | "POST", route: string, body?: unknown): Promise<unknown> {
  const url = `${base}${route}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: { "X-API-Key": key, "X-RedMule-Client": "mcp", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch (err) {
    const cause = err instanceof Error ? ((err.cause as Error | undefined)?.message ?? err.message) : String(err);
    throw new Unreachable(`${method} ${url} unreachable: ${cause}`);
  }
  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* keep raw text */
  }
  if (!res.ok) {
    const detail = data && typeof data === "object" && "detail" in (data as Json) ? (data as Json).detail : data;
    throw new HttpError(res.status, detail, `${method} ${route}`);
  }
  return data;
}

const api = (method: "GET" | "POST", route: string, body?: unknown) => httpJson(API_URL, API_KEY, method, route, body);

function runRinger(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      PYTHON,
      ["ringer.py", ...args],
      { cwd: REPO_ROOT, timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER },
      (error, stdout, stderr) => {
        if (error) {
          const detail = String(stderr || stdout || "").trim().split("\n").slice(-20).join("\n");
          reject(new Error(`ringer.py ${args.join(" ")} failed: ${error.message}${detail ? `\n${detail}` : ""}`));
          return;
        }
        resolve(String(stdout));
      },
    );
  });
}

function ok(mode: Mode, obj: unknown) {
  const payload = obj && typeof obj === "object" && !Array.isArray(obj) ? { mode, ...(obj as Json) } : { mode, result: obj };
  return { content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }] };
}

function fail(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

async function withFallback(apiFn: () => Promise<unknown>, localFn?: () => Promise<unknown>) {
  try {
    return ok("api", await apiFn());
  } catch (err) {
    if (err instanceof Unreachable) {
      if (!localFn) return fail(`${err.message}. The RedMule API (${API_URL}) is required for this tool and has no local fallback.`);
      try {
        const local = (await localFn()) as Json;
        return ok("local-fallback", { api_error: err.message, ...local });
      } catch (localErr) {
        return fail(`${err.message}; local fallback also failed: ${localErr instanceof Error ? localErr.message : String(localErr)}`);
      }
    }
    return fail(err);
  }
}

async function readResults(): Promise<Json> {
  let raw: string;
  try {
    raw = await readFile(RESULTS_PATH, "utf8");
  } catch {
    throw new Error("results.json not found: run run_exam first");
  }
  return JSON.parse(raw) as Json;
}

function pick(src: Json, keys: string[]): Json {
  const out: Json = {};
  for (const k of keys) if (src[k] !== undefined) out[k] = src[k];
  return out;
}

const LOCAL_SUMMARY_KEYS = [
  "name",
  "practice",
  "exam",
  "exam_min",
  "exam_max",
  "exam_runs",
  "overfit_gap",
  "escape_rate",
  "false_alarm_rate",
  "hints",
  "coverage",
];
const LOCAL_INSIGHT_KEYS = ["hints", "coverage", "top_features"];
const EXAM_SUMMARY_KEYS = [
  "run_id",
  "model_id",
  "model_name",
  "redmule_score",
  "runs",
  "score_mean",
  "score_min",
  "score_max",
  "sub_scores",
  "time_to_detect",
  "practice",
  "overfit_gap",
  "escape_rate",
  "false_alarm_rate",
  "coverage",
  "hints",
  "attempts_left",
];

const isScalar = (v: unknown) => v === null || ["string", "number", "boolean"].includes(typeof v);

// Exam reports must stay aggregate: drop any nested arrays/objects (e.g. wallet lists) and label-like keys.
const BANNED_KEYS = new Set(["label", "labels", "is_fraud", "wallets_list", "predictions", "per_wallet", "scores"]);

function scalarsOnly(v: unknown): unknown {
  if (!v || typeof v !== "object" || Array.isArray(v)) return isScalar(v) ? v : undefined;
  const out: Json = {};
  for (const [k, val] of Object.entries(v as Json)) if (!BANNED_KEYS.has(k) && isScalar(val)) out[k] = val;
  return out;
}

function sanitizeExam(report: Json): Json {
  const out = pick(report, EXAM_SUMMARY_KEYS);
  if (Array.isArray(out.coverage)) out.coverage = out.coverage.map(scalarsOnly);
  if (Array.isArray(out.hints)) out.hints = out.hints.filter((h) => typeof h === "string");
  if (Array.isArray(out.sub_scores)) out.sub_scores = out.sub_scores.filter((x) => typeof x === "number");
  if (out.time_to_detect !== undefined) out.time_to_detect = scalarsOnly(out.time_to_detect);
  return out;
}

function normalisePatterns(patterns: Record<string, number> | string[] | undefined): Record<string, number> | undefined {
  if (!patterns) return undefined;
  if (!Array.isArray(patterns)) return patterns;
  const uniq = [...new Set(patterns)];
  if (uniq.length === 0) return undefined;
  return Object.fromEntries(uniq.map((p) => [p, 1 / uniq.length]));
}

function mapModels(results: Json, keys: string[]): Json {
  const models = (results.models ?? {}) as Record<string, Json>;
  const out: Json = {};
  for (const id of ["A", "B"]) if (models[id]) out[id] = pick(models[id], keys);
  return out;
}

const FORBIDDEN_NAMES = new Set(["wallets.json", ".env"]);

async function resolveRepoFile(p: string): Promise<string> {
  const abs = path.resolve(REPO_ROOT, p);
  const base = path.basename(abs);
  if (FORBIDDEN_NAMES.has(base) || base.startsWith(".env") || base.endsWith(".keypair.json")) {
    throw new Error(`refusing to read secret file: ${p}`);
  }
  const lexical = path.relative(REPO_ROOT, abs);
  if (lexical.startsWith("..") || path.isAbsolute(lexical)) throw new Error(`refusing path outside repository: ${p}`);
  const real = await realpath(abs).catch(() => {
    throw new Error(`file not found: ${p}`);
  });
  const root = await realpath(REPO_ROOT);
  const rel = path.relative(root, real);
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error(`refusing path outside repository: ${p}`);
  const realBase = path.basename(real);
  if (FORBIDDEN_NAMES.has(realBase) || realBase.startsWith(".env") || realBase.endsWith(".keypair.json")) {
    throw new Error(`refusing to read secret file: ${p}`);
  }
  return real;
}

const server = new McpServer({ name: "redmule", version: "2.0.0" });

server.registerTool(
  "generate_training_data",
  {
    description:
      "Generate a labelled synthetic fraud-ring training dataset in the workspace. Use before train_model, optionally targeting weak patterns with focus_from_exam (a run_id) or explicit pattern weights.",
    inputSchema: {
      n_scenarios: z.number().int().min(2).max(2000).default(120).describe("Number of scenarios to simulate"),
      private_mode: z.boolean().default(true).describe("Hide amounts (private mode); false = public"),
      randomised: z.boolean().default(true).describe("Randomise fraud patterns; false = fixed patterns"),
      patterns: z
        .union([z.record(z.string(), z.number().min(0)), z.array(z.string().min(1)).min(1)])
        .optional()
        .describe(
          'Pattern weights, e.g. {"fan_out_fan_in": 0.3, "peel_chain": 0.2, "structuring": 0.5}, or a list of pattern names for equal weights. Known patterns: fan_out_fan_in, peel_chain, structuring',
        ),
      focus_from_exam: z.number().int().optional().describe("run_id of an exam whose weak coverage should drive pattern weights"),
    },
  },
  async ({ n_scenarios, private_mode, randomised, patterns, focus_from_exam }) =>
    withFallback(
      () => {
        const body: Json = { n_scenarios, private_mode, randomised };
        const weights = normalisePatterns(patterns);
        if (weights) body.patterns = weights;
        if (focus_from_exam !== undefined) body.focus_from_exam = focus_from_exam;
        return api("POST", "/api/train/generate", body);
      },
      async () => {
        const args = ["--generate", "--n-scenarios", String(n_scenarios)];
        if (private_mode === false) args.push("--public");
        if (randomised === false) args.push("--unrandomised");
        const stdout = await runRinger(args);
        const lines = stdout.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
        const last = lines[lines.length - 1];
        if (!last) throw new Error("ringer.py produced no output");
        const out = JSON.parse(last) as Json;
        if (patterns || focus_from_exam !== undefined) {
          out.note = "patterns/focus_from_exam are ignored in local-fallback mode (ringer.py uses default pattern mix)";
        }
        return out;
      },
    ),
);

server.registerTool(
  "train_model",
  {
    description:
      "Train and save a named detector model in the workspace from generated datasets, optionally extending a base model's training data. Returns model_id. Use after generate_training_data and before run_exam.",
    inputSchema: {
      model_name: z.string().min(1).describe("Name to save the model under"),
      dataset_ids: z.array(z.number().int()).optional().describe("dataset_id values from generate_training_data to train on"),
      base_model: z.string().optional().describe("Existing model whose training files are included"),
      train_files: z.array(z.string()).optional().describe("Training CSV paths; default = latest generated dataset"),
      private_mode: z.boolean().default(true).describe("Hide amounts (private mode); false = public"),
    },
  },
  async ({ model_name, dataset_ids, base_model, train_files, private_mode }) =>
    withFallback(() => {
      const body: Json = { model_name, private_mode };
      if (dataset_ids && dataset_ids.length > 0) body.dataset_ids = dataset_ids;
      if (base_model) body.base_model = base_model;
      if (train_files) body.train_files = train_files;
      return api("POST", "/api/models/train", body);
    }),
);

server.registerTool(
  "run_exam",
  {
    description:
      "Score a saved model on a fresh secret exam from the exam server and return a summary (score, overfit gap, coverage, hints). Use to measure a detector after training; exams are rate limited.",
    inputSchema: {
      model_id: z.number().int().optional().describe("model_id of the saved model to examine (takes precedence over model_name)"),
      model_name: z.string().optional().describe('Saved model name to examine (default "B-randomised" when no model_id)'),
      runs: z.number().int().min(1).max(5).optional().describe("Number of independent hidden sub-exams (1..5); score is their mean"),
      private_mode: z.boolean().default(true).describe("Hide amounts (private mode); false = public"),
      demo_seed: z
        .number()
        .int()
        .optional()
        .describe("Local-fallback only: fixed seed for reproducible demos; ignored by the API exam server"),
    },
  },
  async ({ model_id, model_name, runs, private_mode, demo_seed }) =>
    withFallback(
      async () => {
        const body: Json = { private_mode };
        if (model_id !== undefined) body.model_id = model_id;
        else body.model_name = model_name ?? "B-randomised";
        if (runs !== undefined) body.runs = runs;
        const out = sanitizeExam((await api("POST", "/api/exam/run", body)) as Json);
        if (demo_seed !== undefined) out.note = "demo_seed ignored: the API exam server always uses fresh secret seeds";
        return out;
      },
      async () => {
        const args = private_mode === false ? ["--public"] : [];
        if (demo_seed !== undefined) args.push("--demo-seed", String(demo_seed));
        await runRinger(args);
        const results = await readResults();
        const summary: Json = {
          note: `local fallback trains and examines ringer.py models A and B; ${model_id !== undefined ? `model_id ${model_id}` : `model_name "${model_name ?? "B-randomised"}"`}${runs !== undefined ? " and runs" : ""} not used`,
          private_mode: results.private_mode ?? private_mode,
        };
        if (results.demo_seed !== undefined) summary.demo_seed = results.demo_seed;
        if (results.n_exams !== undefined) summary.n_exams = results.n_exams;
        summary.models = mapModels(results, LOCAL_SUMMARY_KEYS);
        return summary;
      },
    ),
);

server.registerTool(
  "get_insights",
  {
    description:
      "Return hints, pattern coverage and suggested focus weights from the latest exam run. Use to understand why a detector misses fraud without rerunning an exam.",
    inputSchema: {},
  },
  async () =>
    withFallback(
      async () => {
        const res = (await api("GET", "/api/insights/latest")) as Json;
        if (res && Array.isArray(res.coverage)) res.coverage = res.coverage.map(scalarsOnly);
        return res;
      },
      async () => {
        const results = await readResults();
        return { source: "results.json", models: mapModels(results, LOCAL_INSIGHT_KEYS) };
      },
    ),
);

server.registerTool(
  "list_runs",
  {
    description: "List previous exam runs with their scores and overfit gaps. Use to compare models or find a run_id for focus_from_exam.",
    inputSchema: {},
  },
  async () => withFallback(async () => ({ runs: await api("GET", "/api/runs") })),
);

server.registerTool(
  "scan_detector",
  {
    description:
      "Scan detector source files for leakage or cheating (hard-coded wallet ids, labels, seeds, magic thresholds) using the exam server. Use before submitting a detector; paths are relative to the repository root.",
    inputSchema: {
      paths: z.array(z.string().min(1)).min(1).max(50).describe("File paths relative to the repository root"),
    },
  },
  async ({ paths }) => {
    try {
      const files: { path: string; content: string }[] = [];
      for (const p of paths) {
        const real = await resolveRepoFile(p);
        const content = await readFile(real, "utf8");
        if (content.length > MAX_SCAN_BYTES) throw new Error(`file too large to scan: ${p}`);
        files.push({ path: path.relative(REPO_ROOT, real), content });
      }
      const res = await httpJson(EXAM_URL, EXAM_KEY, "POST", "/scan", { files });
      return ok("api", { scanned: files.map((f) => f.path), ...(res as Json) });
    } catch (err) {
      if (err instanceof Unreachable) return fail(`${err.message}. scan_detector needs the exam server (${EXAM_URL}); no local fallback.`);
      return fail(err);
    }
  },
);

server.registerTool(
  "map_schema",
  {
    description:
      "Save a mapping from your team's column names to RedMule training fields so generated datasets are also exported in your schema. Use once before generating data for your own pipeline.",
    inputSchema: {
      mapping: z.record(z.string(), z.string()).describe('{"their_column": "redmule_field"}'),
    },
  },
  async ({ mapping }) => withFallback(() => api("POST", "/api/schema/map", { mapping })),
);

await server.connect(new StdioServerTransport());
