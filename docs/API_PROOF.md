# API proof

Every block below is a real command run against `make dev` on 2026-12-05 15:20 (local time), with its real output.
Long lists are trimmed to their first 3 items and local paths are shortened; nothing else is edited.
Exams are generated fresh from a secret seed each time, so re-running gives different scores.

### Exam server health

```bash
curl -s http://localhost:8001/health
```

HTTP 200

```json
{
  "ok": true,
  "exams_in_memory": 0,
  "version": 2
}
```

### Exam server: wrong key is refused

```bash
curl -s -X POST http://localhost:8001/exam/start -H 'X-API-Key: wrong' -H 'Content-Type: application/json' -d '{}'
```

HTTP 401

```json
{
  "detail": "Invalid or missing API key"
}
```

### Exam server: cheat scanner

```bash
curl -s -X POST http://localhost:8001/scan -H 'X-API-Key: rm_demo_keane_payments' -H 'Content-Type: application/json' -d '{"files":[{"path":"detector.py","content":"import x\nif wallet == \"W0000123\": score = 1\nif row.is_fraud: pass"}]}'
```

HTTP 200

```json
{
  "findings": [
    {
      "path": "detector.py",
      "line": 2,
      "finding": "synthetic wallet id",
      "match": "W0000123"
    },
    {
      "path": "detector.py",
      "line": 3,
      "finding": "fraud label reference",
      "match": "is_fraud"
    }
  ]
}
```

### Workspace API health

```bash
curl -s http://localhost:8000/api/health
```

HTTP 200

```json
{
  "ok": true,
  "exam_server": "up",
  "workspace": "Keane Payments",
  "version": 2
}
```

### Workspace API: no key is refused

```bash
curl -s http://localhost:8000/api/runs
```

HTTP 401

```json
{
  "detail": "missing or invalid X-API-Key"
}
```

### Workspace API: repo secrets are never served

```bash
curl -s -o /dev/null http://localhost:8000/wallets.json; echo; curl -s -o /dev/null http://localhost:8000/.env
```

HTTP 404

```
HTTP 404

```

### Models

```bash
curl -s -H "X-API-Key: ws_demo_keane_payments" http://localhost:8000/api/models
```

HTTP 200

```json
[
  {
    "model_id": 4,
    "model_name": "starter-fanout-only-it1796484034",
    "created_at": "2026-12-05T15:20:34+00:00",
    "practice_score": 99.8,
    "train_files": [
      "data/fresh-152018/train_3.csv",
      "data/fresh-152018/train_4.csv"
    ],
    "private_mode": true,
    "rows": 28390,
    "base_model": "starter-fanout-only"
  },
  {
    "model_id": 3,
    "model_name": "starter-fanout-only",
    "created_at": "2026-12-05T15:20:20+00:00",
    "practice_score": 99.9,
    "train_files": [
      "data/fresh-152018/train_3.csv"
    ],
    "private_mode": true,
    "rows": 17797,
    "base_model": null
  },
  {
    "model_id": 2,
    "model_name": "B-randomised",
    "created_at": "2026-12-05T15:20:20+00:00",
    "practice_score": 99.8,
    "train_files": [
      "data/fresh-152018/train_2.csv"
    ],
    "private_mode": true,
    "rows": 15534,
    "base_model": null
  },
  "... 1 more items"
]
```

### Run a hidden exam (starter model)

```bash
curl -s -X POST -H "X-API-Key: ws_demo_keane_payments" -H 'Content-Type: application/json' http://localhost:8000/api/exam/run -d '{"model_name":"starter-fanout-only"}'
```

HTTP 200

