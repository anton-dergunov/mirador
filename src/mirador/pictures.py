"""Finding a picture for a place, for the owner to choose from (docs/architecture.md, "Files").

This is the one module that knows the sources: the place's own site, Wikipedia, Wikimedia Commons and a web search. They
are asked at the same time, and one that fails is named and doesn't hold up the others. What was found is remembered here
for a while under an id; the devices see previews through the server, and never talk to the sources themselves.

Addresses come from strangers' pages and from what is pasted, and this server stands in a private network. So `Guarded`
connects only to public addresses, also after a redirect.
"""

from __future__ import annotations

import io
import ipaddress
import json
import logging
import re
import socket
import threading
import time
import unicodedata
from collections import OrderedDict
from collections.abc import Callable
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from dataclasses import dataclass
from html import unescape
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote, unquote, urljoin, urlsplit

import httpx
from PIL import Image

from . import files
from .db import new_id

log = logging.getLogger("mirador.pictures")

AGENT = "personal-places/1.0 (private, low volume)"
WIKIMEDIA = ("wikimedia.org", "wikipedia.org")
GAP = 0.25  # seconds between two questions to Wikimedia
REST = 45.0  # and how long it is left alone after it refused twice
SOON = 4.0  # seconds after which what was found is shown; the rest comes with the next round
PATIENCE = 9.0  # and at most, when nothing was found yet
MAX_PAGE = 3 * 1024 * 1024
MAX_PICTURE = 25 * 1024 * 1024
PREVIEW = 480  # pixels on the longer side
TAKE = 1280  # what is asked of Wikimedia: one of the widths that it keeps ready
SMALL = 400  # smaller ones come last
ALIKE = 10  # of 64 bits, by which two sizes of the same photo may differ
NOT_SITES = {"social", "map", "booking", "video"}  # links whose pages don't show the place itself


class PictureError(Exception):
    """Why a picture can't be had, for people to read."""

    def __init__(self, message: str, status: int = 422, busy: bool = False, rest: float = 0):
        super().__init__(message)
        self.status, self.busy, self.rest = status, busy, rest


# --- fetching ----------------------------------------------------------------------------------------------------


def _public(host: str) -> str:
    """The address to connect to. Refuses a name that leads to this network, even if only one of its addresses does."""
    try:
        found = [ipaddress.ip_address(a[4][0]) for a in socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)]
    except (OSError, ValueError) as e:
        raise httpx.ConnectError(f"{host} isn't known") from e
    found = [getattr(a, "ipv4_mapped", None) or a for a in found]
    if not found or not all(a.is_global and not a.is_multicast for a in found):
        raise PictureError("this address isn't on the internet")
    return str(min(found, key=lambda a: a.version))


class Guarded(httpx.BaseTransport):
    """Connects to the very address that was checked, so that a name can't lead elsewhere a moment later. Every redirect
    comes through here again."""

    def __init__(self, inner: httpx.BaseTransport | None = None, resolve: Callable[[str], str] = _public):
        self.inner, self.resolve = inner or httpx.HTTPTransport(retries=1), resolve

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        url = request.url
        if url.scheme not in ("http", "https") or url.port not in (None, 80, 443):
            raise PictureError("only ordinary web addresses are fetched")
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

    def __call__(self, url: str, limit: int = MAX_PICTURE, seconds: float = 20, **ask) -> Got:
        host, until = urlsplit(url).hostname or "the address", time.monotonic() + seconds
        try:
            for attempt in (1, 2):
                with self.client.stream("GET", url, **ask) as r:
                    rest = _number(r.headers.get("retry-after")) if r.status_code == 429 else 0
                    if r.status_code == 429 and attempt == 1 and rest <= 3:
                        time.sleep(rest or 1)
                        continue
                    if not r.is_success:
                        raise PictureError(f"{host} doesn't hand it out ({r.status_code})", busy=r.status_code == 429, rest=rest)
                    data = bytearray()
                    for part in r.iter_bytes():
                        data += part
                        if len(data) > limit:
                            raise PictureError(f"what {host} sends is too large")
                        if time.monotonic() > until:
                            raise PictureError(f"{host} is too slow")
                    return Got(bytes(data), r.headers.get("content-type", "").partition(";")[0].strip().lower(), str(r.url))
        except (httpx.HTTPError, httpx.InvalidURL, UnicodeError) as e:
            raise PictureError(f"{host} doesn't answer") from e
        raise PictureError(f"{host} doesn't hand it out now")

    def json(self, url: str, params: dict) -> dict:
        """Asks Wikimedia, one question at a time: several at once are refused."""
        host = urlsplit(url).hostname
        for pause in (0.8, 2, 0):
            with self.one_at_a_time:
                if time.monotonic() < self.resting:
                    raise PictureError(f"{host} is left alone for a moment")
                time.sleep(max(0.0, self.next - time.monotonic()))
                try:
                    said = json.loads(self(url, MAX_PAGE, params={**params, "format": "json", "formatversion": 2}).data)
                except ValueError as e:
                    raise PictureError(f"{host} gives no answer that can be read") from e
                except PictureError as e:
                    if e.busy:
                        self.resting = time.monotonic() + (min(e.rest, 600) or REST)
                    raise
                finally:
                    self.next = time.monotonic() + GAP
            # "Too busy" comes as an ordinary answer, and is over a moment later.
            if "error" not in said:
                return said
            time.sleep(pause)
        raise PictureError(f"{host}: {said['error'].get('code')}")


