# RedMule: using it from Claude Code and testing your own detector

Two ways to drive RedMule from a coding agent.

[Back to the README](../README.md)

## Use it from Claude Code

```bash
make dev
claude mcp add redmule -- node mcp-server/dist/index.js
```

**Tools:** `generate_training_data` · `train_model` · `run_exam` · `get_insights` · `list_runs` · `scan_detector` · `map_schema`

Then just ask:

> "Run the RedMule hidden exam on starter-fanout-only" → "What's our weakest fraud pattern?" → "Generate training data focused on that exam and retrain as starter-v2" → "Run the exam again"

A real captured session is in [`demo-ui/mcp_session.json`](../demo-ui/mcp_session.json):

| Step | Tool call | Real result |
| --- | --- | --- |
| 1 | `run_exam {"model_name": "starter-fanout-only"}` | score 23.8 · practice 99.9 · peel chains caught **0%** |
| 2 | `get_insights {}` | "Weak on peel_chain (0% caught): generate targeted training data" |
| 3 | `generate_training_data {"focus_from_exam": 1, "n_scenarios": 60}` | 5,889 wallets, weighted peel chain 0.91 / fan-out 0.09 |
| 4 | `train_model {"model_name": "starter-mcp-v2", "base_model": "starter-fanout-only"}` | practice 99.8 on 23,686 rows |
| 5 | `run_exam {"model_name": "starter-mcp-v2"}` | score **92.8** · peel chains caught **100%** |
| 6 | `scan_detector {"paths": ["ringer.py"]}` | flags `is_fraud`, `scenario_id` and `demo_seed` references, with line numbers |
| 7 | `map_schema {"mapping": {"sender_pubkey": "wallet"}}` | saved; an unknown field returns 400 with the valid list |

`run_exam` never returns labels or per-wallet exam results. If the API is down, three tools fall back to the local `ringer.py`, and each result says which mode was used.

## Test *your own* detector: `redmule-mcp` (TypeScript, `packages/`)

The setup above grades RedMule's own Model A/B. The `packages/` workspace grades **a team's own detector**, whatever it is. It runs the hidden exam on a remote server and hands back training suited to how that detector works. Install it from npm (once published):

```bash
claude mcp add redmule -e REDMULE_API_KEY=<key> -- npx -y redmule-mcp   # exam server: https://redmule-exam.onrender.com
```

**The team's coding agent does the integration.** RedMule gives the agent a precise contract and lets it write the glue:

1. `connect_detector` returns the detector contract, column docs, adapter templates (Python, Node, HTTP wrapper) and a labelled sample bundle.
2. The agent writes a small adapter: `<detector_cmd> --in <dir> --out <file>` writes `[{ "wallet", "score" }]` from the team's real detector.
3. `validate_harness` checks the adapter against the contract. It also profiles **how the detector works** (`ml_tabular`, `ml_graph`, `rules`, `hybrid`, `external_vendor`) and returns concrete fixes.
4. `exam` runs a fresh hidden **streaming** exam: a fraud scenario only counts as caught if it is flagged before its cash-out. The report gives the RedMule Score, a coverage map per fraud type, plain-language findings ("you let through 78% of new-sender fraud") and a training plan. Its `next_actions` are steps the agent can carry out.

**The training it hands back depends on the detection method:**

| Method | What RedMule hands back |
| --- | --- |
| `ml_tabular` | Labelled features + labels weighted towards the missed fraud types (`focus_from_exam`), plus retrain steps |
| `ml_graph` | The same scenarios as an edge list with node labels |
| `rules` | A calibration set plus mined rule candidates with measured precision and recall |
| `hybrid` / `unknown` | Both |
| `external_vendor`, or every type ≥ 85% caught | No training: a report for the vendor or a regression exam |

| Package | What it does |
| --- | --- |
| `packages/generator` | Seeded generator: 7 fraud patterns (fan-out/fan-in, multi-layer, peel chain, round trip, new sender, address poisoning, post-drain dispersal), 7 honest look-alikes, modifiers, private mode, company schema conversion, mainnet lock |
| `packages/scoring` | Scenario-level, value-weighted RedMule Score, streaming "caught before cash-out", remediation by detection method, rule mining |
| `packages/harness` | Contract, adapter templates, detector profiling, `validate_harness` (HTTP harness is a placeholder) |
| `packages/exam-server` | Express exam server: server-only seeds and ranges, chunked streaming with look-ahead lock, 3 attempts/hour, single-use exams, aggregate-only reports, cheat scanner, `/schema/*` conversion |
| `packages/mcp-server` | 10 tools: `connect_detector`, `validate_harness`, `configure_schema`, `generate_training_data`, `practice_eval`, `exam`, `get_insights`, `scan_detector`, `visualise`, `run_model_demo` |

```bash
pnpm install && pnpm test     # 31 tests, incl. the mainnet lock and an end-to-end exam loop
pnpm exam-server              # TS exam server on :8787 (the Python one above uses :8001)
pnpm build                    # bundles packages/mcp-server/dist/index.js
```

**Going live:** see [DEPLOY.md](../DEPLOY.md). Live site: https://redmule.euanb08.workers.dev. The guide covers the website on Cloudflare, the exam server on Render ([one-click deploy](https://render.com/deploy?repo=https://github.com/Rylie-KIM/red-ledger-app)) and `redmule-mcp` on npm plus the MCP registry (`io.github.Rylie-KIM/redmule`). `mcp-server/` (top level) and `redmule-mcp` both register as `redmule`, so add only one.