```json
{
  "run_id": 3,
  "model_id": 3,
  "model_name": "starter-fanout-only",
  "practice": 99.9,
  "overfit_gap": 70.9,
  "runs_requested": null,
  "exam_id": "UF-CZnVtbj1Y2pSth8HwOA",
  "redmule_score": 29.0,
  "escape_rate": 0.71,
  "false_alarm_rate": 0.0013,
  "escaped_value": 8370222.47,
  "coverage": [
    {
      "pattern": "fan_out_fan_in",
      "wallets": 1940,
      "caught": 0.962,
      "caught_pct": 96.2,
      "escaped_value_share": 0.125
    },
    {
      "pattern": "peel_chain",
      "wallets": 142,
      "caught": 0.0,
      "caught_pct": 0.0,
      "escaped_value_share": 1.0
    },
    {
      "pattern": "structuring",
      "wallets": 178,
      "caught": 0.556,
      "caught_pct": 55.6,
      "escaped_value_share": 0.698
    }
  ],
  "hints": [
    "Weak on peel_chain (0% caught): generate targeted training data",
    "Weak on structuring (56% caught): generate targeted training data",
    "Private mode: amount-based features are blind. Rely on network shape and timing."
  ],
  "precision": 0.9975,
  "recall": 0.8695,
  "f1": 0.9291,
  "accuracy": 0.9505,
  "confusion": {
    "tp": 1965,
    "fp": 5,
    "tn": 3790,
    "fn": 295
  },
  "pr_curve": [
    {
      "threshold": 0.025,
      "precision": 0.9833,
      "recall": 0.9655
    },
    {
      "threshold": 0.075,
      "precision": 0.9915,
      "recall": 0.9257
    },
    {
      "threshold": 0.125,
      "precision": 0.9924,
      "recall": 0.9212
    },
    "... 17 more items"
  ],
  "score_hist": {
    "bins": [
      0.0,
      0.05,
      0.1,
      "... 18 more items"
    ],
    "fraud": [
      90,
      86,
      4,
      "... 17 more items"
    ],
    "honest": [
      3771,
      8,
      2,
      "... 17 more items"
    ]
  },
  "threshold": 0.5,
  "time_to_detect": {
    "median_seconds_before_cashout": 58906.0,
    "caught_before_cashout_share": 0.7
  },
  "runs": 1,
  "score_mean": 29.0,
  "score_min": 29.0,
  "score_max": 29.0,
  "sub_scores": [
    {
      "sub_id": "sub_1",
      "redmule_score": 29.0,
      "escape_rate": 0.71,
      "false_alarm_rate": 0.0013
    }
  ],
  "n_wallets": 6055,
  "private_mode": true,
  "attempts_left": 27,
  "scored_at": "2026-12-05T15:20:47.044727Z"
}
```

### Latest coverage

```bash
curl -s -H "X-API-Key: ws_demo_keane_payments" http://localhost:8000/api/coverage/latest
```

HTTP 200

```json
{
  "run_id": 3,
  "model_name": "starter-fanout-only",
  "coverage": [
    {
      "pattern": "fan_out_fan_in",
      "wallets": 1940,
      "caught": 0.962,
      "caught_pct": 96.2,
      "escaped_value_share": 0.125
    },
    {
      "pattern": "peel_chain",
      "wallets": 142,
      "caught": 0.0,
      "caught_pct": 0.0,
      "escaped_value_share": 1.0
    },
    {
      "pattern": "structuring",
      "wallets": 178,
      "caught": 0.556,
      "caught_pct": 55.6,
      "escaped_value_share": 0.698
    }
  ]
}
```

### Latest insights

```bash
curl -s -H "X-API-Key: ws_demo_keane_payments" http://localhost:8000/api/insights/latest
```

HTTP 200

```json
{
  "run_id": 3,
  "model_id": 3,
  "model_name": "starter-fanout-only",
  "hints": [
    "Weak on peel_chain (0% caught): generate targeted training data",
    "Weak on structuring (56% caught): generate targeted training data",
    "Private mode: amount-based features are blind. Rely on network shape and timing."
  ],
  "coverage": [
    {
      "pattern": "fan_out_fan_in",
      "wallets": 1940,
      "caught": 0.962,
      "caught_pct": 96.2,
      "escaped_value_share": 0.125
    },
    {
      "pattern": "peel_chain",
      "wallets": 142,
      "caught": 0.0,
      "caught_pct": 0.0,
      "escaped_value_share": 1.0
    },
    {
      "pattern": "structuring",
      "wallets": 178,
      "caught": 0.556,
      "caught_pct": 55.6,
      "escaped_value_share": 0.698
    }
  ],
  "focus_weights": {
    "fan_out_fan_in": 0.0648,
    "peel_chain": 0.6477,
    "structuring": 0.2876
  }
}
```

### Generate data focused on that exam's weakest pattern

```bash
curl -s -X POST -H "X-API-Key: ws_demo_keane_payments" -H 'Content-Type: application/json' http://localhost:8000/api/train/generate -d '{"focus_from_exam":3,"n_scenarios":120}'
```

HTTP 200

