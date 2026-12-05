"""In-memory exam store. Seeds and labels never leave process memory."""
from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field

import pandas as pd

EXAM_TTL_SECONDS = 600
TOMBSTONE_TTL_SECONDS = 24 * 3600

UNKNOWN, USED, EXPIRED = "unknown", "used", "expired"


@dataclass
class SubExam:
    sub_id: str
    seed: int
    tx: pd.DataFrame
    df: pd.DataFrame
    opaque_to_internal: dict[str, str]


@dataclass
class Exam:
    exam_id: str
    key: str
    subs: list[SubExam]
    private_mode: bool
    expires_at: float
    multi: bool = False
    created_at: float = field(default_factory=time.time)

    @property
    def df(self) -> pd.DataFrame:
        return self.subs[0].df

    @property
    def opaque_to_internal(self) -> dict[str, str]:
        return self.subs[0].opaque_to_internal


class ExamStore:
    """Live exams plus tombstones (exam_id -> (key, reason, at)) so reuse/expiry answer 410, not 404."""

    def __init__(self, clock=time.time):
        self._exams: dict[str, Exam] = {}
        self._tombstones: dict[str, tuple[str, str, float]] = {}
        self._lock = threading.Lock()
        self._clock = clock

    def _purge(self) -> None:
        now = self._clock()
        for k in [k for k, e in self._exams.items() if e.expires_at <= now]:
            e = self._exams.pop(k)
            self._tombstones[k] = (e.key, EXPIRED, now)
        for k in [k for k, t in self._tombstones.items() if t[2] <= now - TOMBSTONE_TTL_SECONDS]:
            del self._tombstones[k]

    def put(self, exam: Exam) -> None:
        with self._lock:
            self._purge()
            self._exams[exam.exam_id] = exam

    def pop(self, exam_id: str, key: str) -> tuple[Exam | None, str]:
        """Atomically remove a live exam owned by key (single use). Returns (exam, "") or (None, reason)."""
        with self._lock:
            self._purge()
            exam = self._exams.get(exam_id)
            if exam is not None and exam.key == key:
                del self._exams[exam_id]
                self._tombstones[exam_id] = (key, USED, self._clock())
                return exam, ""
            tomb = self._tombstones.get(exam_id)
            if exam is None and tomb is not None and tomb[0] == key:
                return None, tomb[1]
            return None, UNKNOWN

    def __len__(self) -> int:
        with self._lock:
            self._purge()
            return len(self._exams)
