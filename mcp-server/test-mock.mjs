// Offline check of the v2 request bodies and report sanitising against a mock workspace API.
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const seen = [];
const srv = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const body = raw ? JSON.parse(raw) : null;
    seen.push({ method: req.method, url: req.url, body });
    let out = {};
    if (req.url === "/api/exam/run") {
      out = {
        run_id: 7, model_id: body.model_id ?? 3, model_name: "m", redmule_score: 71.2, runs: body.runs ?? 1,
        score_mean: 71.2, score_min: 65.0, score_max: 78.1, sub_scores: [65.0, 78.1], unknown_new_field: { x: 1 },
        time_to_detect: { median_seconds_before_cashout: 3600.0, caught_before_cashout_share: 0.5, wallet_ids: ["w1"] },
        coverage: [{ pattern: "structuring", caught: 0.4, caught_pct: 40.0, wallets: 12, wallet_list: ["w1"], labels: [1] }],
        hints: ["Weak on structuring (40% caught)"], predictions: [{ wallet: "w1", score: 0.9 }],
      };
    } else if (req.url === "/api/models/train") out = { model_id: 9, model_name: body.model_name, extra: true };
    else if (req.url === "/api/train/generate") out = { dataset_id: 4, rows: 100, wallets: 50 };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(out));
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const port = srv.address().port;
const client = new Client({ name: "mock", version: "1.0.0" });
await client.connect(
  new StdioClientTransport({
    command: "node",
    args: [path.join(here, "dist", "index.js")],
    env: { ...process.env, REDMULE_API_URL: `http://127.0.0.1:${port}` },
    stderr: "inherit",
  }),
);
const call = async (name, args) => JSON.parse((await client.callTool({ name, arguments: args })).content[0].text);
const fails = [];
const check = (cond, msg) => { if (!cond) fails.push(msg); };

const ex = await call("run_exam", { model_id: 3, runs: 2 });
check(seen.at(-1).body.model_id === 3 && seen.at(-1).body.runs === 2 && !("model_name" in seen.at(-1).body), "run_exam body");
check(ex.mode === "api" && ex.score_mean === 71.2 && ex.coverage[0].caught_pct === 40, "run_exam passthrough");
const txt = JSON.stringify(ex);
check(!/w1|labels|predictions|wallet_list|wallet_ids|unknown_new_field/.test(txt), "run_exam leaked per-wallet data: " + txt);
await call("run_exam", { model_name: "starter" });
check(seen.at(-1).body.model_name === "starter", "run_exam model_name");
const tr = await call("train_model", { model_name: "x", dataset_ids: [1, 2], base_model: "b" });
check(JSON.stringify(seen.at(-1).body.dataset_ids) === "[1,2]" && seen.at(-1).body.base_model === "b" && tr.model_id === 9, "train_model");
await call("generate_training_data", { patterns: ["structuring", "peel_chain"], n_scenarios: 10 });
check(seen.at(-1).body.patterns.structuring === 0.5 && seen.at(-1).body.patterns.peel_chain === 0.5, "patterns list");
await call("generate_training_data", { patterns: { structuring: 1 } });
check(seen.at(-1).body.patterns.structuring === 1, "patterns record");

await client.close();
srv.close();
console.log(fails.length ? `FAIL\n${fails.join("\n")}` : "PASS (mock v2)");
process.exit(fails.length ? 1 : 0);