def _number(s: str | None) -> int:
    return int(s) if s and s.isascii() and s.isdigit() else 0


# --- what is found -----------------------------------------------------------------------------------------------


@dataclass
class Candidate:
    url: str  # what is taken when it is chosen
    preview: str
    page: str  # where it is from, kept as the picture's source
    source: str  # in a word, for people
    title: str = ""
    width: int = 0
    height: int = 0
    credit: str | None = None
    id: str = ""
    same: bool = False  # looks like the picture that the place has now

    @property
    def key(self) -> str:
        """Equal for the same file, whatever size of it an address names."""
        u = urlsplit(self.url)
        m = re.search(r"/(?:thumb/)?[0-9a-f]/[0-9a-f]{2}/([^/]+)", u.path) if "wikimedia.org" in u.netloc else None
        return unquote(m.group(1)) if m else f"{u.netloc}{u.path}?{u.query}"

    def shown(self) -> dict:
        return {"id": self.id, "source": self.source, "title": self.title, "width": self.width, "height": self.height,
                "same": self.same}


@dataclass
class Asked:
    """What is looked for. `round` 0 comes first, and each "More" is one further."""

    text: str
    links: list[tuple[str, str | None]]  # address and kind
    at: tuple[float, float] | None = None  # latitude, longitude
    round: int = 0

    @property
    def name(self) -> str:
        return self.text.split(",")[0].strip()


def _host(url: str) -> str:
    return (urlsplit(url).hostname or "").removeprefix("www.")