```json
{
  "dataset_id": 5,
  "path": "data/fresh-152018/train_5.csv",
  "export_path": null,
  "wallets": 11399,
  "rows": 40839,
  "scenarios": 120,
  "fraud_share": 0.1866,
  "pattern_counts": {
    "fan_out_fan_in": 2,
    "peel_chain": 38,
    "structuring": 20
  },
  "weights_used": {
    "fan_out_fan_in": 0.06476683937823835,
    "peel_chain": 0.6476683937823834,
    "structuring": 0.2875647668393782
  },
  "focus_from_exam": 3
}
```

### Retrain from the starter model + the focused data

```bash
curl -s -X POST -H "X-API-Key: ws_demo_keane_payments" -H 'Content-Type: application/json' http://localhost:8000/api/models/train -d '{"model_name":"starter-proof-v2","base_model":"starter-fanout-only"}'
```

HTTP 200

```json
{
  "model_id": 5,
  "model_name": "starter-proof-v2",
  "train_files": [
    "data/fresh-152018/train_3.csv",
    "data/fresh-152018/train_5.csv"
  ],
  "rows": 29196,
  "practice_score": 99.9,
  "feature_importance": [
    {
      "feature": "age_seconds",
      "weight": 0.5003
    },
    {
      "feature": "shared_funder_count",
      "weight": 0.2729
    },
    {
      "feature": "median_hop_gap_s",
      "weight": 0.1192
    },
    "... 6 more items"
  ],
  "leak_hints": []
}
```

### Run the hidden exam again

```bash
curl -s -X POST -H "X-API-Key: ws_demo_keane_payments" -H 'Content-Type: application/json' http://localhost:8000/api/exam/run -d '{"model_name":"starter-proof-v2"}'
```

HTTP 200

```json
{
  "run_id": 4,
  "model_id": 5,
  "model_name": "starter-proof-v2",
  "practice": 99.9,
  "overfit_gap": 16.1,
  "runs_requested": null,
  "exam_id": "HGR1AxQciQndDwN6c7T2CQ",
  "redmule_score": 83.8,
  "escape_rate": 0.16,
  "false_alarm_rate": 0.002,
  "escaped_value": 1414593.67,
  "coverage": [
    {
      "pattern": "fan_out_fan_in",
      "wallets": 1997,
      "caught": 0.941,
      "caught_pct": 94.1,
      "escaped_value_share": 0.28
    },
    {
      "pattern": "peel_chain",
      "wallets": 114,
      "caught": 1.0,
      "caught_pct": 100.0,
      "escaped_value_share": 0.0
    },
    {
      "pattern": "structuring",
      "wallets": 325,
      "caught": 0.625,
      "caught_pct": 62.5,
      "escaped_value_share": 0.585
    }
  ],
  "hints": [
    "Weak on structuring (62% caught): generate targeted training data",
    "Private mode: amount-based features are blind. Rely on network shape and timing."
  ],
  "precision": 0.9959,
  "recall": 0.9019,
  "f1": 0.9466,
  "accuracy": 0.964,
  "confusion": {
    "tp": 2197,
    "fp": 9,
    "tn": 4447,
    "fn": 239
  },
  "pr_curve": [
    {
      "threshold": 0.025,
      "precision": 0.9807,
      "recall": 0.9807
    },
    {
      "threshold": 0.075,
      "precision": 0.989,
      "recall": 0.9589
    },
    {
      "threshold": 0.125,
      "precision": 0.991,
      "recall": 0.9458
    },
    "... 17 more items"
  ],
  "score_hist": {
    "bins": [
      0.0,
      0.05,
      0.1,
      "... 18 more items"
    ],
    "fraud": [
      83,
      35,
      27,
      "... 17 more items"
    ],
    "honest": [
      4427,
      6,
      5,
      "... 17 more items"
    ]
  },
  "threshold": 0.5,
  "time_to_detect": {
    "median_seconds_before_cashout": 32565.0,
    "caught_before_cashout_share": 1.0
  },
  "runs": 1,
  "score_mean": 83.8,
  "score_min": 83.8,
  "score_max": 83.8,
  "sub_scores": [
    {
      "sub_id": "sub_1",
      "redmule_score": 83.8,
      "escape_rate": 0.16,
      "false_alarm_rate": 0.002
    }
  ],
  "n_wallets": 6892,
  "private_mode": true,
  "attempts_left": 26,
  "scored_at": "2026-12-05T15:20:47.914224Z"
}
```

