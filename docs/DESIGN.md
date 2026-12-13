# RedMule: design notes

Background and design details that sit behind the Key decisions in the README.

[Back to the README](../README.md)

## Why this matters now

- **There is no labelled fraud data on Solana.** Real laundering is rare, gets confirmed months later and can't be shared. ML fraud models have nothing to learn from.
- **Privacy Rings hide amounts.** Helius Privacy Rings went live on mainnet on 10 Nov 2026 and hide transfer amounts. Fraud rules built on amounts now see nothing.
- **AI agents write the fraud models, and they cram.** A coding agent optimises for the tests it can see. Give it a visible test set and it learns the test set, not fraud.

So teams are shipping detectors that look perfect and catch almost nothing. RedMule makes that visible before an attacker does.

## Why the exam can't be crammed

| Attack a coding agent might try | What stops it |
| --- | --- |
| Read the exam labels | Labels live in the exam server's memory only. They are never written to disk and never returned. |
| Memorise the exam | Every exam is generated fresh from a `secrets` seed. No two are the same. |
| Infer labels from wallet ids | Wallets get random opaque ids (`ex_…`) and rows are shuffled. |
| Probe the exam over and over | Exams are single-use (a reused id gets 410), expire after 10 minutes and are rate-limited to 5 per hour per key. |
| Learn from per-wallet feedback | Reports are aggregates only: score, escape, false alarms, coverage, hints. |
| Hard-code `is_fraud` into the detector | A cheat scanner (`/scan`) flags label and seed references, with file and line. |
| Lean on amounts | Private mode withholds amount-based features, mirroring Privacy Rings. |

**RedMule Score** = `100 × (1 − escape) × (1 − false alarms)`. Escape is value-weighted, so missing one whale costs more than missing many minnows.

## How it works

```mermaid
flowchart LR
  subgraph WS["Developer workspace"]
    UI["demo-ui<br/>workbench + dashboard"]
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

- **`redmule/` core**: a synthetic laundering generator (fan-out / fan-in, peel chains and structuring, where deposits are kept just under a cap) mixed with honest look-alikes (payroll fan-out, exchange-sweep fan-in, peer-to-peer noise). Also wallet features, XGBoost models, scoring, coverage and insights. `ringer.py` is a thin CLI over it.
- **Hidden exam server** (`backend/exam_server/`): issues fresh exams without labels, takes scores back and returns aggregates only.
- **Workspace API** (`backend/api/`): generates training data (including `focus_from_exam`, which weights the weakest patterns by miss rate), trains models, runs exams by predicting locally and submitting only scores, and stores run history, coverage and insights. It also handles company schema mapping and devnet scoring.
- **MCP server** (`mcp-server/`): 7 tools that call the API, with a local fallback to `ringer.py` when the API is down.
- **Demo UI** (`demo-ui/`), one page with tabs:
  - a landing page with two ways to try it and the Three.js scene of the real devnet run;
  - **Workbench** (Analyse, Tests, Run history, Data) on the sample case;
  - **Dashboard** for the exam → targeted data → retrain loop. Locally it refreshes every few seconds, so runs started from the MCP appear on it. The deployed site shows a read-only snapshot (refresh it with `python3 scripts/export_snapshot.py`, then commit `demo-ui/`).

