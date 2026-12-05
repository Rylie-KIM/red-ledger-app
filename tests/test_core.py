import numpy as np
import pandas as pd
import pytest

import redmule
from redmule import (PATTERNS, dataset, feature_list, focus_weights, load_model, make_exam, predict,
                     redmule_score, save_model, train)


def test_make_exam_reproducible_with_fixed_seed():
    tx1, df1 = make_exam(1234, private=True, n_fraud=4, n_honest=4)
    tx2, df2 = make_exam(1234, private=True, n_fraud=4, n_honest=4)
    pd.testing.assert_frame_equal(tx1, tx2)
    pd.testing.assert_frame_equal(df1, df2)
    _, df3 = make_exam(1235, private=True, n_fraud=4, n_honest=4)
    assert not df1.equals(df3)


def test_patterns_none_matches_default():
    _, a = dataset(5, True, False, 6, 4, True)
    _, b = dataset(5, True, False, 6, 4, True, patterns=None)
    pd.testing.assert_frame_equal(a, b)


def test_fan_out_only_has_no_peel_chain():
    _, df = dataset(3, True, False, 20, 5, True, patterns={"fan_out_fan_in": 1})
    fraud = df[df["is_fraud"] == 1]
    assert set(fraud["pattern"]) == {"fan_out_fan_in"}
    assert not (df["pattern"] == "peel_chain").any()


def test_peel_chain_only():
    _, df = dataset(3, True, False, 20, 5, True, patterns={"peel_chain": 1})
    assert set(df.loc[df["is_fraud"] == 1, "pattern"]) == {"peel_chain"}


def test_unrandomised_forces_fan_out():
    _, df = dataset(3, False, False, 10, 5, True, patterns={"peel_chain": 1})
    assert set(df.loc[df["is_fraud"] == 1, "pattern"]) == {"fan_out_fan_in"}


def test_bad_patterns_rejected():
    with pytest.raises(ValueError):
        dataset(3, True, False, 2, 2, True, patterns={"nope": 1})
    with pytest.raises(ValueError):
        dataset(3, True, False, 2, 2, True, patterns={"peel_chain": 0})


def test_focus_weights_floor_and_normalise():
    cov = [dict(pattern="fan_out_fan_in", wallets=10, caught=1.0, escaped_value_share=0.0),
           dict(pattern="peel_chain", wallets=10, caught=0.4, escaped_value_share=0.5)]
    w = focus_weights(cov)
    assert set(w) == set(PATTERNS)
    assert sum(w.values()) == pytest.approx(1.0)
    assert w["fan_out_fan_in"] == pytest.approx(0.1 / 0.7)
    assert w["peel_chain"] == pytest.approx(0.6 / 0.7)
    missing = focus_weights([cov[0]])
    assert missing["peel_chain"] == pytest.approx(1.0 / 1.1)
    assert sum(missing.values()) == pytest.approx(1.0)


def test_save_load_roundtrip(tmp_path):
    feats = feature_list(True)
    _, df = dataset(1, False, False, 6, 6, True)
    model = train(df, feats)
    path = str(tmp_path / "m.json")
    save_model(model, feats, True, path, {"note": "t"})
    m2, feats2, private2, meta = load_model(path)
    assert feats2 == feats and private2 is True and meta == {"note": "t"}
    np.testing.assert_array_equal(predict(model, df, feats).values, predict(m2, df, feats2).values)


def test_redmule_score_bounds():
    _, df = dataset(1, False, False, 4, 4, True)
    zero = pd.Series(0.0, index=df.index)
    score, escape, false_alarm, escaped = redmule_score(df, zero)
    assert escape == pytest.approx(1.0) and false_alarm == 0 and score == pytest.approx(0.0)
    assert escaped == pytest.approx(df.loc[df["is_fraud"] == 1, "value_in"].sum())
    perfect = (df["is_fraud"] == 1).astype(float)
    score, escape, false_alarm, _ = redmule_score(df, perfect)
    assert score == pytest.approx(100.0) and escape == 0 and false_alarm == 0
    assert redmule.ringer_score is redmule_score
