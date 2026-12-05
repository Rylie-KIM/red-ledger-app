// Adapter templates handed to the developer's coding agent by `connect_detector`. The agent copies
// one, wires it to the team's real detector, and RedMule checks it with `validate_harness`.
// Embedded as strings so they survive bundling into the MCP server.

export const PYTHON_ADAPTER = `#!/usr/bin/env python3
"""RedMule adapter: wraps OUR detector so it satisfies the RedMule detector contract.

    python redmule_adapter.py --in <input_dir> --out <predictions_file>

<input_dir> holds RedMule's canonical files for ALL data released so far:
  transactions.csv / .json, wallet_features.csv / .json, manifest.json
Write a JSON array [{"wallet": "<pubkey>", "score": 0.0-1.0}] to <predictions_file>.
score >= 0.5 means flagged. Wallets you don't list count as 0. Stay stateless and fast (< 5 s).
Never hard-code wallets, mints, amounts or scenario ids from RedMule data.
"""
import argparse, json, os
import pandas as pd


def to_our_format(tx: pd.DataFrame, wf: pd.DataFrame):
    # TODO(agent): rename / transform RedMule columns into what our detector expects.
    # e.g. tx = tx.rename(columns={"from_wallet": "sender", "to_wallet": "recipient"})
    return tx, wf


def run_our_detector(tx: pd.DataFrame, wf: pd.DataFrame):
    # TODO(agent): call the real detector here (load the model / rules engine / client) and return
    # whatever it natively returns (risk scores, decisions, alerts...).
    raise NotImplementedError("wire this to the team's detector")


def to_redmule_predictions(native) -> list:
    # TODO(agent): convert native output into [{"wallet": str, "score": float in [0, 1]}].
    # Decisions: block -> 1.0, review -> 0.6, allow -> 0.0. Scores on 0-100 -> divide by 100.
    raise NotImplementedError


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="inp", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    tx = pd.read_csv(os.path.join(a.inp, "transactions.csv"))
    wf = pd.read_csv(os.path.join(a.inp, "wallet_features.csv"))
    tx, wf = to_our_format(tx, wf)
    preds = to_redmule_predictions(run_our_detector(tx, wf))
    with open(a.out, "w") as f:
        json.dump(preds, f)


if __name__ == "__main__":
    main()
`;

export const NODE_ADAPTER = `#!/usr/bin/env node
// RedMule adapter: wraps OUR detector so it satisfies the RedMule detector contract.
//   node redmule_adapter.mjs --in <input_dir> --out <predictions_file>
// Reads RedMule's canonical files, writes [{ wallet, score }] with score in [0, 1] (>= 0.5 = flagged).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const arg = (name) => process.argv[process.argv.indexOf(name) + 1];
const inDir = arg("--in");
const outFile = arg("--out");

const transactions = JSON.parse(readFileSync(join(inDir, "transactions.json"), "utf8"));
const walletFeatures = JSON.parse(readFileSync(join(inDir, "wallet_features.json"), "utf8"));

// TODO(agent): map RedMule columns to our detector's inputs and call it.
// const native = await ourDetector.score(toOurFormat(transactions, walletFeatures));
// TODO(agent): convert native output to RedMule predictions.
// const predictions = native.map((r) => ({ wallet: r.address, score: r.risk / 100 }));
const predictions = [];

writeFileSync(outFile, JSON.stringify(predictions));
`;

export const HTTP_SERVICE_ADAPTER = `#!/usr/bin/env python3
"""RedMule adapter for a detector that runs as an HTTP service (ours or a vendor's).

    python redmule_http_adapter.py --in <input_dir> --out <predictions_file>

Reads RedMule's canonical files, POSTs them to OUR scoring endpoint in OUR request format, and
converts the response back to [{"wallet", "score"}]. Keep secrets in env vars, never in code.
"""
import argparse, json, os, urllib.request
import pandas as pd

ENDPOINT = os.environ.get("DETECTOR_URL", "http://localhost:9000/score")  # TODO(agent)
TOKEN = os.environ.get("DETECTOR_TOKEN", "")


def build_request(tx: pd.DataFrame, wf: pd.DataFrame) -> dict:
    # TODO(agent): shape the payload the service expects.
    return {"transactions": tx.to_dict(orient="records"), "wallets": wf.to_dict(orient="records")}


def parse_response(body: dict) -> list:
    # TODO(agent): map the service's response to RedMule predictions.
    return [{"wallet": r["address"], "score": float(r["risk"]) / 100} for r in body.get("results", [])]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="inp", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    tx = pd.read_csv(os.path.join(a.inp, "transactions.csv"))
    wf = pd.read_csv(os.path.join(a.inp, "wallet_features.csv"))
    req = urllib.request.Request(ENDPOINT, data=json.dumps(build_request(tx, wf), default=str).encode(),
                                 headers={"content-type": "application/json", "authorization": f"Bearer {TOKEN}"})
    with urllib.request.urlopen(req, timeout=30) as r:
        preds = parse_response(json.load(r))
    with open(a.out, "w") as f:
        json.dump(preds, f)


if __name__ == "__main__":
    main()
`;

export const ADAPTER_TEMPLATES = {
  "redmule_adapter.py": PYTHON_ADAPTER,
  "redmule_adapter.mjs": NODE_ADAPTER,
  "redmule_http_adapter.py": HTTP_SERVICE_ADAPTER,
} as const;
