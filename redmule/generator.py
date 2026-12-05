"""Synthetic Solana-style fraud data: one generator, practice/exam/training sets."""
import numpy as np
import pandas as pd

from .features import wallet_features

PATTERNS = ["fan_out_fan_in", "peel_chain", "structuring"]
EXAM_PATTERNS = PATTERNS


class Gen:
    def __init__(self, seed, randomised, hard=False, patterns=None, private=False):
        self.r = np.random.default_rng(seed)
        self.randomised = randomised
        self.hard = hard          # exam: shifted ranges + slow drip + more camouflage
        self.patterns = None if patterns is None else _normalise_patterns(patterns)
        self.config = dict(seed=seed, randomised=randomised, hard=hard, patterns=self.patterns)
        self.private = bool(private)  # stored only; amounts are hidden at feature time, not generation
        self.tx, self.labels = [], {}
        self.n = 0
        self.t0 = 1_765_000_000

    def wallet(self):
        self.n += 1
        return f"W{self.n:07d}"

    def add(self, ts, a, b, amt):
        self.tx.append((int(ts), a, b, float(amt)))

    def label(self, w, fraud, role, pattern, sid):
        self.labels[w] = (fraud, role, pattern, sid)

    # --- attack: fan-out / fan-in
    def fan_out_fan_in(self, sid):
        r = self.r
        src, col = self.wallet(), self.wallet()
        total = r.uniform(20_000, 200_000)
        if self.randomised:
            n = int(r.integers(5, 400 if self.hard else 250))
            gap_scale = r.uniform(5, 3_000) * (8 if self.hard and r.random() < .5 else 1)
            burst = r.random() < .3  # near-simultaneous fan-in: short hop, all mules forward at once
            if burst:
                gap_scale = r.uniform(5, 60)
        else:
            n, gap_scale, burst = 100, 60, False
        start = self.t0 + r.integers(0, 86_400 * 3)
        self.label(src, 1, "source", "fan_out_fan_in", sid)
        self.label(col, 1, "collector", "fan_out_fan_in", sid)
        for i in range(n):
            m = self.wallet()
            self.label(m, 1, "mule", "fan_out_fan_in", sid)
            amt = total / n * (r.uniform(.6, 1.4) if self.randomised else 1)
            t_in = start + (r.exponential(gap_scale * (.1 if burst else 3)) if self.randomised else 0)
            hop = r.lognormal(np.log(gap_scale), .1 if burst else .8) if self.randomised else gap_scale
            self.add(t_in, src, m, amt)
            k = int(r.integers(1, 4)) if self.randomised else 1
            for j in range(k):  # mule may forward in pieces
                self.add(t_in + hop * (j + 1), m, col, amt * .995 / k)
            if self.randomised and r.random() < .3:  # mule does a little honest-looking noise
                self.add(t_in + r.uniform(0, 5e4), m, self.wallet(), amt * .002)

    # --- attack: peel chain (each hop forwards most of the balance and peels a little to a side wallet)
    def peel_chain(self, sid):
        r = self.r
        src = self.wallet()
        self.label(src, 1, "source", "peel_chain", sid)
        bal = r.uniform(20_000, 200_000)
        t = self.t0 + r.integers(0, 86_400 * 3)
        prev, hops = src, int(r.integers(5, 16))
        for h in range(hops):
            nxt = self.wallet()
            last = h == hops - 1
            self.label(nxt, 1, "collector" if last else "mule", "peel_chain", sid)
            fwd = bal * r.uniform(.90, .97)
            t += r.lognormal(np.log(r.uniform(30, 3_000)), .8)
            self.add(t, prev, nxt, fwd)
            side = self.wallet()
            self.label(side, 1, "mule", "peel_chain", sid)
            self.add(t + r.uniform(1, 600), prev, side, bal - fwd)
            prev, bal = nxt, fwd

    # --- attack: structuring / smurfing (sub-threshold splits to fresh wallets, forwarded to 1-3 cash-out wallets)
    def structuring(self, sid):
        r = self.r
        src = self.wallet()
        self.label(src, 1, "source", "structuring", sid)
        cols = [self.wallet() for _ in range(int(r.integers(1, 4)))]
        for c in cols:
            self.label(c, 1, "collector", "structuring", sid)
        cap = float(r.choice([1_000, 3_000, 5_000, 10_000])) * r.uniform(.9, 1.1)
        n = int(r.integers(15, 120 if self.hard else 80))
        start = self.t0 + r.integers(0, 86_400 * 3)
        span = r.uniform(3_600, 86_400 * (2 if self.hard else 1))   # source drips deposits over hours
        for i in range(n):
            m = self.wallet()
            self.label(m, 1, "mule", "structuring", sid)
            amt = cap * r.uniform(.85, .995)                         # just under the reporting cap
            t_in = start + span * (i / n) + r.uniform(0, 600)
            self.add(t_in, src, m, amt)
            k = int(r.integers(1, len(cols) + 1))
            dests = r.choice(len(cols), size=k, replace=False)
            for j, d in enumerate(dests):
                self.add(t_in + r.uniform(1_800, 4 * 3_600) * (j + 1), m, cols[d], amt * .99 / k)
            for _ in range(int(r.integers(0, 4))):  # small honest-looking spends dilute top_dest_share
                self.add(t_in + r.uniform(0, 5e4), m, self.wallet(), amt * .002)

    # --- honest look-alike: payroll (fan-out, staff then spend slowly to many places)
    def payroll(self, sid):
        r = self.r
        emp = self.wallet()
        self.label(emp, 0, "honest", "payroll", sid)
        n = int(r.integers(20, 300))
        start = self.t0 + r.integers(0, 86_400 * 3)
        for i in range(n):
            s = self.wallet()
            self.label(s, 0, "honest", "payroll", sid)
            pay = r.uniform(1_500, 5_000)
            t = start + r.uniform(0, 600)
            self.add(t, emp, s, pay)
            for _ in range(int(r.integers(2, 8))):
                self.add(t + r.uniform(3_600, 86_400 * 2), s, self.wallet(), pay * r.uniform(.02, .2))

    # --- honest look-alike: exchange sweep (fan-in from deposit wallets with DIFFERENT funders)
    def sweep(self, sid):
        r = self.r
        hot = self.wallet()
        self.label(hot, 0, "honest", "exchange_sweep", sid)
        n = int(r.integers(20, 300))
        start = self.t0 + r.integers(0, 86_400 * 3)
        for i in range(n):
            user, dep = self.wallet(), self.wallet()
            self.label(dep, 0, "honest", "exchange_sweep", sid)
            amt = r.lognormal(6, 1.2)
            t = start + r.uniform(0, 86_400)
            self.add(t, user, dep, amt)
            self.add(t + r.uniform(60, 7_200), dep, hot, amt * .999)

    # --- honest noise: peer to peer
    def p2p(self, sid, k):
        r = self.r
        people = [self.wallet() for _ in range(k)]
        for w in people:
            self.label(w, 0, "honest", "p2p", sid)
        for _ in range(k * 3):
            a, b = r.choice(people, 2, replace=False)
            self.add(self.t0 + r.uniform(0, 86_400 * 4), a, b, r.lognormal(4, 1))

    def _weighted_attack(self, sid):
        if not self.randomised:
            return self.fan_out_fan_in(sid)
        u, acc = self.r.random(), 0.0
        chosen = PATTERNS[-1]
        for p in PATTERNS:
            if self.patterns[p] <= 0:
                continue
            acc += self.patterns[p]
            chosen = p
            if u < acc:
                break
        getattr(self, chosen)(sid)

    def build(self, n_fraud, n_honest):
        sid = 0
        for _ in range(n_fraud):
            sid += 1
            # peel chains only exist in the randomised generator (Model B training and the exam)
            if self.patterns is None:
                (self.peel_chain if self.randomised and self.r.random() < 1 / 3 else self.fan_out_fan_in)(sid)
            else:
                self._weighted_attack(sid)
        for _ in range(n_honest):
            sid += 1
            (self.payroll if self.r.random() < .5 else self.sweep)(sid)
        sid += 1; self.p2p(sid, 400 if self.hard else 200)
        tx = pd.DataFrame(self.tx, columns=["timestamp", "from_wallet", "to_wallet", "amount"])
        lab = pd.DataFrame(
            [(w, *v) for w, v in self.labels.items()],
            columns=["wallet", "is_fraud", "role", "pattern", "scenario_id"])
        return tx, lab


