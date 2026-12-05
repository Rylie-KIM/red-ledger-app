"""Wallet-level features computed from a transfer table."""
import numpy as np
import pandas as pd

FEATURES_PUBLIC = [
    "in_degree", "out_degree", "tx_in_count", "tx_out_count", "age_seconds",
    "median_hop_gap_s", "shared_funder_count", "same_second_cohort",
    "top_dest_share", "pass_through_ratio",
]
PRIVATE_HIDDEN = {"pass_through_ratio"}  # needs amounts


def feature_list(private):
    return [c for c in FEATURES_PUBLIC if not (private and c in PRIVATE_HIDDEN)]


def wallet_features(tx, private):
    out = tx.groupby("from_wallet"); inn = tx.groupby("to_wallet")
    f = pd.DataFrame(index=pd.Index(pd.unique(tx[["from_wallet", "to_wallet"]].values.ravel()), name="wallet"))
    f["out_degree"] = out["to_wallet"].nunique(); f["in_degree"] = inn["from_wallet"].nunique()
    f["tx_out_count"] = out.size(); f["tx_in_count"] = inn.size()
    first_in = inn["timestamp"].min(); first_out = out["timestamp"].min()
    allts = pd.concat([tx[["from_wallet", "timestamp"]].rename(columns={"from_wallet": "w"}),
                       tx[["to_wallet", "timestamp"]].rename(columns={"to_wallet": "w"})])
    span = allts.groupby("w")["timestamp"].agg(["min", "max"])
    f["age_seconds"] = span["max"] - span["min"]
    f["median_hop_gap_s"] = (first_out - first_in)
    # funder = first wallet that paid this wallet
    first_tx = tx.sort_values("timestamp").drop_duplicates("to_wallet").set_index("to_wallet")["from_wallet"]
    f["funder"] = first_tx
    f["shared_funder_count"] = f.groupby("funder")["funder"].transform("size")
    f["first_seen"] = span["min"]
    f["same_second_cohort"] = f.groupby("first_seen")["first_seen"].transform("size")  # simulator quirk lives here
    # how concentrated is outgoing traffic on one destination (by count, works without amounts)
    pair = tx.groupby(["from_wallet", "to_wallet"]).size()
    f["top_dest_share"] = pair.groupby(level=0).max() / out.size()
    if private:
        f["pass_through_ratio"] = np.nan
    else:
        f["pass_through_ratio"] = out["amount"].sum() / inn["amount"].sum()
    return f.fillna({"out_degree": 0, "in_degree": 0, "tx_out_count": 0, "tx_in_count": 0})
