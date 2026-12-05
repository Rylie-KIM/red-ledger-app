"""RedMule core: synthetic fraud data, practice vs hidden exam, RedMule Score."""
from .features import FEATURES_PUBLIC, PRIVATE_HIDDEN, feature_list, wallet_features
from .generator import PATTERNS, Gen, dataset, make_exam, practice_set
from .scoring import coverage, dev_metrics, redmule_score, ringer_score
from .insights import coverage_hints, focus_weights, hints
from .model import load_model, predict, save_model, train
from .devnet import score_devnet_tx

__all__ = [
    "FEATURES_PUBLIC", "PRIVATE_HIDDEN", "feature_list", "wallet_features",
    "PATTERNS", "Gen", "dataset", "make_exam", "practice_set",
    "coverage", "dev_metrics", "redmule_score", "ringer_score",
    "coverage_hints", "focus_weights", "hints",
    "load_model", "predict", "save_model", "train", "score_devnet_tx",
]
