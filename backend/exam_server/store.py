"""In-memory exam store. Seeds and labels never leave process memory."""
from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field

import pandas as pd

EXAM_TTL_SECONDS = 600


@dataclass
class Exam:
    exam_id: str
    key: str
    seed: int
    df: pd.DataFrame
    opaque_to_internal: dict[str, str]
    private_mode: bool
    expires_at: float
    created_at: float = field(default_factory=time.time)


class ExamStore:
    def __init__(self, clock=time.time):
        self._exams: dict[str, Exam] = {}
        self._lock = threading.Lock()
        self._clock = clock

    def _purge(self) -> None:
        now = self._clock()
        for k in [k for k, e in self._exams.items() if e.expires_at <= now]:
            del self._exams[k]

    def put(self, exam: Exam) -> None:
        with self._lock:
            self._purge()
            self._exams[exam.exam_id] = exam

    def pop(self, exam_id: str, key: str) -> Exam | None:
        """Atomically remove and return a live exam owned by key (single use)."""
        with self._lock:
            self._purge()
            exam = self._exams.get(exam_id)
            if exam is None or exam.key != key:
                return None
            return self._exams.pop(exam_id)

    def __len__(self) -> int:
        with self._lock:
            self._purge()
            return len(self._exams)
