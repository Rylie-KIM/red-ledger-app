import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const LOCAL = process.env.MCP_LOCAL === "1";
const env = { ...process.env };
if (LOCAL) env.REDMULE_API_URL = env.MCP_LOCAL_API_URL || "http://127.0.0.1:59999";

const transport = new StdioClientTransport({
  command: "node",
  args: [path.join(here, "dist", "index.js")],
  cwd: repoRoot,
  env,
  stderr: "inherit",
});
const client = new Client({ name: "redmule-test", version: "1.0.0" });
await client.connect(transport);

const session = [];
let failed = false;

const tools = await client.listTools();
const toolNames = tools.tools.map((t) => t.name);
console.log("listTools:", toolNames.join(", "));
session.push({ tool: "listTools", args: {}, mode: null, result: tools.tools.map((t) => ({ name: t.name, description: t.description })) });

async function call(name, args, { expectError = false, expectMode } = {}) {
  const t0 = Date.now();
  const res = await client.callTool({ name, arguments: args }, undefined, { timeout: 600_000 });
  const text = res.content?.[0]?.text ?? "";
  let result = text;
  let mode = null;
  try {
    result = JSON.parse(text);
    mode = result?.mode ?? null;
  } catch {
    /* error text */
  }
  const isError = !!res.isError;
  let pass = expectError ? isError : !isError && typeof result === "object";
  if (pass && expectMode && mode !== expectMode) pass = false;
  console.log(`\n=== ${name} ${JSON.stringify(args)} (${((Date.now() - t0) / 1000).toFixed(1)}s) isError=${isError} mode=${mode} ${pass ? "PASS" : "FAIL"}`);
  console.log(text.length > 2500 ? text.slice(0, 2500) + "\n...[truncated]" : text);
  if (!pass) failed = true;
  session.push({ tool: name, args, mode, isError, result });
  return { isError, result, text };
}

if (LOCAL) {
  await call("run_exam", { demo_seed: 42 }, { expectMode: "local-fallback" });
  await call("get_insights", {}, { expectMode: "local-fallback" });
  await call("generate_training_data", { n_scenarios: 10 }, { expectMode: "local-fallback" });
  await call("list_runs", {}, { expectError: true });
  await call("scan_detector", { paths: ["wallets.json"] }, { expectError: true });
  await call("scan_detector", { paths: ["../../etc/passwd"] }, { expectError: true });
} else {
  await call("list_runs", {}, { expectMode: "api" });
  const exam1 = await call("run_exam", { model_name: "starter-fanout-only" }, { expectMode: "api" });
  await call("get_insights", {}, { expectMode: "api" });
  const runId = exam1.result?.run_id;
  await call("generate_training_data", runId !== undefined ? { focus_from_exam: runId, n_scenarios: 60 } : { n_scenarios: 60 }, { expectMode: "api" });
  await call("train_model", { model_name: "starter-mcp-v2", base_model: "starter-fanout-only" }, { expectMode: "api" });
  await call("run_exam", { model_name: "starter-mcp-v2" }, { expectMode: "api" });
  await call("scan_detector", { paths: ["ringer.py"] }, { expectMode: "api" });
  // "from_wallet" is a transaction column, not a training-CSV field: the API answers 400 and we retry with "wallet".
  const m = await call("map_schema", { mapping: { sender_pubkey: "from_wallet" } }, { expectError: true });
  if (m.isError) await call("map_schema", { mapping: { sender_pubkey: "wallet" } }, { expectMode: "api" });
}

await client.close();
if (process.env.MCP_SESSION_OUT) {
  const out = path.resolve(process.cwd(), process.env.MCP_SESSION_OUT);
  await writeFile(out, JSON.stringify(session, null, 2) + "\n");
  console.log(`\nsession written to ${out}`);
}
console.log(failed ? "\nFAIL" : "\nPASS");
process.exit(failed ? 1 : 0);
