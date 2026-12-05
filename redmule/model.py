"""XGBoost detector: train, predict, persist."""
import json

import pandas as pd
from xgboost import XGBClassifier


def train(df, feats):
    m = XGBClassifier(n_estimators=150, max_depth=4, learning_rate=.15,
                      subsample=.9, eval_metric="logloss", verbosity=0)
    m.fit(df[feats], df["is_fraud"])
    return m


def predict(model, features_df, feats):
    return pd.Series(model.predict_proba(features_df[feats])[:, 1], features_df.index)


def _meta_path(path_json):
    base = path_json[:-5] if path_json.endswith(".json") else path_json
    return base + ".meta.json"


def _model_path(path_json):
    return path_json if path_json.endswith(".json") else path_json + ".json"


def save_model(model, feats, private, path_json, meta=None):
    model.save_model(_model_path(path_json))
    with open(_meta_path(path_json), "w") as fh:
        json.dump(dict(feats=list(feats), private=bool(private), meta=meta or {}), fh, indent=2)


def load_model(path_json):
    model = XGBClassifier()
    model.load_model(_model_path(path_json))
    with open(_meta_path(path_json)) as fh:
        side = json.load(fh)
    return model, side["feats"], side["private"], side.get("meta", {})
