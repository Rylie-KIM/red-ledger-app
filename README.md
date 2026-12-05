<div align="center">

# RedMule

### The fraud exam your AI can't cram for.

**Solana — Money That Moves** · built in one day

<p>
  <img alt="Solana devnet" src="https://img.shields.io/badge/Solana-devnet%20proof-9945FF?style=flat-square&logo=solana&logoColor=white">
  <img alt="Private mode" src="https://img.shields.io/badge/Privacy%20Rings-private%20mode%20on-14F195?style=flat-square">
  <img alt="Python" src="https://img.shields.io/badge/Python-3.11-3776AB?style=flat-square&logo=python&logoColor=white">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-exam%20server%20%2B%20API-009688?style=flat-square&logo=fastapi&logoColor=white">
  <img alt="MCP" src="https://img.shields.io/badge/MCP-7%20tools-FF4D6D?style=flat-square">
  <img alt="Tests" src="https://img.shields.io/badge/tests-36%20passing-14F195?style=flat-square">
</p>

[Demo video](#demo) · [Results](#the-result-in-one-table) · [Devnet proof](#real-solana-devnet-run) · [Run it](#run-it-in-two-commands) · [Claude Code](#use-it-from-claude-code) · [What's not built](#what-is-mocked-or-not-built-yet)

<br>

<img src="docs/images/hero.jpg" alt="RedMule landing page: a 3D graph of the real Solana devnet laundering run, one source fanning out to 12 mule wallets and back into one collector, every wallet flagged red by the model" width="100%">

<sub>The landing page. The 3D graph is the <b>real devnet run</b>: 1 source → 12 mules → 1 collector. Red means flagged by Model B.</sub>

</div>

---

> **Our fraud model scored 100.0 on practice. On a hidden exam it had never seen, it scored 2.1.**
>
> RedMule is the hidden exam. It generates labelled Solana laundering traffic, grades a fraud detector on fresh exams that a coding agent can't read, shows exactly which fraud patterns slip through, and generates the training data that closes the gap.

## Why this matters now

- **There is no labelled fraud data on Solana.** Real laundering is rare, gets confirmed months later and can't be shared. ML fraud models have nothing to learn from.
- **Privacy Rings hide amounts.** Helius Privacy Rings went live on mainnet on 10 Nov 2026 and hide transfer amounts. Fraud rules built on amounts now see nothing.
- **AI agents write the fraud models, and they cram.** A coding agent optimises for the tests it can see. Give it a visible test set and it learns the test set, not fraud.

So teams are shipping detectors that look perfect and catch almost nothing. RedMule makes that visible before an attacker does.

## The result in one table

<img src="docs/images/flip.jpg" alt="The flip: Model A scores 2.1 on the hidden exam and lets $7,933,316 of synthetic fraud value escape; Model B scores 92.4" width="100%">

Each model sits the same **5 hidden exams**, each generated from its own secret seed. Private mode is on, so the detector never sees amounts.

| | Practice | Hidden exam<br>(mean of 5) | Range | Overfit gap | Fraud value escaped |
| --- | ---: | ---: | ---: | ---: | ---: |
| **Model A**: trained on unrandomised data | 100.0 | **2.1** | 0.6–4.2 | 97.9 pts | 97.9% |
| **Model B**: trained on randomised data | 99.8 | **92.4** | 86.4–97.6 | 7.4 pts | 7.3% |

<sub>Reproduce with `python ringer.py --demo-seed 42`. Default runs use fresh secret seeds, so the numbers move a little each run. Escape is value-weighted.</sub>

**Why Model A fails.** 98.5% of its feature weight sits on `age_seconds`. It learnt our simulator's fixed timing, not laundering. It is perfect on practice data drawn from the same simulator, and blind on anything else.

**Why Model B holds up.** It was trained with domain randomisation, so it relies on network shape instead: `median_hop_gap_s` (0.44) and `shared_funder_count` (0.34). These survive hidden amounts.

**Coverage by fraud pattern** (pooled over the 5 exams):

| Pattern | Model A caught | Model B caught | Model B value escaped |
| --- | ---: | ---: | ---: |
| Fan-out / fan-in (source → N mules → collector) | 9.3% | 89.6% | 23.7% |
| Peel chain (5–15 hops, peeling off at each hop) | 0.1% | 100% | 0% |

<table>
<tr>
<td width="50%"><img src="docs/images/metrics-model-b.jpg" alt="Developer metrics for Model B on the last hidden exam: precision 99.6%, recall 96.7%, F1 0.981, confusion matrix 2,863 TP, 12 FP, 99 FN, 4,135 TN"></td>
<td width="50%"><img src="docs/images/insights.jpg" alt="Insights generated from where the models failed on the exam, such as Weak on peel_chain: generate targeted training data"></td>
</tr>
<tr>
<td><sub><b>For the engineers.</b> Model B on the last hidden exam: precision 99.6%, recall 96.7%, F1 0.981. TP 2,863 · FP 12 · FN 99 · TN 4,135.</sub></td>
<td><sub><b>What to fix next.</b> Hints come from where each model actually failed on the exam, not from a template.</sub></td>
</tr>
</table>

Model B's weak spot is fan-out / fan-in: it catches 90% of those wallets, yet 24% of the fraud *value* still escapes. That's the gap RedMule tells you to train on next. Its 100% on peel chains is not evidence of generalisation, because peel chains were in its training data.

## The loop that fixes it

The score is only half the product. Finding the gap and closing it is the other half:

```
 run hidden exam  →  coverage shows the weakest pattern  →  generate data weighted towards it  →  retrain  →  fresh hidden exam
```

<img src="docs/images/dashboard.jpg" alt="The RedMule developer dashboard after one loop: run 1 scored 26.6, run 2 after targeted data and retraining scored 88.6, with peel chains now 100% caught" width="100%">

<sub>The live dashboard after one loop in a fresh workspace: the starter model scored <b>26.6</b>; after <b>Generate targeted data → Retrain → Run hidden exam</b> it scored <b>88.6</b>. These are real numbers from a headless click-through of the three buttons.</sub>

Real numbers from one live run through the backend (`scripts/integration_test.py`):

| Run | Model | RedMule Score | Fan-out / fan-in caught | Peel chain caught |
| --- | --- | ---: | ---: | ---: |
| 3 | `starter-fanout-only` (never saw a peel chain) | 15.7 | 95.5% | **0.0%** |
| 4 | after **one** round of targeted data + retrain | **85.3** | 87.5% | **100.0%** |

The targeted set was weighted 0.91 peel chain / 0.09 fan-out, in proportion to each pattern's miss rate. The same loop driven entirely through the MCP tools went from **23.8 to 92.8**. Fan-out / fan-in dipped from 95.5% to 87.5% on this pair of exams. That's within the run-to-run spread we see, but it isn't proof that nothing regressed.

## Real Solana devnet run

We ran the laundering pattern for real: **1 source → 12 temporary mule wallets → 1 collector**, 0.002 devnet SOL per mule (`fanout.mjs`). Model B then scored those wallets from the raw transfers (`ringer.py --devnet`). It flagged **14 of 14**: all 12 mules, the collector and the source.

- Fan-out (12 transfers): [`8fErSq…KKJLoj`](https://explorer.solana.com/tx/8fErSqSeXXg5YhiD56RydaRxu9gMUq3sSGTZbdcanLmqTyJveBScppwpvZdN3STQjjJPykA3jh34sgtspKKJLoj?cluster=devnet)
- Fan-in (4 transfers each): [`2ejghN…Mph5t1`](https://explorer.solana.com/tx/2ejghNPkETkW6KdoxQewVBoCYtMo7FkmLUJ7jAjKFduK7TMWugz8YN9EQt2p1oWe1jG5qwdqFCUyzwdbVrMph5t1?cluster=devnet) · [`2joKUA…gbs48T4m`](https://explorer.solana.com/tx/2joKUA1xJuBPSZ5D3HzBTVbY7fCdx4KQkiU1Kh9Je8EdHgSJ4eZQGAuQL7zKTtrm8k2NaQ7D9GzmvvWQgbs48T4m?cluster=devnet) · [`4YwBy4…t1c9be3yrfXmWcz8h`](https://explorer.solana.com/tx/4YwBy4GMArPVhVYMXLievLF5FpU5yKkZPnbe8n5GUp24o7x4mTGXGpQbmJtzyVzy4rkZ829t1c9be3yrfXmWcz8h?cluster=devnet)

> **An honest caveat.** An earlier Model B flagged only the 12 mules and missed the collector. We then added "burst" fan-in timing to the randomised generator, and kept the change only because it also raised the hidden-exam mean (92.2 → 92.4 on seed 42; 90.4 → 92.8 averaged over seeds 42, 7 and 123). Because we changed the generator after seeing this devnet result, the 14 / 14 is **not an independent test**. It shows the model now covers this timing shape.

## Why the exam can't be crammed

| Attack a coding agent might try | What stops it |
| --- | --- |
| Read the exam labels | Labels live in the exam server's memory only. They are never written to disk and never returned. |
| Memorise the exam | Every exam is generated fresh from a `secrets` seed. No two are the same. |
| Infer labels from wallet ids | Wallets get random opaque ids (`ex_…`) and rows are shuffled. |
| Probe the exam over and over | Exams are single-use, expire after 10 minutes and are rate-limited to 3 per hour per key by default. |
| Learn from per-wallet feedback | Reports are aggregates only: score, escape, false alarms, coverage, hints. |
| Hard-code `is_fraud` into the detector | A cheat scanner (`/scan`) flags label and seed references, with file and line. |
| Lean on amounts | Private mode withholds amount-based features, mirroring Privacy Rings. |

**RedMule Score** = `100 × (1 − escape) × (1 − false alarms)`. Escape is value-weighted, so missing one whale costs more than missing many minnows.

## How it works

```mermaid
flowchart LR
  subgraph WS["Developer workspace"]
    UI["demo-ui<br/>landing + dashboard"]
    CC["Claude Code / Cursor<br/>MCP server, 7 tools"]
    API["Workspace API :8000<br/>FastAPI + SQLite"]
    CORE["redmule/ core<br/>generator · features · scoring · insights"]
    UI --> API
    CC --> API
    API --> CORE
  end
  subgraph EX["Hidden exam server :8001"]
    SEED["secret seed per exam<br/>labels in memory only"]
    REP["aggregate report<br/>score · coverage · hints"]
  end
  API -- "start exam (no labels)" --> SEED
  API -- "submit scores only" --> REP
  DEV["fanout.mjs<br/>real Solana devnet run"] --> CORE
```

- **`redmule/` core**: a synthetic laundering generator (fan-out / fan-in and peel chains) mixed with honest look-alikes (payroll fan-out, exchange-sweep fan-in, peer-to-peer noise). Also wallet features, XGBoost models, scoring, coverage and insights. `ringer.py` is a thin CLI over it.
- **Hidden exam server** (`backend/exam_server/`): issues fresh exams without labels, takes scores back and returns aggregates only.
- **Workspace API** (`backend/api/`): generates training data (including `focus_from_exam`, which weights the weakest patterns by miss rate), trains models, runs exams by predicting locally and submitting only scores, and stores run history, coverage and insights. It also handles company schema mapping and devnet scoring.
- **MCP server** (`mcp-server/`): 7 tools that call the API, with a local fallback to `ringer.py` when the API is down.
- **Demo UI** (`demo-ui/`):
  - a landing page with a Three.js scene of the real devnet run (click any wallet for its role, score, transfers and Solana explorer link), the Model A vs B flip and the developer metrics;
  - a live dashboard for the exam → targeted data → retrain loop.

## Run it in two commands

```bash
make setup     # .venv with pinned deps, npm install, build the MCP server
make dev       # exam server :8001 + workspace API and demo UI :8000
```

Then open **http://localhost:8000/demo-ui/** (landing) and **http://localhost:8000/demo-ui/dashboard.html** (dashboard).

```bash
make test                                       # 36 pytest tests (core, exam server, API) + the MCP test client
.venv/bin/python scripts/integration_test.py    # the full loop against the live servers, printing real numbers
```

<details>
<summary><b>CLI only, no servers</b></summary>

```bash
npm install && pip install -r requirements.txt
node setup.mjs                           # devnet test wallets in wallets.json (gitignored) + airdrop
node fanout.mjs                          # real devnet run: 1 → 12 mules → 1, writes devnet_tx.csv
python ringer.py --devnet devnet_tx.csv  # Model B scores the devnet wallets → devnet_scores.csv
python ringer.py                         # Model A vs B, practice vs 5 fresh hidden exams → results.json
python ringer.py --demo-seed 42          # the same, with reproducible seeds (the numbers above)
```

Add `--public` to turn private mode off. Don't serve the repo root with `python -m http.server`, because `wallets.json` lives there. `make dev` serves the UI safely.

Config comes from `.env` (see `.env.example`, demo values only): `EXAM_SERVER_URL`, `EXAM_DEMO_KEY`, `WORKSPACE_API_KEY`, `EXAM_RATE_LIMIT_PER_HOUR`. `make dev` raises the rate limit to 30 per hour for the demo.

</details>

## Use it from Claude Code

```bash
make dev
claude mcp add redmule -- node mcp-server/dist/index.js
```

**Tools:** `generate_training_data` · `train_model` · `run_exam` · `get_insights` · `list_runs` · `scan_detector` · `map_schema`

Then just ask:

> "Run the RedMule hidden exam on starter-fanout-only" → "What's our weakest fraud pattern?" → "Generate training data focused on that exam and retrain as starter-v2" → "Run the exam again"

A real captured session is in [`demo-ui/mcp_session.json`](demo-ui/mcp_session.json):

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

**Going live:** see [DEPLOY.md](DEPLOY.md). Live site: https://redmule.euanb08.workers.dev. The guide covers the website on Cloudflare, the exam server on Render ([one-click deploy](https://render.com/deploy?repo=https://github.com/Rylie-KIM/red-ledger-app)) and `redmule-mcp` on npm plus the MCP registry (`io.github.Rylie-KIM/redmule`). `mcp-server/` (top level) and `redmule-mcp` both register as `redmule`, so add only one.

<details>
<summary><b>API reference</b></summary>

**Exam server** (`:8001`, `X-API-Key`)

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/health` | Liveness check and the number of exams held in memory |
| POST | `/exam/start` | Fresh secret-seed exam: transactions and features with opaque ids. **No labels.** |
| POST | `/exam/{id}/submit` | Takes `[{wallet, score}]` and returns an aggregate report. Single use. |
| POST | `/scan` | Cheat scanner over the detector source |

**Workspace API** (`:8000`, `X-API-Key`)

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/api/health` | API status and whether the exam server is reachable |
| POST | `/api/train/generate` | Training CSV; optional `patterns` or `focus_from_exam` |
| GET | `/api/datasets` | Generated datasets |
| POST | `/api/models/train` | Train XGBoost (optionally from a `base_model` + new data) |
| GET | `/api/models` | Saved models |
| POST | `/api/exam/run` | Hidden exam via the exam server, predicting locally |
| GET | `/api/runs`, `/api/runs/{id}` | Run history; one full report |
| GET | `/api/coverage/latest`, `/api/insights/latest` | Latest coverage; hints and focus weights |
| POST/GET | `/api/schema/map` | Map your column names onto RedMule's training columns |
| GET | `/api/devnet/latest` | Real devnet transfers, scores, flags and explorer links |
| POST | `/api/devnet/score` | Re-score devnet transfers with a trained model |
| GET | `/api/summary` | `results.json` plus the latest run, for the landing page |

```bash
K="X-API-Key: ws_demo_keane_payments"
curl -s -X POST localhost:8000/api/exam/run -H "$K" -H 'Content-Type: application/json' -d '{"model_name":"starter-fanout-only"}'
curl -s localhost:8000/api/insights/latest -H "$K"
```

</details>

## Demo

**Demo video:** TODO: add link

The narration in the demo video is voiced with **[ElevenLabs](https://elevenlabs.io)**. The product itself has no voice feature. An in-app voice is on the roadmap in [`docs/VISION.md`](docs/VISION.md).

## What is mocked or not built yet

We'd rather you hear this from us:

- **The exam server runs on localhost in the demo.** It's a separate process holding seeds and labels in memory, but on one laptop that only hides them from the workspace code, not from someone with shell access. In production it is a remote host.
- **The CLI path (`ringer.py`) examines locally.** That's the offline, reproducible `--demo-seed` mode. The API path uses the exam server.
- **Auth is demo auth.** One seeded workspace ("Keane Payments", a fictional demo team) and static keys. There are no user accounts.
- **The cheat scanner is regex pattern-matching**, not an LLM review.
- **Schema mapping covers the exported training CSV's columns**, not raw transaction ingestion in a company's own format.
- **Only the 12-mule pattern ran on-chain** (devnet). All training and exam data is synthetic and built in memory.
- `pay.mjs` / `guard.mjs` are a separate invoice-payment experiment. Its risk scorer is a keyword placeholder, not the trained model.
- **`packages/` (TypeScript):** the HTTP harness can't call a hosted scoring endpoint yet, and LiteSVM execution is a TODO (datasets are marked `executed: false`). The Render free plan sleeps when idle and keeps exam state in memory.
- **Roadmap:**
  - streaming exams and more fraud types (new-sender, address poisoning, post-drain dispersal) in the Python path; `packages/` already has them
  - LiteSVM execution
  - a GitHub "RedMule Verified" check
  - a public leaderboard

## Safety

- Devnet and test SOL only. `fanout.mjs` checks the genesis hash and refuses to run on mainnet.
- Mule and collector keys exist in memory for one run and are never written to disk. The source key lives in `wallets.json`, which is gitignored.
- All training and exam data is synthetic. Attack patterns follow public FATF typologies only.

## Team

- **Hein**: ML (generator, features, Model A/B, hidden exam, scoring, metrics), the Solana devnet run, product direction and integration
- **TODO: [Teammate 2 name]**: TODO: role
- **TODO: [Teammate 3 name]**: TODO: role

**AI disclosure.** Built with AI coding agents, directed by a human at every step:
- **Devin** wrote the backend (the `redmule/` refactor, exam server, workspace API, MCP server, tests and scripts) and handled git.
- **Claude Code** built the demo UI and this README.
- The demo video's voice is **ElevenLabs**.

**Before the hackathon** only the build spec existed (now [`docs/VISION.md`](docs/VISION.md)). All code was written on the day.

**Built with** [FastAPI](https://fastapi.tiangolo.com) · [uvicorn](https://www.uvicorn.org) · [pydantic](https://docs.pydantic.dev) · [httpx](https://www.python-httpx.org) · [pytest](https://pytest.org) · SQLite · [xgboost](https://xgboost.ai) · [pandas](https://pandas.pydata.org) · [numpy](https://numpy.org) · [@modelcontextprotocol/sdk](https://github.com/modelcontextprotocol/typescript-sdk) · [@solana/web3.js](https://github.com/solana-labs/solana-web3.js) · [Three.js](https://threejs.org) · [Chart.js](https://www.chartjs.org) · [ElevenLabs](https://elevenlabs.io) (video narration)

<div align="center">

**RedMule** · the fraud exam your AI can't cram for

</div>
