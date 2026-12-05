from __future__ import annotations

import os
import threading
import time
from collections import defaultdict, deque

WINDOW_SECONDS = 3600


def limit_from_env() -> int:
    try:
        return int(os.environ.get("EXAM_RATE_LIMIT_PER_HOUR", "5"))
    except ValueError:
        return 5


class RateLimiter:
    """Rolling-window counter per API key."""

    def __init__(self, limit: int, window: float = WINDOW_SECONDS, clock=time.time):
        self.limit = limit
        self.window = window
        self._clock = clock
        self._hits: dict[str, deque] = defaultdict(deque)
        self._lock = threading.Lock()

    def _trim(self, key: str, now: float) -> deque:
        q = self._hits[key]
        while q and q[0] <= now - self.window:
            q.popleft()
        return q

    def try_acquire(self, key: str) -> bool:
        with self._lock:
            now = self._clock()
            q = self._trim(key, now)
            if len(q) >= self.limit:
                return False
            q.append(now)
            return True

    def retry_after(self, key: str) -> int:
        """Seconds until the oldest hit in the window expires (0 if a slot is free)."""
        with self._lock:
            now = self._clock()
            q = self._trim(key, now)
            if len(q) < self.limit:
                return 0
            if not q:
                return int(self.window)
            return max(1, int(q[0] + self.window - now + 0.999))

    def remaining(self, key: str) -> int:
        with self._lock:
            return max(0, self.limit - len(self._trim(key, self._clock())))