def _plain(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", s.casefold()) if not unicodedata.combining(c))


def _words(html: str | None) -> str:
    return " ".join(unescape(re.sub(r"<[^>]+>", " ", html or "")).split())


class _Head(HTMLParser):
    """What a page says is its picture."""

    def __init__(self):
        super().__init__()
        self.said: dict[str, list[str]] = {}
        self.title, self._in_title = "", False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "meta" and a.get("content"):
            self.said.setdefault((a.get("property") or a.get("name") or "").lower(), []).append(a["content"].strip())
        elif tag == "link" and (a.get("rel") or "").lower() == "image_src" and a.get("href"):
            self.said.setdefault("image_src", []).append(a["href"])
        self._in_title = tag == "title"

    def handle_data(self, data):
        if self._in_title:
            self.title += data


def of_page(got: Got) -> list[Candidate]:
    head, out = _Head(), []
    head.feed(got.data.decode("utf-8", "replace"))
    title = " ".join((head.said.get("og:title") or [head.title])[0].split())[:200]
    for k in ("og:image", "og:image:url", "og:image:secure_url", "twitter:image", "twitter:image:src", "image_src"):
        for said in head.said.get(k, []):
            url = urljoin(got.url, said)
            if url.startswith(("http://", "https://")) and all(c.url != url for c in out):
                w, h = (_number((head.said.get(f"og:image:{x}") or [None])[0]) if not out else 0 for x in ("width", "height"))
                out.append(Candidate(url, url, got.url, _host(got.url), title, w, h))
    return out


# --- the sources -------------------------------------------------------------------------------------------------

COMMONS = "https://commons.wikimedia.org/w/api.php"
IMAGE_INFO = {"action": "query", "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata", "iiurlwidth": TAKE,
              "iiextmetadatafilter": "Artist|LicenseShortName"}


def _commons(pages: list[dict], source: str = "Commons") -> list[Candidate]:
    out = []
    for p in sorted(pages, key=lambda p: p.get("index", 0)):
        info = (p.get("imageinfo") or [None])[0]
        if not info or not info.get("mime", "").startswith("image/") or info["mime"] in ("image/svg+xml", "image/gif"):
            continue
        url = (info.get("thumburl") or info["url"]).partition("?")[0]
        meta = {k: _words(v.get("value")) for k, v in (info.get("extmetadata") or {}).items()}
        out.append(Candidate(
            url, re.sub(r"/\d+px-", "/500px-", url), info["descriptionurl"], source,
            p["title"].removeprefix("File:").rpartition(".")[0], info["width"], info["height"],
            ", ".join(x for x in (meta.get("Artist"), meta.get("LicenseShortName")) if x)[:300] or None))
    return out


class Internet:
    """The real sources. Each takes what is asked for and gives candidates, best first."""

    COMMONS_AT_ONCE, WEB_AT_ONCE = 6, 8
    ENGINES = ("bing",)  # of the web search, in this order. Each one named here gets the names of places

    def __init__(self, fetch: Callable[..., Got] | None = None, images: Callable[[str], list[dict]] | None = None):
        self.fetch, self.images = fetch or Fetch(), images or self._images
        self._web: OrderedDict[str, list[dict]] = OrderedDict()

    def sources(self, q: Asked) -> dict[str, Callable[[Asked], list[Candidate]]]:
        first = {"its own site": self.own, "Wikipedia": self.wikipedia} if q.round == 0 else {}
        nearby = {"Commons, nearby": self.nearby} if q.round == 1 and q.at else {}
        return {**first, "Commons": self.commons, "the web search": self.web, **nearby}

    def own(self, q: Asked) -> list[Candidate]:
        out, failed = [], None
        order = {"official": 0, "programme": 1}
        sites = sorted((x for x in q.links if x[1] not in NOT_SITES and not _host(x[0]).endswith("wikipedia.org")),
                       key=lambda x: order.get(x[1] or "", 2))
        for url, _ in sites[:2]:
            try:
                got = self.fetch(url, MAX_PAGE, seconds=6)
                out += of_page(got)[:1] if "html" in got.type else []
            except PictureError as e:
                failed = e
        if failed and not out:
            raise failed
        return out

    def wikipedia(self, q: Asked) -> list[Candidate]:
        out: list[Candidate] = []
        named = [m.groups() for url, _ in q.links
                 if (m := re.match(r"https?://([a-z-]+)(?:\.m)?\.wikipedia\.org/wiki/([^?#]+)", url))]
        asks = [(lang, {"titles": unquote(title).replace("_", " "), "redirects": 1}) for lang, title in named[:2]]
        asks = asks or [("en", {"generator": "search", "gsrsearch": q.text.replace(",", " "), "gsrlimit": 3})]
        for lang, ask in asks:
            data = self.fetch.json(f"https://{lang}.wikipedia.org/w/api.php", {
                "action": "query", "prop": "pageimages", "piprop": "thumbnail|original|name", "pithumbsize": TAKE,
                "pilicense": "any", **ask})
            pages = sorted((data.get("query") or {}).get("pages", []), key=lambda p: p.get("index", 0))
            if not named:  # a search for a small cafe finds the city it is in
                words = [w for w in re.findall(r"\w+", _plain(q.name)) if len(w) > 3]
                told = [sum(w in _plain(p["title"]) for w in words) for p in pages]
                pages = [p for i, (p, n) in enumerate(zip(pages, told, strict=True))
                         if not words or n >= 0.6 * len(words) or (i == 0 and n)]
            pages = [p for p in pages if p.get("thumbnail")]
            shared = [p["pageimage"] for p in pages if "/commons/" in p["thumbnail"]["source"]]
            known = {c.page.rpartition("File:")[2]: c for c in self._files(shared, "Wikipedia")}
            for p in pages:
                c = known.get(quote(p["pageimage"].replace(" ", "_"), safe="(),!*':;@/")) or next(
                    (x for x in known.values() if unquote(x.page).endswith(f"File:{p['pageimage'].replace(' ', '_')}")), None)
                full = p.get("original") or p["thumbnail"]
                url = p["thumbnail"]["source"].partition("?")[0]
                out.append(c or Candidate(url, url, f"https://{lang}.wikipedia.org/wiki/{quote(p['title'].replace(' ', '_'))}",
                                          "Wikipedia", p["title"], full["width"], full["height"]))
        return out

    def _files(self, names: list[str], source: str) -> list[Candidate]:
        if not names:
            return []
        data = self.fetch.json(COMMONS, {**IMAGE_INFO, "titles": "|".join(f"File:{n}" for n in names)})
        return _commons(data.get("query", {}).get("pages", []), source)

    def commons(self, q: Asked) -> list[Candidate]:
        n = self.COMMONS_AT_ONCE
        data = self.fetch.json(COMMONS, {**IMAGE_INFO, "generator": "search", "gsrnamespace": 6, "gsrlimit": n,
                                         "gsrsearch": f"{q.text.replace(',', ' ')} filetype:bitmap", "gsroffset": n * q.round})
        return _commons((data.get("query") or {}).get("pages", []))

    def nearby(self, q: Asked) -> list[Candidate]:
        data = self.fetch.json(COMMONS, {**IMAGE_INFO, "generator": "geosearch", "ggsnamespace": 6, "ggslimit": 6,
                                         "ggscoord": f"{q.at[0]:.5f}|{q.at[1]:.5f}", "ggsradius": 150})
        return _commons((data.get("query") or {}).get("pages", []), "Commons, nearby")

    def web(self, q: Asked) -> list[Candidate]:
        # One question brings about a hundred, so "More" needn't ask again.
        found = self._web.get(q.text)
        if found is None:
            found = self._web[q.text] = self.images(q.text)
            while len(self._web) > 50:
                self._web.popitem(last=False)
        n = self.WEB_AT_ONCE
        return [Candidate(r["image"], r.get("thumbnail") or r["image"], r.get("url") or r["image"],
                          _host(r.get("url") or r["image"]), _words(r.get("title")), _number(str(r.get("width"))),
                          _number(str(r.get("height"))))
                for r in found[n * q.round:n * (q.round + 1)] if str(r.get("image", "")).startswith("http")]

    def _images(self, text: str) -> list[dict]:
        from ddgs import DDGS  # only here, because it is large
        from ddgs.exceptions import DDGSException
        for engine in self.ENGINES:
            try:
                if found := DDGS(timeout=7).images(text, backend=engine, safesearch="moderate", max_results=100):
                    return found
            except DDGSException as e:  # also when it finds nothing, which can't be told from being turned away
                log.info("%s: %s", engine, e)
        raise PictureError("the web search doesn't answer now")


class Folder:
    """A folder in place of the internet, for tests: its pictures are found for every text, a few at a time, and any
    address leads to the file with that name."""

    AT_ONCE = 4

    def __init__(self, folder: Path):
        self.folder = folder

    def sources(self, q: Asked) -> dict[str, Callable[[Asked], list[Candidate]]]:
        return {"the folder": self.found}

    def found(self, q: Asked) -> list[Candidate]:
        names = sorted(p.name for p in self.folder.iterdir() if p.suffix != ".html")[self.AT_ONCE * q.round:]
        out = []
        for n in names[:self.AT_ONCE]:
            url = f"https://pictures.test/{quote(n)}"
            try:
                with Image.open(self.folder / n) as im:
                    w, h = im.size
            except files.NOT_A_PICTURE:
                w, h = 900, 600  # one that is found, and can't be had
            out.append(Candidate(url, url, f"{url}#page", "pictures.test", Path(n).stem, w, h, "Somebody"))
        return out

    def fetch(self, url: str, *_, **__) -> Got:
        name = Path(unquote(urlsplit(url).path)).name
        path = self.folder / name
        if not name or not path.is_file():
            raise PictureError("pictures.test doesn't hand it out (404)")
        return Got(path.read_bytes(), "text/html" if path.suffix == ".html" else "image/any", url)


# --- choosing ----------------------------------------------------------------------------------------------------


def looks(data: bytes) -> int | None:
    """Sixty-four bits that stay nearly the same when a photo is scaled: where it gets brighter from left to right."""
    try:
        with Image.open(io.BytesIO(data)) as im:
            im.draft("L", (64, 64))
            px = list(im.convert("L").resize((9, 8), Image.Resampling.LANCZOS).tobytes())
    except files.NOT_A_PICTURE:
        return None
    return sum((px[r * 9 + c] < px[r * 9 + c + 1]) << (r * 8 + c) for r in range(8) for c in range(8))


class Pictures:
    KEPT, PREVIEWS = 3000, 300

    def __init__(self, folder: Path | None = None, source: Internet | Folder | None = None, contact: str | None = None):
        self.source = source or (Folder(folder) if folder else Internet(Fetch(contact=contact)))
        self._found: OrderedDict[str, Candidate] = OrderedDict()
        self._previews: OrderedDict[str, tuple[bytes, str]] = OrderedDict()
        self._late: OrderedDict[str, dict[str, Future]] = OrderedDict()  # what was asked and had not answered yet
        self._lock = threading.Lock()
        self._asking = ThreadPoolExecutor(12, "pictures")
        self._loading = ThreadPoolExecutor(6, "previews")

    def stop(self) -> None:
        self._asking.shutdown(wait=False, cancel_futures=True)
        self._loading.shutdown(wait=False, cancel_futures=True)

    def search(self, q: Asked, like: Path | None = None) -> dict:
        """`like` is the picture that the place has: the same photo in a better size then comes first."""
        jobs = {name: self._asking.submit(ask, q) for name, ask in self.source.sources(q).items()}
        with self._lock:
            jobs = {**{f"{name}, before": job for name, job in self._late.pop(q.text, {}).items()}, **jobs}
        began, waiting = time.monotonic(), set(jobs.values())
        while waiting and (left := PATIENCE - (time.monotonic() - began)) > 0:
            some = any(not j.exception() and j.result() for j in jobs.values() if j.done())
            if some and (left := left - PATIENCE + SOON) <= 0:
                break
            waiting = wait(waiting, timeout=left, return_when=FIRST_COMPLETED).not_done
        lists, failed, late = [], [], {}
        for name, job in jobs.items():
            if not job.done():
                late[name] = job
            elif e := job.exception():
                failed.append(name.removesuffix(", before"))
                log.info("%s: %s", name, e if isinstance(e, PictureError) else repr(e))
            else:
                lists.append(job.result())
        with self._lock:
            if late:
                self._late[q.text] = late
            while len(self._late) > 50:
                self._late.popitem(last=False)
        # In turn, so that no source hides the others.
        found, seen = [], set()
        for i in range(max(map(len, lists), default=0)):
            for c in (x[i] for x in lists if i < len(x)):
                if c.key not in seen:
                    seen.add(c.key)
                    c.id = new_id()
                    found.append(c)
        with self._lock:
            for c in found:
                self._found[c.id] = c
            while len(self._found) > self.KEPT:
                self._found.popitem(last=False)
        if like and like.is_file() and (mine := looks(like.read_bytes())) is not None:
            wait([self._loading.submit(self._compare, c, mine) for c in found], timeout=PATIENCE)
        found.sort(key=lambda c: (not c.same, 0 < max(c.width, c.height) < SMALL))
        return {"found": [c.shown() for c in found], "failed": failed, "more": bool(found or late)}

    def _compare(self, c: Candidate, mine: int) -> None:
        try:
            its = looks(self.preview(c.id)[0])
        except (PictureError, files.FileError):
            return
        c.same = its is not None and (its ^ mine).bit_count() <= ALIKE

    def _candidate(self, id: str) -> Candidate:
        with self._lock:
            c = self._found.get(id)
        if c is None:
            raise PictureError("this was found too long ago: look again", 404)
        return c

    def preview(self, id: str) -> tuple[bytes, str]:
        c = self._candidate(id)
        with self._lock:
            if id in self._previews:
                return self._previews[id]
        data = files.shrink(self._picture(c.preview, c.page), PREVIEW, 72)
        with self._lock:
            self._previews[id] = (data, "image/webp")
            while len(self._previews) > self.PREVIEWS:
                self._previews.popitem(last=False)
        return data, "image/webp"

    def _picture(self, url: str, page: str) -> bytes:
        return self.source.fetch(url, headers={"Referer": page.partition("#")[0]}).data

    def take(self, id: str | None = None, url: str | None = None) -> dict:
        """The chosen picture as it is to be stored, and where it is from: WebP, and never larger than devices show (D82).
        An address may be that of a picture, or of a page that names one."""
        if id:
            c = self._candidate(id)
            try:
                data = files.shrink(self._picture(c.url, c.page))
            except (PictureError, files.FileError) as e:
                if c.preview == c.url:
                    raise PictureError(str(e)) from e
                log.info("%s: %s; its preview is taken", _host(c.url), e)
                data = files.shrink(self._picture(c.preview, c.page))
            return {"data": data, "source": c.page, "credit": c.credit}
        if not re.match(r"https?://", url or "", re.IGNORECASE):
            raise PictureError("this isn't a web address")
        got, page = self.source.fetch(url), url
        if "html" in got.type:
            named, page = of_page(got), got.url
            if not named:
                raise PictureError("this page doesn't say which picture is its own. Open the picture itself and copy its address")
            got = self.source.fetch(named[0].url, headers={"Referer": page})
        return {"data": files.shrink(got.data), "source": page, "credit": None}
