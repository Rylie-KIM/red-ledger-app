"""Targeted training data: more scenarios of the patterns an exam showed the model missing."""
import secrets

from .generator import dataset


def generate_focused(weak_patterns, n_scenarios, private=True, seed=None):
    """weak_patterns: {pattern: weight} or a list of patterns (equal weights). Half the scenarios are fraud."""
    patterns = {p: 1.0 for p in weak_patterns} if isinstance(weak_patterns, (list, tuple, set)) else dict(weak_patterns)
    n_fraud = max(1, int(n_scenarios) // 2)
    seed = secrets.randbits(32) if seed is None else seed
    return dataset(seed, randomised=True, hard=False, n_fraud=n_fraud,
                   n_honest=max(1, int(n_scenarios) - n_fraud), private=private, patterns=patterns)
