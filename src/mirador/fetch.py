"""Fetching from the internet, for pictures and for looking up details.

Addresses come from strangers' pages and from what is pasted, and this server stands in a private network. So `Guarded`
connects only to public addresses, also after a redirect.
"""

from __future__ import annotations

import ipaddress
import json
import socket
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from urllib.parse import urlsplit

import httpx

AGENT = "personal-places/1.0 (private, low volume)"
WIKIMEDIA = ("wikimedia.org", "wikipedia.org", "wikidata.org")
GAP = 0.25  # seconds between two questions to Wikimedia
REST = 45.0  # and how long it is left alone after it refused twice
MAX_PAGE = 3 * 1024 * 1024
MAX_FILE = 25 * 1024 * 1024


class FetchError(Exception):
    """Why something can't be had, for people to read."""

    def __init__(self, message: str, status: int = 422, busy: bool = False, rest: float = 0):
        super().__init__(message)
        self.status, self.busy, self.rest = status, busy, rest


def _public(host: str) -> str:
    """The address to connect to. Refuses a name that leads to this network, even if only one of its addresses does."""
    try:
        found = [ipaddress.ip_address(a[4][0]) for a in socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)]
    except (OSError, ValueError) as e:
        raise httpx.ConnectError(f"{host} isn't known") from e
    found = [getattr(a, "ipv4_mapped", None) or a for a in found]
    if not found or not all(a.is_global and not a.is_multicast for a in found):
        raise FetchError("this address isn't on the internet")
    return str(min(found, key=lambda a: a.version))


class Guarded(httpx.BaseTransport):
    """Connects to the very address that was checked, so that a name can't lead elsewhere a moment later. Every redirect
    comes through here again."""

    def __init__(self, inner: httpx.BaseTransport | None = None, resolve: Callable[[str], str] = _public):
        self.inner, self.resolve = inner or httpx.HTTPTransport(retries=1), resolve

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        url = request.url
        if url.scheme not in ("http", "https") or url.port not in (None, 80, 443):
            raise FetchError("only ordinary web addresses are fetched")
        address = self.resolve(url.host)
        return self.inner.handle_request(httpx.Request(
            request.method, url.copy_with(host=address), headers=request.headers, stream=request.stream,
            extensions={**request.extensions, "sni_hostname": url.host}))

    def close(self) -> None:
        self.inner.close()


@dataclass
class Got:
    data: bytes
    type: str
    url: str


class Fetch:
    def __init__(self, transport: httpx.BaseTransport | None = None, contact: str | None = None):
        self.contact = contact
        self.client = httpx.Client(transport=transport or Guarded(), timeout=httpx.Timeout(8, connect=5),
                                   follow_redirects=True, max_redirects=5, trust_env=False, event_hooks={"request": [self._introduce]})
        self.one_at_a_time, self.next, self.resting = threading.Lock(), 0.0, 0.0

    def _introduce(self, request: httpx.Request) -> None:
        """Wikimedia answers 200 questions a minute from who says how to be reached, and 10 from others. Only Wikimedia is
        told. This runs again for every redirect, so the contact doesn't travel on to another site."""
        known = self.contact and any(f".{request.url.host}".endswith(f".{w}") for w in WIKIMEDIA)
        request.headers["User-Agent"] = f"personal-places-bot/1.0 ({self.contact})" if known else AGENT

    def __call__(self, url: str, limit: int = MAX_FILE, seconds: float = 20, **ask) -> Got:
        host, until = urlsplit(url).hostname or "the address", time.monotonic() + seconds
        try:
            for attempt in (1, 2):
                with self.client.stream("GET", url, **ask) as r:
                    rest = number(r.headers.get("retry-after")) if r.status_code == 429 else 0
                    if r.status_code == 429 and attempt == 1 and rest <= 3:
                        time.sleep(rest or 1)
                        continue
                    if not r.is_success:
                        raise FetchError(f"{host} doesn't hand it out ({r.status_code})", busy=r.status_code == 429, rest=rest)
                    data = bytearray()
                    for part in r.iter_bytes():
                        data += part
                        if len(data) > limit:
                            raise FetchError(f"what {host} sends is too large")
                        if time.monotonic() > until:
                            raise FetchError(f"{host} is too slow")
                    return Got(bytes(data), r.headers.get("content-type", "").partition(";")[0].strip().lower(), str(r.url))
        except (httpx.HTTPError, httpx.InvalidURL, UnicodeError) as e:
            raise FetchError(f"{host} doesn't answer") from e
        raise FetchError(f"{host} doesn't hand it out now")

    def json(self, url: str, params: dict) -> dict:
        """Asks Wikimedia, one question at a time: several at once are refused."""
        host = urlsplit(url).hostname
        for pause in (0.8, 2, 0):
            with self.one_at_a_time:
                if time.monotonic() < self.resting:
                    raise FetchError(f"{host} is left alone for a moment")
                time.sleep(max(0.0, self.next - time.monotonic()))
                try:
                    said = json.loads(self(url, MAX_PAGE, params={**params, "format": "json", "formatversion": 2}).data)
                except ValueError as e:
                    raise FetchError(f"{host} gives no answer that can be read") from e
                except FetchError as e:
                    if e.busy:
                        self.resting = time.monotonic() + (min(e.rest, 600) or REST)
                    raise
                finally:
                    self.next = time.monotonic() + GAP
            # "Too busy" comes as an ordinary answer, and is over a moment later.
            if "error" not in said:
                return said
            time.sleep(pause)
        raise FetchError(f"{host}: {said['error'].get('code')}")


def number(s: str | None) -> int:
    return int(s) if s and s.isascii() and s.isdigit() else 0


def host(url: str) -> str:
    return (urlsplit(url).hostname or "").removeprefix("www.")
