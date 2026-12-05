"""
RedMule core: synthetic Solana-style fraud data, practice vs hidden exam, RedMule Score.

One attack:  fan-out / fan-in structuring (source -> N mule wallets -> 1 collector).
Honest look-alikes: payroll (fan-out), exchange sweep (fan-in), peer-to-peer noise.

Two training regimes:
  Model A  trained on UNRANDOMISED data. The simulator has a quirk (all mule wallets of a
           scenario appear in the same second, fixed timing, fixed sizes). A learns the quirk.
  Model B  trained on RANDOMISED data (domain randomisation). B learns network shape.

The exam is freshly generated from a shifted, harder, randomised generator with a secret seed.
Private mode (default ON) mirrors Helius Privacy Rings: amounts are hidden from the detector.

Run:  python ringer.py                 (private mode on)
      python ringer.py --public        (amounts visible)
Outputs: printed report + results.json (for the score page) + data/*.csv
"""
import argparse, json, os, secrets
import numpy as np
import pandas as pd

from redmule import (FEATURES_PUBLIC, PRIVATE_HIDDEN, Gen, wallet_features, dataset, ringer_score,  # noqa: F401
                     hints, coverage, coverage_hints, dev_metrics, train, score_devnet_tx, feature_list)


def score_devnet(path, feats, private):
    """Train Model B, then score wallets seen in real Solana devnet transfers."""
    _, trainB = dataset(3, randomised=True, hard=False, n_fraud=60, n_honest=60, private=private)
    model = train(trainB, feats)
    tx = pd.read_csv(path)
    f = score_devnet_tx(tx, model, feats, private).set_index("wallet")
    print(f"Scoring {len(tx)} real devnet transfers, {len(f)} wallets (Model B, private={private})\n")
    for w, row in f.iterrows():
        flag = "FLAGGED" if row.fraud_score >= .5 else "ok     "
        print(f"  {flag}  {row.fraud_score:.2f}  {w}  https://explorer.solana.com/address/{w}?cluster=devnet")
    sigs = tx["tx_id"].unique() if "tx_id" in tx else []
    for s_ in sigs:
        print(f"  tx: https://explorer.solana.com/tx/{s_}?cluster=devnet")
    f[["fraud_score"]].to_csv("devnet_scores.csv")
    print("\nSaved devnet_scores.csv")


# ---------------------------------------------------------------- main
N_EXAMS = 5


