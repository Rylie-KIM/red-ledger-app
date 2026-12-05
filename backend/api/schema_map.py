"""Team column-name mapping for exported training data (their_column -> redmule_field)."""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

from . import db

LABEL_COLUMNS = ["is_fraud", "role", "pattern", "scenario_id", "value_in"]


def known_fields() -> list[str]:
    import redmule

    fields = ["wallet", *redmule.feature_list(False)]
    latest = db.query_one("SELECT path FROM datasets WHERE path IS NOT NULL ORDER BY id DESC LIMIT 1")
    if latest and Path(latest["path"]).exists():
        fields += list(pd.read_csv(latest["path"], nrows=0).columns)
    fields += LABEL_COLUMNS
    return list(dict.fromkeys(fields))


def map_path() -> Path:
    return db.data_dir() / "schema_map.json"


def load_mapping() -> dict[str, str]:
    p = map_path()
    if not p.exists():
        return {}
    return json.loads(p.read_text())


def validate_mapping(mapping: dict[str, str]) -> list[str]:
    known = set(known_fields())
    errors = [f"unknown redmule field {field!r} (for column {col!r})" for col, field in mapping.items() if field not in known]
    fields = list(mapping.values())
    dupes = sorted({f for f in fields if fields.count(f) > 1})
    errors += [f"redmule field {f!r} is mapped more than once" for f in dupes]
    errors += [f"empty column name for field {f!r}" for c, f in mapping.items() if not c.strip()]
    return errors


def save_mapping(mapping: dict[str, str]) -> None:
    map_path().write_text(json.dumps(mapping, indent=2))
    db.execute("INSERT INTO schema_maps (created_at, mapping) VALUES (?, ?)", (db.now_iso(), json.dumps(mapping)))


def export_dataset(df: pd.DataFrame, path: Path, mapping: dict[str, str]) -> Path:
    """Write the dataset with redmule fields renamed to the team's column names."""
    out = df.reset_index() if df.index.name == "wallet" else df.copy()
    out = out.rename(columns={field: col for col, field in mapping.items()})
    out.to_csv(path, index=False)
    return path