### Run history

```bash
curl -s -H "X-API-Key: ws_demo_keane_payments" http://localhost:8000/api/runs
```

HTTP 200

```json
[
  {
    "id": 4,
    "created_at": "2026-12-05T15:20:47+00:00",
    "model_id": 5,
    "model_name": "starter-proof-v2",
    "redmule_score": 83.8,
    "escape_rate": 0.16,
    "false_alarm_rate": 0.002,
    "overfit_gap": 16.1,
    "practice": 99.9,
    "private_mode": true
  },
  {
    "id": 3,
    "created_at": "2026-12-05T15:20:47+00:00",
    "model_id": 3,
    "model_name": "starter-fanout-only",
    "redmule_score": 29.0,
    "escape_rate": 0.71,
    "false_alarm_rate": 0.0013,
    "overfit_gap": 70.9,
    "practice": 99.9,
    "private_mode": true
  },
  {
    "id": 2,
    "created_at": "2026-12-05T15:20:34+00:00",
    "model_id": 4,
    "model_name": "starter-fanout-only-it1796484034",
    "redmule_score": 73.0,
    "escape_rate": 0.268,
    "false_alarm_rate": 0.003,
    "overfit_gap": 26.8,
    "practice": 99.8,
    "private_mode": true
  },
  "... 1 more items"
]
```

### One run in full

```bash
curl -s -H "X-API-Key: ws_demo_keane_payments" http://localhost:8000/api/runs/3
```

HTTP 200

```json
{
  "run_id": 3,
  "created_at": "2026-12-05T15:20:47+00:00",
  "model_id": 3,
  "model_name": "starter-fanout-only",
  "practice": 99.9,
  "overfit_gap": 70.9,
  "runs_requested": null,
  "exam_id": "UF-CZnVtbj1Y2pSth8HwOA",
  "redmule_score": 29.0,
  "escape_rate": 0.71,
  "false_alarm_rate": 0.0013,
  "escaped_value": 8370222.47,
  "coverage": [
    {
      "pattern": "fan_out_fan_in",
      "wallets": 1940,
      "caught": 0.962,
      "caught_pct": 96.2,
      "escaped_value_share": 0.125
    },
    {
      "pattern": "peel_chain",
      "wallets": 142,
      "caught": 0.0,
      "caught_pct": 0.0,
      "escaped_value_share": 1.0
    },
    {
      "pattern": "structuring",
      "wallets": 178,
      "caught": 0.556,
      "caught_pct": 55.6,
      "escaped_value_share": 0.698
    }
  ],
  "hints": [
    "Weak on peel_chain (0% caught): generate targeted training data",
    "Weak on structuring (56% caught): generate targeted training data",
    "Private mode: amount-based features are blind. Rely on network shape and timing."
  ],
  "precision": 0.9975,
  "recall": 0.8695,
  "f1": 0.9291,
  "accuracy": 0.9505,
  "confusion": {
    "tp": 1965,
    "fp": 5,
    "tn": 3790,
    "fn": 295
  },
  "pr_curve": [
    {
      "threshold": 0.025,
      "precision": 0.9833,
      "recall": 0.9655
    },
    {
      "threshold": 0.075,
      "precision": 0.9915,
      "recall": 0.9257
    },
    {
      "threshold": 0.125,
      "precision": 0.9924,
      "recall": 0.9212
    },
    "... 17 more items"
  ],
  "score_hist": {
    "bins": [
      0.0,
      0.05,
      0.1,
      "... 18 more items"
    ],
    "fraud": [
      90,
      86,
      4,
      "... 17 more items"
    ],
    "honest": [
      3771,
      8,
      2,
      "... 17 more items"
    ]
  },
  "threshold": 0.5,
  "time_to_detect": {
    "median_seconds_before_cashout": 58906.0,
    "caught_before_cashout_share": 0.7
  },
  "runs": 1,
  "score_mean": 29.0,
  "score_min": 29.0,
  "score_max": 29.0,
  "sub_scores": [
    {
      "sub_id": "sub_1",
      "redmule_score": 29.0,
      "escape_rate": 0.71,
      "false_alarm_rate": 0.0013
    }
  ],
  "n_wallets": 6055,
  "private_mode": true,
  "attempts_left": 27,
  "scored_at": "2026-12-05T15:20:47.044727Z"
}
```

