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
  <img alt="Docker" src="https://img.shields.io/badge/docker%20compose-api%20%2B%20exam-2496ED?style=flat-square&logo=docker&logoColor=white">
  <img alt="Tests" src="https://img.shields.io/badge/tests-63%20passing-14F195?style=flat-square">
</p>

[Users & problem](#users--problem) · [Architecture](#architecture) · [Key decisions](#key-decisions) · [Economics](#economics--positioning) · [Run it](#run-it-in-two-commands) · [Limitations](#limitations--next-steps) · [Results](docs/RESULTS.md) · [Design](docs/DESIGN.md) · [MCP](docs/MCP.md) · [API](docs/API.md)

<br>

<a href="video/redmule_linkedin_20s.mp4"><img src="video/thumbnail.png" alt="RedMule 20-second demo video. Click to play." width="70%"></a>

<sub><b>20-second demo</b> (click the image to play the MP4) · <a href="https://redmule.euanb08.workers.dev">Try the live site</a></sub>

<br><br>

<img src="docs/images/landing.jpg" alt="RedMule landing page: two ways to try it on the left, a 3D graph of the real Solana devnet run on the right" width="100%">

<sub>The landing page. The 3D graph is the <b>real devnet run</b>: 1 source → 12 mules → 1 collector. Red means flagged by Model B.</sub>

</div>

---

> **Our fraud model scored 100.0 on practice. On a hidden exam it had never seen, it scored 2.1.**
>
> RedMule is the hidden exam. It generates labelled Solana laundering traffic, grades a fraud detector on fresh exams that a coding agent can't read, shows exactly which fraud patterns slip through, and generates the training data that closes the gap.

## Users & Problem

- **Primary user:** security developers at Solana and multi-chain wallets (teams building warning and drain-detection models).
- **Buyer:** the security or compliance lead who signs off a launch. The RedMule report is what the developer shows them.
- **Problem:** AI coding agents write fraud models that cram the test set they can see, so a model that scores 100 on practice catches almost nothing on fraud it has never seen. Privacy Rings now hide transfer amounts, which makes amount-based rules blind as well.

## Solution

Our fraud model scored 100.0 on practice but 2.1 on a hidden exam it had never seen. We built a hidden exam that is freshly generated each time and can't be read by a coding agent, then a loop that finds the weakest fraud pattern and retrains on data weighted towards it, which lifted the hidden-exam mean from 2.1 to 92.4.

**Tech skills:** Python · FastAPI · SQLite · XGBoost · pandas · NumPy · TypeScript · Node.js · MCP (Model Context Protocol) · Solana web3.js · Three.js · Chart.js · Docker · pytest · vitest · Cloudflare Workers · Render

Evidence and numbers: [docs/RESULTS.md](docs/RESULTS.md).

## User needs & tasks

| # | User need | Task (what the user does) | Success metric |
| --- | --- | --- | --- |
| N1 | Know whether the detector really generalises | Run a hidden exam and compare it with the practice score | Hidden-exam score and the overfit gap (practice minus hidden) |
| N2 | Know which fraud pattern slips through | Read the coverage map and value escaped per pattern | Caught % per pattern, fraud value escaped |
| N3 | Close the gap quickly | Generate targeted data, retrain, run a fresh exam | RedMule Score before → after one round (for example 40.0 → 73.0) |
| N4 | Trust that the exam was not gamed | Scan the detector for label and seed references | Cheat scanner findings (file and line) |

## Architecture

```
  Browser (demo-ui: workbench + dashboard)            Claude Code / Cursor
                 │  X-API-Key                                │
                 │                                    MCP server (7 tools)
                 ▼                                           │
  ┌──────────────────────────────────────────┐               │
  │  Workspace API  :8000   FastAPI + SQLite  │◄──────────────┘
  │  datasets · models · runs · schema maps   │
  │  predicts locally, sends scores only      │
  └──────────────────────┬───────────────────┘
                         │  start exam (no labels) / submit scores
                         ▼
  ┌──────────────────────────────────────────┐
  │  Hidden exam server  :8001                │
  │  secret seed + labels in memory only      │
  │  opaque wallet ids · single use · 5/hour  │
  │  aggregate report · cheat scanner         │
  └──────────────────────────────────────────┘
        both import redmule/ (generator · features · scoring · training · insights)
        devnet_tx.csv ◄── fanout.mjs (real Solana devnet run, run by hand, mainnet refused)
```

## Key decisions

Most important first. "Cost" lists only what is known from the repo. "Not measured" means no number exists yet.

| # | Need | Decision | Alternative given up | Cost | Concepts |
| --- | --- | --- | --- | --- | --- |
| 1 | N1, N4 | **Hidden exam on a separate server**: secret seed per exam, labels in memory only, single use | A fixed held-out test set, which a coding agent can learn | One more service to run and host. On the Render free plan it sleeps when idle and keeps exam state in memory | Train/test leakage, generalisation gap, threat model for a cheating agent |
| 2 | N1 | **Domain randomisation** in the training data generator | Training on the simulator's fixed timing (Model A: 100 practice, 2.1 hidden) | Generator complexity. Compute cost not measured | Overfitting, feature importance (98.5% of Model A's weight on `age_seconds`), domain randomisation |
| 3 | N1 | **Private mode**: amount-based features are withheld | Rules and features that rely on amounts | Gives up a strong signal on purpose, to match Privacy Rings | Feature selection under privacy constraints |
| 4 | N2 | **Value-weighted score**: `100 × (1 − escape) × (1 − false alarms)` | Plain accuracy or recall per wallet | None | Metric design, cost-sensitive evaluation |
| 5 | N4 | **Aggregate-only reports** and exams limited to 5 per hour per key | Per-wallet feedback and unlimited retries | Slower iteration for the user | Rate limiting, information leakage through feedback |
| 6 | N3 | **Predict locally, submit scores only**, driven by an MCP server with 7 tools | Uploading the model to the exam server | None measured. A local fallback keeps three tools working when the API is down | MCP, separation of exam and detector, agent-in-the-loop workflow |

