"""Human-readable hints and targeted-training weights derived from exam results."""
from .generator import PATTERNS


def hints(df, scores, private):
    flagged = scores >= 0.5
    out = []
    hon = df["is_fraud"] == 0
    for pat in ["payroll", "exchange_sweep"]:
        m = hon & (df["pattern"] == pat)
        if m.any() and flagged[m].mean() > .05:
            out.append(f"Too sensitive on honest {pat.replace('_', ' ')} traffic "
                       f"({flagged[m].mean():.0%} flagged): add more honest {pat} examples to training.")
    mules = df["role"] == "mule"
    if mules.any() and (~flagged[mules]).mean() > .2:
        out.append("Missing many mule wallets: train on randomised timing and sizes, and use "
                   "shared_funder_count + top_dest_share (they survive hidden amounts).")
    if private:
        out.append("Private mode: amount-based features are blind. Rely on network shape and timing.")
    return out[:3]


def coverage_hints(cov):
    return [f"Weak on {c['pattern']} ({c['caught']:.0%} caught): generate targeted training data"
            for c in cov if c["caught"] < .7]


def focus_weights(cov, floor=0.1):
    """Weight each pattern by how much of it escaped; patterns absent from coverage count as never caught."""
    caught = {c["pattern"]: float(c["caught"]) for c in cov}
    raw = {p: max(1 - caught.get(p, 0.0), floor) for p in PATTERNS}
    total = sum(raw.values())
    return {p: w / total for p, w in raw.items()}


def leaking_features(feature_importance, share=0.8):
    """Warn when a single feature carries most of the model's weight (usually a generator artefact)."""
    total = sum(float(x["weight"]) for x in feature_importance)
    if total <= 0:
        return []
    return [f"Model relies on {x['feature']} ({float(x['weight']) / total:.0%} of weight): likely a simulator quirk"
            for x in feature_importance if float(x["weight"]) / total > share]
