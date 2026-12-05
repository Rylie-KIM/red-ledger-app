#!/usr/bin/env node
// Test detector: good at routing (high fan-out / fan-in), blind to everything else.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const arg = (n) => process.argv[process.argv.indexOf(n) + 1];
const wf = JSON.parse(readFileSync(join(arg("--in"), "wallet_features.json"), "utf8"));
const preds = wf.map((f) => ({ wallet: f.wallet, score: f.out_degree >= 8 && f.kyc_status !== "verified" ? 0.9 : f.in_degree >= 8 && f.cashout_type ? 0.8 : 0.1 }));
writeFileSync(arg("--out"), JSON.stringify(preds));