## Economics & positioning

- **Who pays:** the user (the security developer) and the buyer (the security or compliance lead) are different people. The developer starts for free, and the lead pays for the verified report.
- **Revenue model (plan, not live):** the MCP server, generator and practice mode are free and open source. A paid tier would run the hidden exam on every deploy as a CI check, issue a "RedMule Verified" report and keep the exam bank refreshed (see [`docs/VISION.md`](docs/VISION.md)).
- **Cost to run today:** hosting is the Cloudflare Worker for the site and Render for the exam server (free plan). Cost per user per month is **not measured**. Build tools for the hackathon were covered by participant credits.
- **Positioning:** wallet screening tools (Range, Chainalysis, Elliptic) check wallets. RedMule stress-tests the rules and models that sit on top of that screening, so we treat them as partners, not competitors.

<img src="docs/images/positioning-map.svg" alt="Positioning map: RedMule exams the detector and is self-serve; Chainalysis and Elliptic screen wallets under enterprise contracts" width="100%">

<img src="docs/images/pricing-model.svg" alt="Capability and pricing matrix for RedMule, Chainalysis, Elliptic and an in-house test set" width="100%">

<sub>Both charts are our own assessment, not measurements. Chainalysis and Elliptic publish no list prices: [Elliptic on AWS Marketplace](https://aws.amazon.com/marketplace/pp/prodview-6odrg7umycz5u), [third-party comparison](https://www.spark.money/tools/chainalysis-vs-elliptic-comparison). Range is named in [`docs/VISION.md`](docs/VISION.md) and was not independently checked.</sub>

## Run it in two commands

```bash
make install   # .venv with pinned deps (uv, --exclude-newer), npm install, build the MCP server
make dev       # exam server :8001 + workspace API and demo UI :8000   (FRESH=1 make dev = empty workspace)
```

Then open **http://localhost:8000/demo-ui/** (the Dashboard is a tab on the same page), or run `make demo` to start everything and open the dashboard.

```bash
make test          # 63 pytest tests + MCP test client (local fallback, and API mode when `make dev` is running)
make integration   # the full loop against the live servers, printing real numbers
docker compose up  # same two services in containers (api :8000, exam :8001); .env / wallets.json are never copied in
```

<details>
<summary><b>CLI only, no servers</b></summary>

```bash
npm install && pip install -r requirements.txt
node setup.mjs                           # devnet test wallets in wallets.json (gitignored) + airdrop
node fanout.mjs                          # real devnet run: 1 → 12 mules → 1, writes devnet_tx.csv
python ringer.py --devnet devnet_tx.csv  # Model B scores the devnet wallets → devnet_scores.csv
python ringer.py                         # Model A vs B, practice vs 5 fresh hidden exams → results.json
python ringer.py --demo-seed 42          # the same, with reproducible seeds (the numbers in docs/RESULTS.md)
```

Add `--public` to turn private mode off. Don't serve the repo root with `python -m http.server`, because `wallets.json` lives there. `make dev` serves the UI safely.

Config comes from `.env` (see `.env.example`, demo values only): `EXAM_SERVER_URL`, `EXAM_DEMO_KEY`, `WORKSPACE_API_KEY`, `EXAM_RATE_LIMIT_PER_HOUR` (product default 5; `make dev` raises it to 30 for demos), `REDMULE_API_URL`, `REDMULE_API_KEY`.

</details>

**More documentation:** [Results and evidence](docs/RESULTS.md) · [Design notes](docs/DESIGN.md) · [MCP and Claude Code](docs/MCP.md) · [API endpoints](docs/API.md) · [API proof](docs/API_PROOF.md) · [Vision (pre-hackathon spec)](docs/VISION.md) · [Deploy](DEPLOY.md)

## Limitations & next steps

We'd rather you hear this from us:

- **The exam server runs on localhost in the demo.** It's a separate process holding seeds and labels in memory, but on one laptop that only hides them from the workspace code, not from someone with shell access. In production it is a remote host.
- **The CLI path (`ringer.py`) examines locally.** That's the offline, reproducible `--demo-seed` mode. The API path uses the exam server.
- **Auth is demo auth.** One seeded workspace ("Keane Payments", a fictional demo team) and static keys. There are no user accounts.
- **The cheat scanner is regex pattern-matching**, not an LLM review.
- **The threshold on submit is applied by rescaling scores** so the scorer's fixed 0.5 cut-off flags exactly the wallets at or above your threshold. The precision-recall curve and histograms still use the raw scores.
- **Docker** was validated with `docker compose config` and a full build-and-run on spare ports (9000/9001). The demo video runs on `make dev`, not in containers.
- **Schema mapping covers the exported training CSV's columns**, not raw transaction ingestion in a company's own format.
- **Only the 12-mule pattern ran on-chain** (devnet). All training and exam data is synthetic and built in memory.
- `pay.mjs` / `guard.mjs` are a separate invoice-payment experiment. Its risk scorer is a keyword placeholder, not the trained model.
- **`packages/` (TypeScript):** the HTTP harness can't call a hosted scoring endpoint yet, and LiteSVM execution is a TODO (datasets are marked `executed: false`). The Render free plan sleeps when idle and keeps exam state in memory.
- **Roadmap:**
  - streaming exams released chunk by chunk, and more fraud types (new-sender, address poisoning, post-drain dispersal), in the Python path; `packages/` already has them
  - LiteSVM execution
  - a GitHub "RedMule Verified" check
  - a public leaderboard

## Safety

- Devnet and test SOL only. `fanout.mjs` checks the genesis hash and refuses to run on mainnet.
- Mule and collector keys exist in memory for one run and are never written to disk. The source key lives in `wallets.json`, which is gitignored.
- All training and exam data is synthetic. Attack patterns follow public FATF typologies only.

## Team

- **Hein Htet Phyo**: ML (generator, features, Model A/B, hidden exam, scoring), the Solana devnet run, product direction and integration
- **Seoyeon Kim**
- **Euan Brown**: AI researcher (Prompt injection, model hijacking, and defence mechanisms), first-year undergrad looking to get into finance
- **Melissa**

**AI disclosure.** Built with AI coding agents, directed by a human at every step:
- **Devin** wrote the backend (the `redmule/` core, hidden exam server, workspace API, MCP server, tests, Docker and scripts), using parallel sub-agents, and handled git.
- **Claude Code** built the demo UI and this README.
- The demo video's voice-over was made with **ElevenLabs**.

**Before the hackathon** only the build spec existed (now [`docs/VISION.md`](docs/VISION.md)). All code was written on the day.

**Built with** [FastAPI](https://fastapi.tiangolo.com) · [uvicorn](https://www.uvicorn.org) · [pydantic](https://docs.pydantic.dev) · [httpx](https://www.python-httpx.org) · [pytest](https://pytest.org) · SQLite · [xgboost](https://xgboost.ai) · [pandas](https://pandas.pydata.org) · [numpy](https://numpy.org) · [@modelcontextprotocol/sdk](https://github.com/modelcontextprotocol/typescript-sdk) · [@solana/web3.js](https://github.com/solana-labs/solana-web3.js) · [Three.js](https://threejs.org) · [Chart.js](https://www.chartjs.org) · [ElevenLabs](https://elevenlabs.io) (video narration)

<div align="center">

**RedMule** · the fraud exam your AI can't cram for

</div>
