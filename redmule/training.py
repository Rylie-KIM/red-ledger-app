"""One-call training: XGBoost detector + practice score + feature importance."""
from .features import feature_list
from .generator import practice_set
from .model import load_model, predict, save_model, train  # noqa: F401  (re-exported)
from .scoring import redmule_score


def train_xgb(df, private=True):
    feats = feature_list(private)
    model = train(df, feats)
    practice = practice_set(private)
    practice_score = float(redmule_score(practice, predict(model, practice, feats))[0])
    importance = [dict(feature=f, weight=round(float(w), 4))
                  for f, w in sorted(zip(feats, model.feature_importances_), key=lambda x: -x[1])]
    return model, feats, practice_score, importance
