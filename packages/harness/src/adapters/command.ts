// Runs the team's detector (usually an adapter their coding agent wrote) as a command:
//   <detector_cmd> --in <input_dir> --out <predictions_file>      (README section 10)

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { DetectorInput, SchemaMapping } from "@redmule/shared";
import { writeDetectorInput } from "@redmule/generator";
import { normalisePredictions } from "../predictions";
import type { DetectorHarness, HarnessResult } from "./types";

export type CommandHarnessOptions = { detector_cmd: string; cwd?: string; timeout_ms?: number; schema?: SchemaMapping };

export class CommandHarness implements DetectorHarness {
  readonly kind = "command" as const;
  constructor(readonly opts: CommandHarnessOptions) {}

  describe(): string {
    return `command: ${this.opts.detector_cmd} --in <dir> --out <file>`;
  }

  async predict(input: DetectorInput, { workDir }: { workDir: string }): Promise<HarnessResult> {
    const inDir = join(workDir, "in");
    const outFile = join(workDir, "predictions.json");
    rmSync(workDir, { recursive: true, force: true });
    mkdirSync(workDir, { recursive: true });
    writeDetectorInput(inDir, input, this.opts.schema);

    const cmd = `${this.opts.detector_cmd} --in ${shq(inDir)} --out ${shq(outFile)}`;
    const started = Date.now();
    const { code, stderr, timedOut } = await run(cmd, this.opts.cwd, this.opts.timeout_ms ?? 60_000);
    const latency_ms = Date.now() - started;

    if (timedOut) return fail(`Detector timed out after ${this.opts.timeout_ms ?? 60_000} ms.`, latency_ms, stderr);
    if (code !== 0) return fail(`Detector exited with code ${code}.`, latency_ms, stderr);
    if (!existsSync(outFile)) return fail(`Detector exited 0 but wrote nothing to --out (${outFile}).`, latency_ms, stderr);

    const raw = readFileSync(outFile, "utf8");
    const norm = normalisePredictions(raw, this.opts.schema);
    return { predictions: norm.predictions, raw, latency_ms, errors: norm.errors, warnings: norm.warnings, stderr };
  }
}

function fail(msg: string, latency_ms: number, stderr: string): HarnessResult {
  return { predictions: [], raw: null, latency_ms, errors: [msg + (stderr ? ` stderr: ${stderr.slice(-2000)}` : "")], warnings: [], stderr };
}

function shq(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

function run(cmd: string, cwd: string | undefined, timeoutMs: number): Promise<{ code: number | null; stderr: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn("sh", ["-c", cmd], { cwd, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    let timedOut = false;
    child.stderr.on("data", (d) => (stderr += d.toString()));
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stderr, timedOut });
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: -1, stderr: String(e), timedOut });
    });
  });
}