### Datasets

```bash
curl -s -H "X-API-Key: ws_demo_keane_payments" http://localhost:8000/api/datasets
```

HTTP 200

```json
[
  {
    "id": 5,
    "created_at": "2026-12-05T15:20:47+00:00",
    "path": "data/fresh-152018/train_5.csv",
    "export_path": null,
    "wallets": 11399,
    "scenarios": 120,
    "fraud_share": 0.1866,
    "pattern_counts": {
      "fan_out_fan_in": 2,
      "peel_chain": 38,
      "structuring": 20
    },
    "weights_used": {
      "fan_out_fan_in": 0.06476683937823835,
      "peel_chain": 0.6476683937823834,
      "structuring": 0.2875647668393782
    },
    "focus_from_exam": 3,
    "private_mode": true,
    "randomised": true,
    "source": "generate",
    "rows": 40839
  },
  {
    "id": 4,
    "created_at": "2026-12-05T15:20:34+00:00",
    "path": "data/fresh-152018/train_4.csv",
    "export_path": null,
    "wallets": 10593,
    "scenarios": 120,
    "fraud_share": 0.188,
    "pattern_counts": {
      "fan_out_fan_in": 3,
      "peel_chain": 38,
      "structuring": 19
    },
    "weights_used": {
      "fan_out_fan_in": 0.0687757909215956,
      "peel_chain": 0.6877579092159559,
      "structuring": 0.2434662998624484
    },
    "focus_from_exam": 1,
    "private_mode": true,
    "randomised": true,
    "source": "generate",
    "rows": 36951
  },
  {
    "id": 3,
    "created_at": "2026-12-05T15:20:20+00:00",
    "path": "data/fresh-152018/train_3.csv",
    "export_path": null,
    "wallets": 17797,
    "scenarios": 120,
    "fraud_share": 0.4613,
    "pattern_counts": {
      "fan_out_fan_in": 60
    },
    "weights_used": {
      "fan_out_fan_in": 1.0
    },
    "focus_from_exam": null,
    "private_mode": true,
    "randomised": true,
    "source": "baseline:starter-fanout-only",
    "rows": 59830
  },
  "... 2 more items"
]
```

### Save a schema mapping

```bash
curl -s -X POST -H "X-API-Key: ws_demo_keane_payments" -H 'Content-Type: application/json' http://localhost:8000/api/schema/map -d '{"mapping":{"address":"wallet","label":"is_fraud"}}'
```

HTTP 200

```json
{
  "mapping": {
    "address": "wallet",
    "label": "is_fraud"
  },
  "path": "data/fresh-152018/schema_map.json"
}
```

### Read the schema mapping

```bash
curl -s -H "X-API-Key: ws_demo_keane_payments" http://localhost:8000/api/schema/map
```

HTTP 200

```json
{
  "mapping": {
    "address": "wallet",
    "label": "is_fraud"
  },
  "known_fields": [
    "wallet",
    "in_degree",
    "out_degree",
    "... 15 more items"
  ]
}
```

### Export a dataset (first lines)

```bash
curl -s -H "X-API-Key: ws_demo_keane_payments" http://localhost:8000/api/export/5.csv | head -3
```

HTTP 

```
address,out_degree,in_degree,tx_out_count,tx_in_count,age_seconds,median_hop_gap_s,funder,shared_funder_count,first_seen,same_second_cohort,top_dest_share,pass_through_ratio,label,role,pattern,scenario_id,value_in
W0000001,2.0,0.0,2.0,0.0,251,,,,1765160670,2,0.5,,1,source,peel_chain,1,0.0
W0000002,2.0,1.0,2.0,1.0,852,294.0,W0000001,2.0,1765160670,2,0.5,,1,mule,peel_chain,1,86361.67825101517
```

### Real devnet run

```bash
curl -s -H "X-API-Key: ws_demo_keane_payments" http://localhost:8000/api/devnet/latest
```

HTTP 200

