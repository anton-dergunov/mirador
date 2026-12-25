"""One question to a small Gemini model, answered in a fixed form.

The model only reads what is given to it: no tools, no search, and nothing it says is believed here. Whoever asks checks
the answer against the text (lookup.py). The key travels in a header, and never appears in an error or a log.
"""

from __future__ import annotations

import json
import re
import threading
import time
from collections import deque
from collections.abc import Callable

import httpx

ADDRESS = "https://generativelanguage.googleapis.com/v1beta/models"
MODEL = "gemini-3.5-flash-lite"
A_MINUTE, A_DAY = 10, 300


class ModelError(Exception):
    """Why there is no answer, for people to read."""


class Gemini:
    def __init__(self, key: str, model: str = MODEL, transport: httpx.BaseTransport | None = None,
                 clock: Callable[[], float] = time.time):
        self._key, self.model, self.clock = key, model, clock
        self.client = httpx.Client(transport=transport, timeout=httpx.Timeout(40, connect=5), trust_env=False)
        self._asked: deque[float] = deque()
        self._lock = threading.Lock()

    def __repr__(self) -> str:
        return f"<Gemini {self.model}>"

    def _count(self) -> None:
        with self._lock:
            now = self.clock()
            while self._asked and now - self._asked[0] > 86400:
                self._asked.popleft()
            if len(self._asked) >= A_DAY or sum(now - t < 60 for t in self._asked) >= A_MINUTE:
                raise ModelError("the model was asked too often; try again in a moment")
            self._asked.append(now)

    def ask(self, rules: str, text: str, form: dict) -> dict:
        body = {"systemInstruction": {"parts": [{"text": rules}]}, "contents": [{"role": "user", "parts": [{"text": text}]}],
                "generationConfig": {"temperature": 0, "responseMimeType": "application/json", "responseSchema": form}}
        for last in (False, True):
            self._count()
            try:
                r = self.client.post(f"{ADDRESS}/{self.model}:generateContent", json=body,
                                     headers={"x-goog-api-key": self._key})
            except httpx.HTTPError as e:
                raise ModelError("the model doesn't answer") from e
            if r.status_code in (429, 500, 502, 503, 504) and not last:
                asked = re.search(r'"retryDelay":\s*"(\d+)', r.text)
                time.sleep(min(int(asked[1]) if asked else 2, 15))
                continue
            break
        if not r.is_success:
            raise ModelError(f"the model doesn't answer now ({r.status_code})")
        try:
            said = r.json()["candidates"][0]["content"]["parts"]
            return json.loads("".join(p.get("text", "") for p in said if not p.get("thought")))
        except (ValueError, KeyError, IndexError, TypeError) as e:
            raise ModelError("the model gave no answer that can be read") from e