def _normalise_patterns(patterns):
    unknown = set(patterns) - set(PATTERNS)
    if unknown:
        raise ValueError(f"unknown patterns: {sorted(unknown)}; expected subset of {PATTERNS}")
    w = {p: float(patterns.get(p, 0.0)) for p in PATTERNS}
    if any(v < 0 or not np.isfinite(v) for v in w.values()):
        raise ValueError("pattern weights must be finite and >= 0")
    total = sum(w.values())
    if total <= 0:
        raise ValueError("pattern weights must sum to > 0")
    return {p: v / total for p, v in w.items()}


def dataset(seed, randomised, hard, n_fraud, n_honest, private, patterns=None):
    tx, lab = Gen(seed, randomised, hard, patterns).build(n_fraud, n_honest)
    feat = wallet_features(tx, private)
    df = feat.join(lab.set_index("wallet"), how="inner")
    value_in = tx.groupby("to_wallet")["amount"].sum()
    df["value_in"] = value_in.reindex(df.index).fillna(0)
    return tx, df


def make_exam(seed, private, n_fraud=20, n_honest=25, patterns=None):
    """patterns=None keeps the original two-pattern exam byte-identical; pass weights to include structuring."""
    return dataset(seed, randomised=True, hard=True, n_fraud=n_fraud, n_honest=n_honest, private=private,
                   patterns=patterns)


def practice_set(private):
    return dataset(2, randomised=False, hard=False, n_fraud=15, n_honest=15, private=private)[1]
