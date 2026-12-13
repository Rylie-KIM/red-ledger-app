// Where the MCP server keeps local state (.redmule/ in the developer's repo) and how it reaches the
// exam server. Handlers take a context so tests can point them at a temp dir and a local server.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { ExamReport, SavedHarness } from "@redmule/shared";

export type ToolContext = {
  cwd: string;
  stateDir: string;
  examUrl: string;
  apiKey: string;
  /** Repo root holding the team's ringer.py (for run_model_demo) */
  repoRoot: string;
  /** Wallet-count scale for locally generated data (keeps generation fast). */
  scale: number;
};

export function contextFromEnv(env: NodeJS.ProcessEnv = process.env): ToolContext {
  const cwd = process.cwd();
  return {
    cwd,
    stateDir: resolve(env.REDMULE_STATE_DIR ?? join(cwd, ".redmule")),
    examUrl: env.REDMULE_EXAM_URL ?? "https://redmule-exam.onrender.com",
    apiKey: env.REDMULE_API_KEY ?? "dev-key-change-me",
    repoRoot: resolve(env.REDMULE_REPO_ROOT ?? cwd),
    scale: Number(env.REDMULE_SCALE ?? 0.25),
  };
}

function writeJson(path: string, data: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2));
}

function readJson<T>(path: string): T | null {
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : null;
}

export const state = {
  harnessPath: (c: ToolContext) => join(c.stateDir, "harness.json"),
  saveHarness: (c: ToolContext, h: SavedHarness) => writeJson(join(c.stateDir, "harness.json"), h),
  loadHarness: (c: ToolContext) => readJson<SavedHarness>(join(c.stateDir, "harness.json")),
  saveReport: (c: ToolContext, r: ExamReport) => writeJson(join(c.stateDir, "exams", `${r.exam_id}.json`), r),
  loadReport: (c: ToolContext, id: string) => readJson<ExamReport>(join(c.stateDir, "exams", `${id}.json`)),
  savePracticeScore: (c: ToolContext, score: number) => writeJson(join(c.stateDir, "practice", "last.json"), { score, at: new Date().toISOString() }),
  loadPracticeScore: (c: ToolContext) => readJson<{ score: number }>(join(c.stateDir, "practice", "last.json"))?.score ?? null,
  schemaPath: (c: ToolContext) => join(c.cwd, "redmule.schema.json"),
};
