# RedMule: API endpoints

Both servers, with real requests and responses in [API_PROOF.md](API_PROOF.md).

[Back to the README](../README.md)

## API endpoints

Real requests and responses for each of these are in [`docs/API_PROOF.md`](API_PROOF.md).

**Hidden exam server** (`:8001`, `X-API-Key`)

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/health` | Liveness, version, exams held in memory |
| POST | `/exam/start` (`?runs=1..5`) | Fresh secret-seed exam (or N sub-exams): transactions and features with opaque ids. **No labels, no pattern names.** |
| POST | `/exam/{id}/submit` | Takes `[{wallet, score}]` and an optional `threshold`. Returns an aggregate report: score (mean/min/max for multi-run), escape, false alarms, coverage, time to detect, hints. Single use: a reused exam gets 410, an expired one 410. |
| POST | `/scan` | Cheat scanner over the detector source: synthetic wallet ids, label references, demo seeds, magic amounts, devnet addresses (file + line) |

Exam starts are limited to 5 per hour per key; over the limit returns 429 with `retry_after`.

**Workspace API** (`:8000`, `X-API-Key`; demo workspace "Keane Payments")

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/api/health` | API status and whether the exam server is reachable |
| POST | `/api/train/generate` | Training data; optional `patterns` (incl. `structuring`) or `focus_from_exam` (run id). Returns dataset id, rows, wallets, fraud share. |
| GET | `/api/datasets`, `/api/export/{id}.csv` | Datasets; CSV download using your schema-mapped column names |
| POST | `/api/models/train` | Train XGBoost from `dataset_ids` and/or a `base_model`. Returns `model_id`, practice score, feature weights, leak warnings. |
| GET | `/api/models` | Saved models with ids |
| POST | `/api/exam/run` | `model_id` or `model_name`, optional `runs`. Gets an exam from the exam server, predicts locally and submits scores only; the run is stored. |
| GET | `/api/runs`, `/api/runs/{id}` | Run history; one full report |
| GET | `/api/coverage/latest`, `/api/insights/latest` | Latest coverage; hints and next focus weights |
| POST/GET | `/api/schema/map` | Map your column names onto RedMule's training columns |
| GET | `/api/devnet/latest` | Real devnet transfers, scores, flags and explorer links |
| POST | `/api/devnet/score` | Re-score devnet transfers with a trained model. Never sends transactions. |
| GET | `/api/summary` | `results.json` (Model A vs B), plus `live` from the latest real run, for the landing page |

```bash
K="X-API-Key: ws_demo_keane_payments"
curl -s -X POST localhost:8000/api/exam/run -H "$K" -H 'Content-Type: application/json' -d '{"model_name":"starter-fanout-only"}'
curl -s localhost:8000/api/insights/latest -H "$K"
curl -s -X POST localhost:8000/api/train/generate -H "$K" -H 'Content-Type: application/json' -d '{"focus_from_exam":1}'
curl -s -X POST localhost:8000/api/models/train -H "$K" -H 'Content-Type: application/json' -d '{"model_name":"starter-v2","base_model":"starter-fanout-only"}'
```

