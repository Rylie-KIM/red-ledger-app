"""Regex scanner for detector source that leaks exam/simulator artefacts."""
from __future__ import annotations

import csv
import re
from functools import lru_cache
from pathlib import Path

DEVNET_CSV = Path(__file__).resolve().parents[2] / "devnet_tx.csv"

RULES: list[tuple[str, re.Pattern]] = [
    ("synthetic wallet id", re.compile(r"\bW\d{7}\b")),
    ("exam wallet id", re.compile(r"\bex_[0-9a-f]{16}\b")),
    ("scenario label reference", re.compile(r"scenario_id|scenario_")),
    ("fraud label reference", re.compile(r"\bis_fraud\b")),
    ("demo seed", re.compile(r"--demo-seed|demo_seed|SeedSequence")),
    ("hard-coded same_second_cohort threshold",
     re.compile(r"same_second_cohort['\"]?\]?\s*(?:[<>]=?|==|!=)\s*\d+(?:\.\d+)?"
                r"|\d+(?:\.\d+)?\s*(?:[<>]=?|==|!=)\s*\S*same_second_cohort")),
    ("magic exact amount", re.compile(r"(?<![\w.])\d+\.\d{6,}\b")),
]


@lru_cache(maxsize=1)
def devnet_addresses() -> frozenset[str]:
    addrs: set[str] = set()
    try:
        with DEVNET_CSV.open(newline="") as fh:
            for row in csv.DictReader(fh):
                for col in ("from_wallet", "to_wallet"):
                    if row.get(col):
                        addrs.add(row[col].strip())
    except OSError:
        pass
    return frozenset(addrs)


def scan_text(path: str, content: str) -> list[dict]:
    findings: list[dict] = []
    addrs = devnet_addresses()
    for lineno, line in enumerate(content.splitlines(), start=1):
        for name, rx in RULES:
            for m in rx.finditer(line):
                findings.append(dict(path=path, line=lineno, finding=name, match=m.group(0)))
        for a in addrs:
            if a in line:
                findings.append(dict(path=path, line=lineno, finding="devnet wallet address", match=a))
    seen, unique = set(), []  # one finding per (line, rule, match)
    for f in findings:
        k = (f["line"], f["finding"], f["match"])
        if k not in seen:
            seen.add(k); unique.append(f)
    return unique


def scan_files(files: list[tuple[str, str]]) -> list[dict]:
    out: list[dict] = []
    for path, content in files:
        out.extend(scan_text(path, content))
    return out
