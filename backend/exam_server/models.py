"""Pydantic request bodies for the exam server."""
from __future__ import annotations

from pydantic import BaseModel, Field

MAX_RUNS = 5


class StartBody(BaseModel):
    api_key: str | None = None
    private_mode: bool = True
    n_wallets: int | None = Field(default=None, gt=0)
    runs: int | None = Field(default=None, ge=1, le=MAX_RUNS)


class Prediction(BaseModel):
    wallet: str
    score: float = Field(allow_inf_nan=False)


class SubmitBody(BaseModel):
    api_key: str | None = None
    predictions: list[Prediction] = Field(default_factory=list)
    predictions_by_sub: dict[str, list[Prediction]] | None = None
    threshold: float = Field(default=0.5, ge=0.0, le=1.0, allow_inf_nan=False)


class ScanFile(BaseModel):
    path: str
    content: str


class ScanBody(BaseModel):
    api_key: str | None = None
    files: list[ScanFile] = Field(default_factory=list)
