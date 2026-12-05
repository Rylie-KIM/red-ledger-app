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
    assert w["fan_out_fan_in"] == pytest.approx(0.1 / 1.7)
    assert w["peel_chain"] == pytest.approx(0.6 / 1.7)
    assert w["structuring"] == pytest.approx(1.0 / 1.7)  # absent from coverage => treated as never caught
    missing = focus_weights([cov[0]])
    assert missing["peel_chain"] == pytest.approx(1.0 / 2.1)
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


def test_structuring_only_when_requested():
    for pats in (None, {"fan_out_fan_in": 1, "peel_chain": 1}):
        _, df = dataset(7, True, True, 30, 5, True, patterns=pats)
        assert "structuring" not in set(df["pattern"])
    _, df = dataset(7, True, False, 12, 4, True, patterns={"structuring": 1})
    fraud = df[df["is_fraud"] == 1]
    assert set(fraud["pattern"]) == {"structuring"}
    assert set(fraud["role"]) == {"source", "mule", "collector"}
    assert redmule.EXAM_PATTERNS == PATTERNS and "structuring" in PATTERNS


def test_make_exam_default_identical_and_mixed():
    tx1, df1 = make_exam(99, private=True, n_fraud=5, n_honest=5)
    tx2, df2 = dataset(99, True, True, 5, 5, True)
    pd.testing.assert_frame_equal(tx1, tx2)
    pd.testing.assert_frame_equal(df1, df2)
    _, df3 = make_exam(99, True, 30, 5, patterns={"fan_out_fan_in": .5, "peel_chain": .25, "structuring": .25})
    assert "structuring" in set(df3["pattern"])


def test_gen_accepts_private():
    g = redmule.Gen(1, True, private=True)
    assert g.private is True


def test_time_to_detect_keys_and_ranges():
    tx, df = dataset(11, True, False, 8, 4, True, patterns={"fan_out_fan_in": 1, "structuring": 1})
    perfect = (df["is_fraud"] == 1).astype(float)
    t = redmule.time_to_detect(tx, df, perfect)
    assert set(t) == {"median_seconds_before_cashout", "caught_before_cashout_share"}
    assert 0 < t["caught_before_cashout_share"] <= 1 and t["median_seconds_before_cashout"] > 0
    none = redmule.time_to_detect(tx, df, pd.Series(0.0, index=df.index))
    assert none == {"median_seconds_before_cashout": None, "caught_before_cashout_share": 0.0}


def test_coverage_has_caught_pct():
    _, df = dataset(1, False, False, 4, 4, True)
    cov = redmule.coverage([df], [(df["is_fraud"] == 1).astype(float)])
    assert cov and all(c["caught"] == 1.0 and c["caught_pct"] == 100.0 for c in cov)


def test_generate_focused_respects_weights():
    _, df = redmule.generate_focused({"structuring": 1}, 10, seed=5)
    assert set(df.loc[df["is_fraud"] == 1, "pattern"]) == {"structuring"}
    _, df = redmule.generate_focused(["peel_chain", "structuring"], 40, seed=5)
    assert set(df.loc[df["is_fraud"] == 1, "pattern"]) == {"peel_chain", "structuring"}
    _, a = redmule.generate_focused({"peel_chain": 1}, 6, seed=3)
    _, b = redmule.generate_focused({"peel_chain": 1}, 6, seed=3)
    pd.testing.assert_frame_equal(a, b)


def test_focus_weights_cover_structuring():
    w = focus_weights([dict(pattern="fan_out_fan_in", wallets=1, caught=1.0, escaped_value_share=0)])
    assert set(w) == set(PATTERNS) and sum(w.values()) == pytest.approx(1.0)


def test_train_xgb_and_score_devnet(tmp_path):
    _, df = dataset(1, True, False, 6, 6, True)
    model, feats, practice, fi = redmule.train_xgb(df, private=True)
    assert feats == feature_list(True) and 0 <= practice <= 100
    assert [x["feature"] for x in fi] and set(fi[0]) == {"feature", "weight"}
    p = tmp_path / "tx.csv"
    pd.DataFrame(dict(timestamp=[1, 2, 3], from_wallet=["A", "A", "B"], to_wallet=["B", "C", "C"],
                      amount=[1.0, 1.0, 1.0])).to_csv(p, index=False)
    rows = redmule.score_devnet(str(p), model, feats, True)
    assert {r["wallet"] for r in rows} == {"A", "B", "C"}
    for r in rows:
        assert r["explorer_url"] == f"https://explorer.solana.com/address/{r['wallet']}?cluster=devnet"
        assert isinstance(r["flagged"], bool) and 0 <= r["fraud_score"] <= 1


def test_leaking_features():
    assert redmule.leaking_features([dict(feature="a", weight=.5), dict(feature="b", weight=.5)]) == []
    h = redmule.leaking_features([dict(feature="same_second_cohort", weight=.9), dict(feature="b", weight=.1)])
    assert h == ["Model relies on same_second_cohort (90% of weight): likely a simulator quirk"]