```json
{
  "transactions": [
    {
      "timestamp": 1796479284,
      "from_wallet": "DXgFiWydUJtBBkvrn8uGHdNRbu87itBG2Q7wy4coekLb",
      "to_wallet": "7o1bikWe6TsjQGVauRwZTW39KXt6eNKo1BGj8dQusu2c",
      "amount": 0.002,
      "tx_id": "8fErSqSeXXg5YhiD56RydaRxu9gMUq3sSGTZbdcanLmqTyJveBScppwpvZdN3STQjjJPykA3jh34sgtspKKJLoj"
    },
    {
      "timestamp": 1796479284,
      "from_wallet": "DXgFiWydUJtBBkvrn8uGHdNRbu87itBG2Q7wy4coekLb",
      "to_wallet": "HxWmdi8tBvS5xbJmdE3AZJK6BjpM6SLQfUekHd6cb49A",
      "amount": 0.002,
      "tx_id": "8fErSqSeXXg5YhiD56RydaRxu9gMUq3sSGTZbdcanLmqTyJveBScppwpvZdN3STQjjJPykA3jh34sgtspKKJLoj"
    },
    {
      "timestamp": 1796479284,
      "from_wallet": "DXgFiWydUJtBBkvrn8uGHdNRbu87itBG2Q7wy4coekLb",
      "to_wallet": "B4kWHK2QYij47chAzur93tHt1jegq7n7kXLFJ4yXiyHL",
      "amount": 0.002,
      "tx_id": "8fErSqSeXXg5YhiD56RydaRxu9gMUq3sSGTZbdcanLmqTyJveBScppwpvZdN3STQjjJPykA3jh34sgtspKKJLoj"
    },
    "... 21 more items"
  ],
  "scores": [
    {
      "wallet": "7o1bikWe6TsjQGVauRwZTW39KXt6eNKo1BGj8dQusu2c",
      "fraud_score": 0.999666,
      "flagged": true
    },
    {
      "wallet": "HxWmdi8tBvS5xbJmdE3AZJK6BjpM6SLQfUekHd6cb49A",
      "fraud_score": 0.999666,
      "flagged": true
    },
    {
      "wallet": "B4kWHK2QYij47chAzur93tHt1jegq7n7kXLFJ4yXiyHL",
      "fraud_score": 0.999666,
      "flagged": true
    },
    "... 11 more items"
  ],
  "flagged": 14,
  "total": 14,
  "tx_links": [
    "https://explorer.solana.com/tx/8fErSqSeXXg5YhiD56RydaRxu9gMUq3sSGTZbdcanLmqTyJveBScppwpvZdN3STQjjJPykA3jh34sgtspKKJLoj?cluster=devnet",
    "https://explorer.solana.com/tx/2ejghNPkETkW6KdoxQewVBoCYtMo7FkmLUJ7jAjKFduK7TMWugz8YN9EQt2p1oWe1jG5qwdqFCUyzwdbVrMph5t1?cluster=devnet",
    "https://explorer.solana.com/tx/2joKUA1xJuBPSZ5D3HzBTVbY7fCdx4KQkiU1Kh9Je8EdHgSJ4eZQGAuQL7zKTtrm8k2NaQ7D9GzmvvWQgbs48T4m?cluster=devnet",
    "... 1 more items"
  ],
  "source": "devnet_scores.csv"
}
```

### Re-score devnet with a trained model

```bash
curl -s -X POST -H "X-API-Key: ws_demo_keane_payments" -H 'Content-Type: application/json' http://localhost:8000/api/devnet/score -d '{"model_name":"starter-proof-v2"}'
```

HTTP 200

```json
{
  "model_name": "starter-proof-v2",
  "scores": [
    {
      "wallet": "DXgFiWydUJtBBkvrn8uGHdNRbu87itBG2Q7wy4coekLb",
      "fraud_score": 0.984932,
      "flagged": true
    },
    {
      "wallet": "7o1bikWe6TsjQGVauRwZTW39KXt6eNKo1BGj8dQusu2c",
      "fraud_score": 0.971992,
      "flagged": true
    },
    {
      "wallet": "HxWmdi8tBvS5xbJmdE3AZJK6BjpM6SLQfUekHd6cb49A",
      "fraud_score": 0.971992,
      "flagged": true
    },
    "... 11 more items"
  ],
  "flagged": 13,
  "total": 14
}
```

### Summary for the landing page

```bash
curl -s -H "X-API-Key: ws_demo_keane_payments" http://localhost:8000/api/summary
```

HTTP 200