def generate(n_scenarios, randomised, private):
    """Write one labelled training set to data/ and print a one-line JSON summary (used by the MCP server)."""
    n_fraud = max(1, n_scenarios // 2)
    _, df = dataset(secrets.randbits(32), randomised=randomised, hard=False,
                    n_fraud=n_fraud, n_honest=max(1, n_scenarios - n_fraud), private=private)
    path = f"data/train_{'randomised' if randomised else 'unrandomised'}.csv"
    df.to_csv(path)
    print(json.dumps(dict(path=os.path.abspath(path), wallets=int(len(df)), scenarios=int(n_scenarios),
                          fraud_share=round(float(df["is_fraud"].mean()), 4),
                          private_mode=private, randomised=randomised)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--public", action="store_true", help="show amounts (default: private mode)")
    ap.add_argument("--devnet", help="score real devnet transfers from fanout.mjs (devnet_tx.csv)")
    ap.add_argument("--generate", action="store_true", help="only write a training set to data/ and print JSON")
    ap.add_argument("--n-scenarios", type=int, default=120)
    ap.add_argument("--unrandomised", action="store_true", help="with --generate: fixed-timing simulator data")
    ap.add_argument("--demo-seed", type=int, help="reproducible demo: derive the exam seeds from N (default: fresh secret seeds)")
    args = ap.parse_args()
    private = not args.public
    feats = feature_list(private)
    os.makedirs("data", exist_ok=True)
    if args.devnet:
        return score_devnet(args.devnet, feats, private)
    if args.generate:
        return generate(args.n_scenarios, not args.unrandomised, private)

    print(f"RedMule  |  private mode {'ON (amounts hidden)' if private else 'OFF'}  |  "
          f"{'exam seeds: fresh + secret' if args.demo_seed is None else f'demo seed {args.demo_seed} (reproducible)'}\n")
    _, trainA = dataset(1, randomised=False, hard=False, n_fraud=40, n_honest=40, private=private)
    _, practice = dataset(2, randomised=False, hard=False, n_fraud=15, n_honest=15, private=private)
    _, trainB = dataset(3, randomised=True, hard=False, n_fraud=60, n_honest=60, private=private)
    trainA.to_csv("data/train_unrandomised.csv"); trainB.to_csv("data/train_randomised.csv")
    # K fresh hidden exams, each from its own secret seed; both models sit the same exams
    exams = []
    # default: fresh secret seeds (product behaviour); --demo-seed N makes a recorded demo reproducible
    seeds = ([secrets.randbits(32) for _ in range(N_EXAMS)] if args.demo_seed is None else
             np.random.SeedSequence(args.demo_seed).generate_state(N_EXAMS).tolist())
    for seed in seeds:
        exam_tx, exam = dataset(seed, randomised=True, hard=True,
                                n_fraud=20, n_honest=25, private=private)
        exams.append(exam)
    exam_tx.to_csv("data/exam_transactions.csv", index=False)
    exam.drop(columns=["is_fraud", "role", "pattern", "scenario_id"]).to_csv("data/exam_features_no_labels.csv")

    results = {"private_mode": private, "n_exams": N_EXAMS, "demo_seed": args.demo_seed, "models": {}}
    for name, tr in [("A: trained on unrandomised data", trainA), ("B: trained on randomised data", trainB)]:
        model = train(tr, feats)
        p_score, *_ = ringer_score(practice, pd.Series(model.predict_proba(practice[feats])[:, 1], practice.index))
        runs, all_scores = [], []
        for ex in exams:
            ex_scores = pd.Series(model.predict_proba(ex[feats])[:, 1], ex.index)
            runs.append(ringer_score(ex, ex_scores)); all_scores.append(ex_scores)
        # caught_pct is left out so results.json stays byte-identical to the recorded demo
        cov = [{k: v for k, v in c.items() if k != "caught_pct"} for c in coverage(exams, all_scores)]
        hint_list = coverage_hints(cov)
        hint_list = (hint_list + hints(exam_last := exams[-1], ex_scores, private))[:4]
        exam = exams[-1]  # dev metrics and hints come from the last exam run
        scores_all = [r[0] for r in runs]
        e_mean = float(np.mean(scores_all))
        E = float(np.mean([r[1] for r in runs])); F = float(np.mean([r[2] for r in runs]))
        escaped = float(np.mean([r[3] for r in runs]))
        gap = max(0.0, p_score - e_mean)
        top = sorted(zip(feats, model.feature_importances_), key=lambda x: -x[1])[:3]
        print(f"Model {name}")
        print(f"  Practice RedMule Score : {p_score:5.1f}")
        print(f"  EXAM RedMule Score: {e_mean:.1f} (mean of {N_EXAMS} {'fresh' if args.demo_seed is None else 'seeded'} exams, "
              f"range {min(scores_all):.1f}–{max(scores_all):.1f})   (escape {E:.0%}, false alarms {F:.1%})")
        print(f"  Overfit gap            : {gap:5.1f} points")
        print(f"  Fraud value escaped    : ${escaped:,.0f} (mean per exam)")
        print(f"  Top features           : {', '.join(f'{f} ({w:.2f})' for f, w in top)}")
        print(f"  Coverage (pooled over {N_EXAMS} exams):")
        for c in cov:
            print(f"    {c['pattern']:<16} caught {c['caught']:5.0%}   value escaped {c['escaped_value_share']:5.0%}")
        for h in hint_list:
            print(f"  Hint: {h}")
        print()
        results["models"][name[0]] = dict(name=name, practice=round(p_score, 1), exam=round(e_mean, 1),
                                          exam_min=round(min(scores_all), 1), exam_max=round(max(scores_all), 1),
                                          exam_runs=[round(s, 1) for s in scores_all], n_exams=N_EXAMS,
                                          escape_rate=round(E, 3), false_alarm_rate=round(F, 4),
                                          overfit_gap=round(gap, 1), escaped_value=round(escaped, 2),
                                          top_features=[f for f, _ in top],
                                          hints=hint_list, coverage=cov,
                                          **dev_metrics(exam, ex_scores, model, feats))
    with open("results.json", "w") as fh:
        json.dump(results, fh, indent=2)
    print("Saved results.json and data/*.csv  (exam labels never written to disk)")


if __name__ == "__main__":
    main()
