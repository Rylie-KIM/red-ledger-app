"""RedMule Score, per-pattern coverage and wallet-level metrics."""
import numpy as np
import pandas as pd


def redmule_score(df, scores):
    flagged = scores >= 0.5
    fraud = df["is_fraud"] == 1
    fv = df.loc[fraud, "value_in"]
    E = fv[~flagged[fraud]].sum() / max(fv.sum(), 1e-9)          # value-weighted escape
    F = (flagged & ~fraud).sum() / max((~fraud).sum(), 1)        # honest wallets flagged
    return 100 * (1 - E) * (1 - F), E, F, fv[~flagged[fraud]].sum()


ringer_score = redmule_score


def coverage(exams, scores_list):
    """Per fraud pattern, pooled over all exams: share of attacker wallets flagged, share of value escaped."""
    df = pd.concat(exams, ignore_index=True)
    flagged = pd.concat([s >= .5 for s in scores_list], ignore_index=True)
    out = []
    for pat in sorted(df.loc[df["is_fraud"] == 1, "pattern"].unique()):
        m = (df["is_fraud"] == 1) & (df["pattern"] == pat)
        v = df.loc[m, "value_in"]
        caught = round(float(flagged[m].mean()), 3)
        out.append(dict(pattern=pat, wallets=int(m.sum()), caught=caught, caught_pct=round(caught * 100, 1),
                        escaped_value_share=round(float(v[~flagged[m]].sum() / max(v.sum(), 1e-9)), 3)))
    return out

def time_to_detect(tx, df, scores, threshold=.5):
    """How early attacks are noticed, per fraud scenario (tx and df must share wallet ids).

    detect   = earliest first transaction (sent or received) of any attacker wallet in the scenario scored >= threshold
    cash-out = the scenario's last transaction into one of its collector wallets
    A scenario is caught before cash-out when detect < cash-out; the lead time is cash-out - detect seconds.
    median_seconds_before_cashout is the median lead time over scenarios caught before cash-out (None if none);
    caught_before_cashout_share is that count over all fraud scenarios with a collector transaction.
    """
    first_seen = pd.concat([tx[["from_wallet", "timestamp"]].set_axis(["w", "t"], axis=1),
                            tx[["to_wallet", "timestamp"]].set_axis(["w", "t"], axis=1)]).groupby("w")["t"].min()
    last_in = tx.groupby("to_wallet")["timestamp"].max()
    fraud = df[df["is_fraud"] == 1]
    flagged = scores.reindex(fraud.index).fillna(0) >= threshold
    leads, n = [], 0
    for _, g in fraud.groupby("scenario_id"):
        cols = g.index[g["role"] == "collector"]
        cash = last_in.reindex(cols).max()
        if pd.isna(cash):
            continue
        n += 1
        hit = g.index[flagged.reindex(g.index).values]
        if len(hit) == 0:
            continue
        detect = first_seen.reindex(hit).min()
        if detect < cash:
            leads.append(float(cash - detect))
    return {"median_seconds_before_cashout": float(np.median(leads)) if leads else None,
            "caught_before_cashout_share": round(len(leads) / n, 4) if n else 0.0}


def dev_metrics(df, scores, model=None, feats=None):
    """Wallet-level classification metrics on the exam set (threshold 0.5)."""
    y = df["is_fraud"].values == 1
    s = scores.values
    pred = s >= 0.5
    tp, fp = int((pred & y).sum()), int((pred & ~y).sum())
    tn, fn = int((~pred & ~y).sum()), int((~pred & y).sum())
    prec = tp / (tp + fp) if tp + fp else 0.0
    rec = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * prec * rec / (prec + rec) if prec + rec else 0.0
    pr = []
    for t in np.linspace(0.025, 0.975, 20):
        pt = s >= t
        tpt = int((pt & y).sum()); fpt = int((pt & ~y).sum())
        pr.append(dict(threshold=round(float(t), 3),
                       precision=round(tpt / (tpt + fpt), 4) if tpt + fpt else 1.0,
                       recall=round(tpt / max(int(y.sum()), 1), 4)))
    bins = np.linspace(0, 1, 21)
    out = dict(
        precision=round(prec, 4), recall=round(rec, 4), f1=round(f1, 4),
        accuracy=round((tp + tn) / len(y), 4),
        confusion=dict(tp=tp, fp=fp, tn=tn, fn=fn),
        pr_curve=pr)
    if model is not None:
        out["feature_importance"] = [dict(feature=f, weight=round(float(w), 4)) for f, w in
                                     sorted(zip(feats, model.feature_importances_), key=lambda x: -x[1])]
    out["score_hist"] = dict(bins=[round(float(b), 2) for b in bins],
                             fraud=np.histogram(s[y], bins)[0].tolist(),
                             honest=np.histogram(s[~y], bins)[0].tolist())
    return out
