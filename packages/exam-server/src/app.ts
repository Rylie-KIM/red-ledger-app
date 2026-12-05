// Express app for the exam server (README 11.1) plus the schema-conversion and harness-spec API that
// lets every company test against the same canonical exam.

import express, { type NextFunction, type Request, type Response } from "express";
import { convertCompanyOutput, convertRecords, proposeSchemaMapping, validateSchemaMapping } from "@redmule/generator";
import { buildHarnessSpec } from "@redmule/harness";
import { buildInsights } from "@redmule/scoring";
import type { ExamStartRequest, SchemaMapping } from "@redmule/shared";
import type { ExamServerConfig } from "./config";
import { ExamService, HttpError } from "./exams";
import { postReportToN8n } from "./integrations";
import { normAmount, scanFiles } from "./scanner";

type AuthedRequest = Request & { apiKey: string };

export function createApp(config: ExamServerConfig) {
  const exams = new ExamService(config, (r) => void postReportToN8n(config.n8nWebhookUrl, r));
  const app = express();
  app.use(express.json({ limit: "50mb" }));

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  // Public: the detector contract and adapter instructions (no secrets in it).
  app.get("/harness/spec", (_req, res) => {
    res.json(buildHarnessSpec());
  });

  app.use((req: Request, _res: Response, next: NextFunction) => {
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? "");
    if (!m || !config.apiKeys.has(m[1].trim())) return next(new HttpError(401, "Missing or invalid API key (Authorization: Bearer <REDMULE_API_KEY>)."));
    (req as AuthedRequest).apiKey = m[1].trim();
    next();
  });

  const key = (req: Request) => (req as AuthedRequest).apiKey;
  const k = (req: Request) => Number(req.params.k);
  const id = (req: Request) => String(req.params.id);

  // ── Exam lifecycle ──
  app.post("/exam/start", (req, res) => {
    res.json(exams.start(key(req), (req.body ?? {}) as ExamStartRequest));
  });
  app.get("/exam/:id/chunk/:k", (req, res) => {
    res.json(exams.chunk(key(req), id(req), k(req)));
  });
  app.post("/exam/:id/predictions/:k", (req, res) => {
    exams.submitChunk(key(req), id(req), k(req), req.body);
    res.json({ ok: true });
  });
  app.post("/exam/:id/finish", (req, res) => {
    res.json(exams.finish(key(req), id(req)));
  });
  app.get("/exam/:id/data", (req, res) => {
    res.json(exams.data(key(req), id(req)));
  });
  app.post("/exam/:id/submit", (req, res) => {
    res.json(exams.submitBatch(key(req), id(req), req.body));
  });

  // ── Cheat scanner ──
  app.post("/scan", (req, res) => {
    const files = (req.body?.files ?? []) as { path: string; content: string }[];
    if (!Array.isArray(files)) throw new HttpError(400, 'Body must be { "files": [{ "path", "content" }] }.');
    const findings = scanFiles(files, exams.registry(key(req)));
    exams.setLastScan(key(req), findings);
    res.json(findings);
  });

  /** The MCP server registers practice artefacts here so the scanner can spot them in detector code. */
  app.post("/practice/register", (req, res) => {
    const reg = exams.registry(key(req));
    const b = req.body ?? {};
    for (const m of (b.mints ?? []).slice(0, 100)) reg.mints.add(String(m));
    for (const w of (b.wallets ?? []).slice(0, 5000)) reg.wallets.add(String(w));
    for (const a of (b.amounts ?? []).slice(0, 2000)) reg.amounts.add(normAmount(a));
    for (const t of (b.timestamps ?? []).slice(0, 2000)) reg.timestamps.add(String(t));
    for (const g of (b.genesis_hashes ?? []).slice(0, 10)) reg.genesisHashes.add(String(g));
    res.json({ ok: true, sizes: { mints: reg.mints.size, wallets: reg.wallets.size, amounts: reg.amounts.size } });
  });

  // ── Insights and history ──
  const insights = (req: Request, res: Response) => {
    const stored = exams.stored(key(req), id(req));
    const importances = (req.body?.feature_importances ?? undefined) as Record<string, number> | undefined;
    res.json(buildInsights(stored.report.exam_id, stored.report, stored.report.remediation, stored.separation, importances));
  };
  app.get("/insights/:id", insights);
  app.post("/insights/:id", insights);
  app.get("/history", (req, res) => {
    res.json(exams.historyFor(key(req)));
  });

  // ── Schema conversion API: same canonical exam, each company's own format ──
  app.post("/schema/propose", (req, res) => {
    res.json(proposeSchemaMapping(req.body?.input_sample, req.body?.output_sample));
  });
  app.post("/schema/validate", (req, res) => {
    const errors = validateSchemaMapping(req.body?.schema);
    res.json({ ok: errors.length === 0, errors });
  });
  app.post("/schema/convert/input", (req, res) => {
    const schema = req.body?.schema as SchemaMapping;
    const errors = validateSchemaMapping(schema);
    if (errors.length) throw new HttpError(400, errors.join("; "));
    res.json({
      transactions: convertRecords(req.body?.transactions ?? [], schema),
      wallet_features: convertRecords(req.body?.wallet_features ?? [], schema),
    });
  });
  app.post("/schema/convert/output", (req, res) => {
    const schema = req.body?.schema as SchemaMapping;
    const errors = validateSchemaMapping(schema);
    if (errors.length) throw new HttpError(400, errors.join("; "));
    res.json(convertCompanyOutput(req.body?.output, schema.output));
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...err.extra });
    console.error(err);
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  });

  return { app, exams };
}