```json
{
  "private_mode": true,
  "n_exams": 5,
  "demo_seed": 42,
  "models": {
    "A": {
      "name": "A: trained on unrandomised data",
      "practice": 100.0,
      "exam": 2.1,
      "exam_min": 0.6,
      "exam_max": 4.2,
      "exam_runs": [
        4.2,
        0.6,
        1.3,
        "... 2 more items"
      ],
      "n_exams": 5,
      "escape_rate": 0.979,
      "false_alarm_rate": 0.0,
      "overfit_gap": 97.9,
      "escaped_value": 7933315.67,
      "top_features": [
        "age_seconds",
        "in_degree",
        "same_second_cohort"
      ],
      "hints": [
        "Weak on fan_out_fan_in (9% caught): generate targeted training data",
        "Weak on peel_chain (0% caught): generate targeted training data",
        "Missing many mule wallets: train on randomised timing and sizes, and use shared_funder_count + top_dest_share (they survive hidden amounts).",
        "... 1 more items"
      ],
      "coverage": [
        {
          "pattern": "fan_out_fan_in",
          "wallets": 12225,
          "caught": 0.093,
          "escaped_value_share": 0.934
        },
        {
          "pattern": "peel_chain",
          "wallets": 720,
          "caught": 0.001,
          "escaped_value_share": 1.0
        }
      ],
      "precision": 1.0,
      "recall": 0.1161,
      "f1": 0.2081,
      "accuracy": 0.6317,
      "confusion": {
        "tp": 344,
        "fp": 0,
        "tn": 4147,
        "fn": 2618
      },
      "pr_curve": [
        {
          "threshold": 0.025,
          "precision": 0.9785,
          "recall": 0.154
        },
        {
          "threshold": 0.075,
          "precision": 0.9805,
          "recall": 0.1529
        },
        {
          "threshold": 0.125,
          "precision": 0.9838,
          "recall": 0.1431
        },
        "... 17 more items"
      ],
      "feature_importance": [
        {
          "feature": "age_seconds",
          "weight": 0.985
        },
        {
          "feature": "in_degree",
          "weight": 0.0114
        },
        {
          "feature": "same_second_cohort",
          "weight": 0.0029
        },
        "... 6 more items"
      ],
      "score_hist": {
        "bins": [
          0.0,
          0.05,
          0.1,
          "... 18 more items"
        ],
        "fraud": [
          2509,
          17,
          12,
          "... 17 more items"
        ],
        "honest": [
          4137,
          3,
          0,
          "... 17 more items"
        ]
      }
    },
    "B": {
      "name": "B: trained on randomised data",
      "practice": 99.8,
      "exam": 92.4,
      "exam_min": 86.4,
      "exam_max": 97.6,
      "exam_runs": [
        86.4,
        95.0,
        96.0,
        "... 2 more items"
      ],
      "n_exams": 5,
      "escape_rate": 0.073,
      "false_alarm_rate": 0.0031,
      "overfit_gap": 7.4,
      "escaped_value": 587289.05,
      "top_features": [
        "median_hop_gap_s",
        "shared_funder_count",
        "tx_in_count"
      ],
      "hints": [
        "Private mode: amount-based features are blind. Rely on network shape and timing."
      ],
      "coverage": [
        {
          "pattern": "fan_out_fan_in",
          "wallets": 12225,
          "caught": 0.896,
          "escaped_value_share": 0.237
        },
        {
          "pattern": "peel_chain",
          "wallets": 720,
          "caught": 1.0,
          "escaped_value_share": 0.0
        }
      ],
      "precision": 0.9958,
      "recall": 0.9666,
      "f1": 0.981,
      "accuracy": 0.9844,
      "confusion": {
        "tp": 2863,
        "fp": 12,
        "tn": 4135,
        "fn": 99
      },
      "pr_curve": [
        {
          "threshold": 0.025,
          "precision": 0.9888,
          "recall": 0.9878
        },
        {
          "threshold": 0.075,
          "precision": 0.9915,
          "recall": 0.9804
        },
        {
          "threshold": 0.125,
          "precision": 0.9938,
          "recall": 0.9774
        },
        "... 17 more items"
      ],
      "feature_importance": [
        {
          "feature": "median_hop_gap_s",
          "weight": 0.4439
        },
        {
          "feature": "shared_funder_count",
          "weight": 0.3376
        },
        {
          "feature": "tx_in_count",
          "weight": 0.0569
        },
        "... 6 more items"
      ],
      "score_hist": {
        "bins": [
          0.0,
          0.05,
          0.1,
          "... 18 more items"
        ],
        "fraud": [
          49,
          14,
          10,
          "... 17 more items"
        ],
        "honest": [
          4120,
          8,
          1,
          "... 17 more items"
        ]
      }
    }
  },
  "latest_run": {
    "run_id": 4,
    "created_at": "2026-12-05T15:20:47+00:00",
    "model_id": 5,
    "model_name": "starter-proof-v2",
    "practice": 99.9,
    "overfit_gap": 16.1,
    "runs_requested": null,
    "exam_id": "HGR1AxQciQndDwN6c7T2CQ",
    "redmule_score": 83.8,
    "escape_rate": 0.16,
    "false_alarm_rate": 0.002,
    "escaped_value": 1414593.67,
    "coverage": [
      {
        "pattern": "fan_out_fan_in",
        "wallets": 1997,
        "caught": 0.941,
        "caught_pct": 94.1,
        "escaped_value_share": 0.28
      },
      {
        "pattern": "peel_chain",
        "wallets": 114,
        "caught": 1.0,
        "caught_pct": 100.0,
        "escaped_value_share": 0.0
      },
      {
        "pattern": "structuring",
        "wallets": 325,
        "caught": 0.625,
        "caught_pct": 62.5,
        "escaped_value_share": 0.585
      }
    ],
    "hints": [
      "Weak on structuring (62% caught): generate targeted training data",
      "Private mode: amount-based features are blind. Rely on network shape and timing."
    ],
    "precision": 0.9959,
    "recall": 0.9019,
    "f1": 0.9466,
    "accuracy": 0.964,
    "confusion": {
      "tp": 2197,
      "fp": 9,
      "tn": 4447,
      "fn": 239
    },
    "pr_curve": [
      {
        "threshold": 0.025,
        "precision": 0.9807,
        "recall": 0.9807
      },
      {
        "threshold": 0.075,
        "precision": 0.989,
        "recall": 0.9589
      },
      {
        "threshold": 0.125,
        "precision": 0.991,
        "recall": 0.9458
      },
      "... 17 more items"
    ],
    "score_hist": {
      "bins": [
        0.0,
        0.05,
        0.1,
        "... 18 more items"
      ],
      "fraud": [
        83,
        35,
        27,
        "... 17 more items"
      ],
      "honest": [
        4427,
        6,
        5,
        "... 17 more items"
      ]
    },
    "threshold": 0.5,
    "time_to_detect": {
      "median_seconds_before_cashout": 32565.0,
      "caught_before_cashout_share": 1.0
    },
    "runs": 1,
    "score_mean": 83.8,
    "score_min": 83.8,
    "score_max": 83.8,
    "sub_scores": [
      {
        "sub_id": "sub_1",
        "redmule_score": 83.8,
        "escape_rate": 0.16,
        "false_alarm_rate": 0.002
      }
    ],
    "n_wallets": 6892,
    "private_mode": true,
    "attempts_left": 26,
    "scored_at": "2026-12-05T15:20:47.914224Z"
  },
  "runs_count": 4,
  "live": {
    "model_id": 5,
    "model_name": "starter-proof-v2",
    "redmule_score": 83.8,
    "escape_rate": 0.16,
    "false_alarm_rate": 0.002,
    "escaped_value": 1414593.67,
    "overfit_gap": 16.1,
    "practice": 99.9,
    "coverage": [
      {
        "pattern": "fan_out_fan_in",
        "wallets": 1997,
        "caught": 0.941,
        "caught_pct": 94.1,
        "escaped_value_share": 0.28
      },
      {
        "pattern": "peel_chain",
        "wallets": 114,
        "caught": 1.0,
        "caught_pct": 100.0,
        "escaped_value_share": 0.0
      },
      {
        "pattern": "structuring",
        "wallets": 325,
        "caught": 0.625,
        "caught_pct": 62.5,
        "escaped_value_share": 0.585
      }
    ],
    "time_to_detect": {
      "median_seconds_before_cashout": 32565.0,
      "caught_before_cashout_share": 1.0
    },
    "runs": 1,
    "score_mean": 83.8,
    "score_min": 83.8,
    "score_max": 83.8,
    "private_mode": true,
    "n_wallets": 6892,
    "run_id": 4,
    "created_at": "2026-12-05T15:20:47+00:00",
    "score": 83.8
  },
  "source": "api"
}
```
