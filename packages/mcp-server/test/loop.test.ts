// End to end: agent-written adapter → validate_harness → hidden streaming exam on a real exam server
// → coverage map + plain-language findings → targeted training data generated automatically.
import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../exam-server/src/app";
import { loadConfig } from "../../exam-server/src/config";
import type { ToolContext } from "../src/context";
import { ExamClient } from "../src/exam-client";
import * as tools from "../src/tools";

const detector = `node ${resolve(__dirname, "fixtures/routing-detector.mjs")}`;
let server: import("node:http").Server;
let ctx: ToolContext;

beforeAll(async () => {
  const config = { ...loadConfig({ REDMULE_API_KEY: "k", REDMULE_SECRET_SEED_KEY: "s" }), nChunks: 5, examScenarios: 40, examScale: 0.05, attemptsPerHour: 3 };
  server = createApp(config).app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const dir = mkdtempSync(join(tmpdir(), "redmule-"));
  ctx = { cwd: dir, stateDir: join(dir, ".redmule"), examUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, apiKey: "k", repoRoot: dir, scale: 0.1 };
});
afterAll(() => server.close());

describe("the core loop", () => {
  it("connect → validate → exam → coverage map → targeted training data", async () => {
    const spec = await tools.connectDetector(ctx, {});
    expect(spec.contract.command).toContain("--in");

    const v = await tools.validateHarnessTool(ctx, { detector_cmd: detector, detection_method: "ml_tabular" });
    expect(v.errors).toEqual([]);
    expect(v.ok).toBe(true);

    const res = await tools.exam(ctx, { mode: "stream" });
    expect(res.report.coverage.length).toBeGreaterThan(3);
    expect(res.report.remediation.training_plan.kind).toBe("labelled_dataset");
    expect(res.findings.some((f) => /You let through/.test(f))).toBe(true);
    expect(res.training_data?.focus_weights).toBeTruthy();
    expect(res.next_actions.some((a) => a.kind === "retrain")).toBe(true);
    // No per-wallet results in an exam report, ever.
    expect(JSON.stringify(res.report)).not.toMatch(/"wallet"/);
  });

  it("enforces anti-gaming rules on the exam server", async () => {
    const c = new ExamClient(ctx.examUrl, ctx.apiKey);
    const start = await c.start({ mode: "stream", private_mode: true });
    await expect(c.chunk(start.exam_id, 1)).rejects.toThrow(/409/); // no look-ahead
    const chunk0 = await c.chunk(start.exam_id, 0);
    expect(chunk0.transactions.every((t) => t.amount === null)).toBe(true); // private mode
    await c.predictions(start.exam_id, 0, []);
    await c.finish(start.exam_id);
    await expect(c.finish(start.exam_id)).rejects.toThrow(/404/); // single-use
    await c.start({ mode: "batch", private_mode: false }); // 3rd attempt this hour
    await expect(c.start({ mode: "batch", private_mode: false })).rejects.toThrow(/429/); // 4th refused
  });

  it("flags hard-coded practice artefacts", async () => {
    const c = new ExamClient(ctx.examUrl, ctx.apiKey);
    const findings = await c.scan([{ path: "d.py", content: 'if sid.startswith("scenario_"):\n  pass' }]);
    expect(findings[0]).toMatchObject({ path: "d.py", line: 1 });
  });
});
