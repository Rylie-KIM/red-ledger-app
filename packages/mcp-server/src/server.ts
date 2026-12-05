// The RedMule MCP server: tool registration. Tool descriptions matter, the coding agent picks tools
// from them, so each says when to use it in one or two plain sentences.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { DETECTION_METHODS } from "@redmule/shared";
import { z } from "zod";
import { contextFromEnv, type ToolContext } from "./context";
import * as t from "./tools";

const method = z.enum(DETECTION_METHODS);
const ok = (obj: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(obj, null, 2) }] });
const fail = (e: unknown) => ({ isError: true, content: [{ type: "text" as const, text: e instanceof Error ? e.message : String(e) }] });
const wrap =
  <A>(fn: (c: ToolContext, a: A) => Promise<unknown>, c: ToolContext) =>
  async (a: A) => {
    try {
      return ok(await fn(c, a));
    } catch (e) {
      return fail(e);
    }
  };

export function createServer(ctx: ToolContext = contextFromEnv()) {
  const server = new McpServer({ name: "redmule", version: "0.1.0" });

  server.registerTool(
    "connect_detector",
    {
      description:
        "Start here for a new team. Returns RedMule's detector contract, adapter templates and a sample bundle so you can write a small adapter that makes the team's existing fraud detector (model, rules or service) fit RedMule's test inputs and outputs.",
      inputSchema: { private_mode: z.boolean().optional().describe("Also show what private mode (amounts hidden) looks like") },
    },
    wrap(t.connectDetector, ctx),
  );

  server.registerTool(
    "validate_harness",
    {
      description:
        "Check the adapter you wrote against the contract on a labelled sample, and record how the detector works (ML model, rules, hybrid, vendor). Saves the harness for exam and practice_eval. Returns fixes if anything is wrong.",
      inputSchema: {
        detector_cmd: z.string().optional().describe("Command run as `<detector_cmd> --in <dir> --out <file>`"),
        cwd: z.string().optional(),
        kind: z.enum(["command", "http", "predictions_file"]).optional().describe("http is a placeholder for hosted endpoints"),
        endpoint: z.string().optional(),
        auth_env: z.string().optional().describe("Env var name holding the endpoint token (never the token)"),
        predictions_path: z.string().optional(),
        schema_path: z.string().optional(),
        detection_method: method.optional().describe("What the detector actually is; decides the training RedMule gives back"),
        source_paths: z.array(z.string()).optional().describe("Detector source files, for profiling"),
        timeout_ms: z.number().int().optional(),
      },
    },
    wrap(t.validateHarnessTool, ctx),
  );

  server.registerTool(
    "configure_schema",
    {
      description:
        "Optional: propose a field mapping from a sample of the company's data so RedMule converts files to their format, then save it once the developer confirms. Use when an adapter would only be renaming columns.",
      inputSchema: {
        input_sample: z.string().optional().describe("CSV rows, a JSON event or a CREATE TABLE"),
        output_sample: z.string().optional().describe("Example of what the detector returns"),
        mapping: z.any().optional().describe("Confirmed mapping to validate and save"),
        save: z.boolean().optional(),
      },
    },
    wrap(t.configureSchema, ctx),
  );

  server.registerTool(
    "generate_training_data",
    {
      description:
        "Generate labelled fraud and honest training data on a local runtime. Pass focus_from_exam to weight it towards the fraud types an exam showed the detector misses; rule-based teams also get rule candidates.",
      inputSchema: {
        n_scenarios: z.number().int().min(2).max(5000).optional(),
        honest_ratio: z.number().min(0).max(1).optional(),
        patterns: z.record(z.string(), z.number()).optional(),
        focus_from_exam: z.string().optional(),
        difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
        private_mode: z.boolean().optional(),
        seed: z.number().int().optional(),
        out_dir: z.string().optional(),
        schema_path: z.string().optional(),
        suggest_rules: z.boolean().optional(),
        randomise: z.boolean().optional().describe("false = deliberately quirky data (overfit demo)"),
      },
    },
    wrap((c, a) => t.generateTrainingData(c, a as t.GenerateArgs), ctx),
  );

  server.registerTool(
    "practice_eval",
    {
      description: "Score the detector on a fresh, visible practice set with full per-scenario feedback (every miss and why). Use before spending an exam attempt.",
      inputSchema: {
        detector_cmd: z.string().optional(),
        predictions_path: z.string().optional(),
        private_mode: z.boolean().optional(),
        seed: z.number().int().optional(),
        difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
      },
    },
    wrap(t.practiceEval, ctx),
  );

  server.registerTool(
    "exam",
    {
      description:
        "Run the hidden exam on the remote server against the team's detector. Returns the RedMule Score, a per-fraud-type coverage map, plain-language findings, the training RedMule is providing for the gaps, and next_actions to carry out.",
      inputSchema: {
        detector_cmd: z.string().optional().describe("Defaults to the harness saved by validate_harness"),
        private_mode: z.boolean().optional(),
        mode: z.enum(["stream", "batch"]).optional(),
        auto_remediate: z.boolean().optional().describe("Generate the targeted training data right away (default true)"),
        detection_method: method.optional(),
      },
    },
    wrap(t.exam, ctx),
  );

  server.registerTool(
    "get_insights",
    {
      description: "Explain an exam: where it failed, which features carried signal, which of your features mislead, and what to change next.",
      inputSchema: { exam_id: z.string(), feature_importances_path: z.string().optional().describe("JSON { feature: importance }, e.g. SHAP") },
    },
    wrap(t.getInsights, ctx),
  );

  server.registerTool(
    "scan_detector",
    {
      description: "Scan detector source for hard-coded test artefacts (practice wallets, mints, amounts, scenario ids). Required for RedMule Verified.",
      inputSchema: { paths: z.array(z.string()) },
    },
    wrap(t.scanDetector, ctx),
  );

  server.registerTool(
    "visualise",
    {
      description: "Write a local page showing an exam's coverage map (scenario graph view is not built yet).",
      inputSchema: { exam_id: z.string().optional(), scenario_id: z.string().optional() },
    },
    wrap(t.visualise, ctx),
  );

  server.registerTool(
    "run_model_demo",
    {
      description: "Run the Model A (unrandomised) vs Model B (randomised) overfit demo from ringer.py and return results.json. Demo only; it doesn't test your detector.",
      inputSchema: { private_mode: z.boolean().optional(), demo_seed: z.number().int().optional() },
    },
    wrap(t.runModelDemo, ctx),
  );

  return server;
}
