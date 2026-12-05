"""Score wallets seen in real Solana devnet transfers (read-only; never sends transactions)."""
from .features import wallet_features


def score_devnet_tx(tx_df, model, feats, private):
    f = wallet_features(tx_df[["timestamp", "from_wallet", "to_wallet", "amount"]], private)
    f["fraud_score"] = model.predict_proba(f[feats])[:, 1]
    f = f.sort_values("fraud_score", ascending=False)
    return f.reset_index()[["wallet", "fraud_score"]]


def score_devnet(csv_path, model, feats, private, threshold=.5):
    import pandas as pd
    f = score_devnet_tx(pd.read_csv(csv_path), model, feats, private)
    return [dict(wallet=str(w), fraud_score=float(s), flagged=bool(s >= threshold),
                 explorer_url=f"https://explorer.solana.com/address/{w}?cluster=devnet")
            for w, s in zip(f["wallet"], f["fraud_score"])]
