# RedMule: results and evidence

The numbers behind the README, with their caveats.

[Back to the README](../README.md)

## Tests

(`make test`, run on the final code): **63 pytest tests passed** (18 core, 22 exam server, 23 workspace API). The MCP test client passed in local-fallback mode, and again in API mode against the live servers, with 9 tool calls. `scripts/integration_test.py` also passed, and every endpoint is shown with its real output in [`docs/API_PROOF.md`](API_PROOF.md). The TypeScript `packages/` workspace passes its own **31 vitest tests** (`pnpm test`) on the same merged code.

## The result in one table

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

Model B's weak spot is fan-out / fan-in: it catches 90% of those wallets, yet 24% of the fraud *value* still escapes. That's the gap RedMule tells you to train on next. Its 100% on peel chains is not evidence of generalisation, because peel chains were in its training data.

## Workbench: the sample case, iteration by iteration

The Workbench tab runs on a separate sample set (post-drain dispersal, generated with LiteSVM). Case T01 has 704 wallets, 251 of them fraud. Values show "–" until you press **Run exam** or **Auto mode**. Threshold 0.50:

| Step | Change | Precision | Recall | Missed |
| --- | --- | ---: | ---: | ---: |
| Baseline | Fixed rule, no training | 93.0% | 79.3% | 52 |
| Iteration 1 | XGBoost on connection counts | 79.9% | 87.3% | 32 |
| Iteration 2 | + shared funder, wallet age, KYC | 90.6% | 84.1% | 40 |
| Iteration 3 | + timing and pass-through | 99.6% | 94.8% | 13 |
| Iteration 4 | Larger training set (train_v2) | 98.8% | 97.2% | 7 |

<sub>Read these with care: the data is synthetic, and features are computed over each wallet's full history, so they include information a live detector wouldn't have yet. The models are trained beforehand; the page replays their scores. The Tests, Run history and drain-analytics panels in the Workbench are illustrative samples, not measured results.</sub>

## The loop that fixes it

The score is only half the product. Finding the gap and closing it is the other half:

```
 run hidden exam  →  coverage shows the weakest pattern  →  generate data weighted towards it  →  retrain  →  fresh hidden exam
```

<img src="images/dashboard.jpg" alt="The RedMule dashboard after three real loops: starter model runs at 40.0, 29.0 and 38.1, retrained models at 73.0, 83.8 and 83.5; coverage shows peel chain 100% caught and structuring as the weakest pattern at 62%" width="100%">

<sub>The live dashboard after three real loops in one workspace (runs #1–#6). Each pair is the starter model, then the same model after <b>Generate targeted data → Retrain</b>: 40.0 → 73.0, 29.0 → 83.8, 38.1 → 83.5. Coverage now flags <b>structuring</b> as the weakest pattern, so that is what the next round targets.</sub>

Real numbers from those loops. Every exam is freshly generated with a secret seed and mixes three attack patterns (50% fan-out / fan-in, 25% peel chain, 25% structuring):

| Loop | Before: RedMule Score (peel chain / structuring caught) | After one round of targeted data + retrain |
| --- | --- | --- |
| `scripts/integration_test.py` | 40.0 (0.0% / 64.6%) | **73.0** (100.0% / 71.6%) |
| `docs/API_PROOF.md` | 29.0 (0.0% / 55.6%) | **83.8** (100.0% / 62.5%) |
| Dashboard buttons (headless click-through) | 38.1 (0% / —) | **83.5** (100% / 62.0%) |
| MCP tools (`demo-ui/mcp_session.json`) | 43.1 (0% / 60.2%) | **95.3** (100% / 84.8%) |

<sub>"—" means that run's structuring rate wasn't recorded separately.</sub>

- **The starter model never saw a peel chain, and it catches none.** One focused round, weighted by miss rate, closes that gap every time.
- **Structuring is the next weak spot.** It improves less (for example 64.6% → 71.6%) because the targeted set puts only about a quarter of its weight on it. The dashboard now marks it weakest and puts 66% of the next round on it.
- **Fan-out / fan-in can dip a few points** (for example 97.4% → 94.7%). That's within the run-to-run spread, but it isn't proof nothing regresses.
- **Each report also measures time to detect.** In the MCP session the retrained model caught 100% of fraud scenarios before cash-out, a median of about 8 hours ahead.

## Real Solana devnet run

We ran the laundering pattern for real: **1 source → 12 temporary mule wallets → 1 collector**, 0.002 devnet SOL per mule (`fanout.mjs`). Model B then scored those wallets from the raw transfers (`ringer.py --devnet`). It flagged **14 of 14**: all 12 mules, the collector and the source.

- Fan-out (12 transfers): [`8fErSq…KKJLoj`](https://explorer.solana.com/tx/8fErSqSeXXg5YhiD56RydaRxu9gMUq3sSGTZbdcanLmqTyJveBScppwpvZdN3STQjjJPykA3jh34sgtspKKJLoj?cluster=devnet)
- Fan-in (4 transfers each): [`2ejghN…Mph5t1`](https://explorer.solana.com/tx/2ejghNPkETkW6KdoxQewVBoCYtMo7FkmLUJ7jAjKFduK7TMWugz8YN9EQt2p1oWe1jG5qwdqFCUyzwdbVrMph5t1?cluster=devnet) · [`2joKUA…gbs48T4m`](https://explorer.solana.com/tx/2joKUA1xJuBPSZ5D3HzBTVbY7fCdx4KQkiU1Kh9Je8EdHgSJ4eZQGAuQL7zKTtrm8k2NaQ7D9GzmvvWQgbs48T4m?cluster=devnet) · [`4YwBy4…t1c9be3yrfXmWcz8h`](https://explorer.solana.com/tx/4YwBy4GMArPVhVYMXLievLF5FpU5yKkZPnbe8n5GUp24o7x4mTGXGpQbmJtzyVzy4rkZ829t1c9be3yrfXmWcz8h?cluster=devnet)

> **An honest caveat.** An earlier Model B flagged only the 12 mules and missed the collector. We then added "burst" fan-in timing to the randomised generator, and kept the change only because it also raised the hidden-exam mean (92.2 → 92.4 on seed 42; 90.4 → 92.8 averaged over seeds 42, 7 and 123). Because we changed the generator after seeing this devnet result, the 14 / 14 is **not an independent test**. It shows the model now covers this timing shape.

## Demo

**20-second demo:** [`video/redmule_linkedin_20s.mp4`](../video/redmule_linkedin_20s.mp4)

**Auto mode (current UI):** [`docs/media/redmule-auto-mode.mp4`](media/redmule-auto-mode.mp4)

<a href="media/redmule-auto-mode.mp4"><img src="media/redmule-auto-mode.gif" alt="Auto mode in the RedMule Workbench: the wallet graph, five trained models in turn, and precision and recall charted by iteration" width="100%"></a>

<sub>Each iteration is a really trained model, trained beforehand and replayed.</sub>

**Earlier 2-minute video with voice-over** (shows the previous UI): [`docs/media/redmule-demo.mp4`](media/redmule-demo.mp4)

The narration in the demo video is voiced with **[ElevenLabs](https://elevenlabs.io)**. The product itself has no voice feature. An in-app voice is on the roadmap in [`docs/VISION.md`](VISION.md).

