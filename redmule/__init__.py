"""RedMule core: synthetic fraud data, practice vs hidden exam, RedMule Score."""
from .features import FEATURES_PUBLIC, PRIVATE_HIDDEN, feature_list, wallet_features
from .generator import EXAM_PATTERNS, PATTERNS, Gen, dataset, make_exam, practice_set
from .scoring import coverage, dev_metrics, redmule_score, ringer_score, time_to_detect
from .insights import coverage_hints, focus_weights, hints, leaking_features
from .model import load_model, predict, save_model, train
from .training import train_xgb
from .targeted import generate_focused
from .devnet import score_devnet, score_devnet_tx

__all__ = [
    "FEATURES_PUBLIC", "PRIVATE_HIDDEN", "feature_list", "wallet_features",
    "EXAM_PATTERNS", "PATTERNS", "Gen", "dataset", "make_exam", "practice_set",
    "coverage", "dev_metrics", "redmule_score", "ringer_score", "time_to_detect",
    "coverage_hints", "focus_weights", "hints", "leaking_features",
    "load_model", "predict", "save_model", "train", "train_xgb", "generate_focused",
    "score_devnet", "score_devnet_tx",
]
