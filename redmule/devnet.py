"""Score wallets seen in real Solana devnet transfers (read-only; never sends transactions)."""
from .features import wallet_features


def score_devnet_tx(tx_df, model, feats, private):
    f = wallet_features(tx_df[["timestamp", "from_wallet", "to_wallet", "amount"]], private)
    f["fraud_score"] = model.predict_proba(f[feats])[:, 1]
    f = f.sort_values("fraud_score", ascending=False)
    return f.reset_index()[["wallet", "fraud_score"]]
