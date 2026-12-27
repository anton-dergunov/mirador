"""The HTTP API. Every write goes through apply(); every request but /health and /api/pair needs a device token."""

from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

from . import apply as changes_mod
from . import (
    auth,
    db,
    fetch,
    files,
    gemini,
    google,
    heights,
    importing,
    jobs,
    links,
    lookup,
    maps,
    pictures,
    routes,
    snapshots,
    sync,
)
from .apply import Refused
from .config import Settings
from .models import SCHEMA_VERSION, TYPES, setting_id

log = logging.getLogger("mirador")
COOKIE = "mirador"
PAGES = ("", "pair", "share")  # addresses that open the app
CLI_AUTHOR = re.compile(r"^(agent|import)(:[A-Za-z0-9._-]{1,40})?$")
PAIR_FAILURES_PER_10_MIN = 20
# The app is all from here, and only the map's own data comes from outside: OpenFreeMap or Protomaps, and heights from
# Mapterhorn (D42). Scripts can't be smuggled in through a note, and nothing can be sent anywhere else. Styles may be
# added at run time, as the text editor does. Height lines are drawn by a worker that their library builds in memory.
# The policy is a file of its own because the app's build reads it too: a stored worker keeps the policy it came with, so
# a changed policy has to give it a new name (D63).
CSP = "; ".join((Path(__file__).parent / "policy.txt").read_text(encoding="utf-8").splitlines())


class ChangeIn(BaseModel):
    ops: list[dict[str, Any]]
    message: str | None = None
    dryRun: bool = False
    ownerAsked: bool = False
    id: str | None = Field(None, pattern=r"^[A-Za-z0-9_-]{8,64}$")
    author: str | None = None  # only for command-line tokens: agent, import


class UndoIn(BaseModel):
    dryRun: bool = False
    ownerAsked: bool = False
    message: str | None = None
    author: str | None = None


class ImportedIn(BaseModel):
    key: str = Field(min_length=1, max_length=300)
    collection: str
    fields: dict[str, Any]
    from_: list[str] = Field([], alias="from")


class ImportIn(BaseModel):
    source: str = Field(pattern=r"^[A-Za-z0-9._-]{1,40}$")
    version: str | None = None  # of the source, such as the commit of the notes
    records: list[ImportedIn]
    message: str | None = None
    dryRun: bool = False


class PairIn(BaseModel):
    code: str


class DeviceIn(BaseModel):
    name: str
    kind: str = "app"


class BoxIn(BaseModel):
    box: list[float] = Field(min_length=4, max_length=4)  # west, south, east, north


class AreaIn(BoxIn):
    name: str = Field(max_length=200)


class LinkIn(BaseModel):
    url: str = Field(max_length=2000)
    kind: str | None = None


class LookIn(BaseModel):
    text: str = Field(min_length=1, max_length=300)
    links: list[LinkIn] = Field([], max_length=20)
    at: tuple[float, float] | None = None  # latitude, longitude
    round: int = Field(0, ge=0, le=12)
    like: str | None = None  # the checksum of the picture that is there: the same photo in a better size comes first


class DetailsIn(BaseModel):
    names: list[Annotated[str, Field(min_length=1, max_length=200)]] = Field(min_length=1, max_length=10)  # its own first
    area: str = Field("", max_length=200)
    links: list[LinkIn] = Field([], max_length=20)
    at: tuple[Annotated[float, Field(ge=-90, le=90)], Annotated[float, Field(ge=-180, le=180)]] | None = None  # latitude, longitude


class TakeIn(BaseModel):
    id: str | None = None  # one of those found
    url: str | None = Field(None, max_length=4000)  # or an address of a picture, or of a page that names one


class RouteFile(BaseModel):
    checksum: str = Field(pattern=files.CHECKSUM.pattern)
    name: str = Field(max_length=300)  # as it is called where it comes from


class ArrangeIn(BaseModel):
    files: list[RouteFile] = Field(min_length=1, max_length=60)
    how: Literal["stages", "variants"] | None = None  # settled by hand


def device(request: Request) -> dict:
    """The device a request comes from, by its token (header or cookie)."""
    header = request.headers.get("authorization", "")
    token = header[7:].strip() if header.lower().startswith("bearer ") else request.cookies.get(COOKIE)
    with request.app.state.lock:
        d = auth.authenticate(request.app.state.conn, token)
    if d is None:
        raise HTTPException(401, "sign in: pair this device with a code from `mirador device add NAME`")
    return d


Device = Annotated[dict, Depends(device)]


def create_app(settings: Settings, run_jobs: bool | None = None) -> FastAPI:
    run_jobs = settings.jobs if run_jobs is None else run_jobs
    conn = db.connect(settings.db_path)
    lock = threading.RLock()
    timetable = jobs.Jobs(conn, lock, settings)
    areas = maps.Maps(settings.maps, settings.map_source, settings.height_source)
    terrain = heights.Heights(settings.height_source)
    internet = fetch.Fetch(contact=settings.contact)  # one for both, so that Wikimedia's limits are kept
    finder = pictures.Pictures(settings.picture_source, fetch=internet)
    calls = google.Calls(settings.data / "google-calls.json", settings.google_most)
    details = lookup.Lookup(internet, gemini.Gemini(settings.gemini_key) if settings.gemini_key else None,
                            google.Google(settings.google_key, calls) if settings.google_key else None)
    pair_failures: list[float] = []

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if run_jobs:
            timetable.start()
        areas.resume()
        yield
        timetable.stop()
        areas.stop()
        finder.stop()
        details.stop()

    app = FastAPI(title="Mirador", version=settings.version, lifespan=lifespan, docs_url="/api/docs",
                  openapi_url="/api/openapi.json", redoc_url=None)
    app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=5)  # the highest takes ten times as long for the borders, and saves little
    app.state.conn, app.state.lock, app.state.settings, app.state.jobs = conn, lock, settings, timetable
    app.state.maps, app.state.pictures, app.state.lookup = areas, finder, details

    @app.exception_handler(Refused)
    async def refused(_: Request, e: Refused):
        return JSONResponse(e.as_dict(), status_code=409 if e.code == "stale" else 422)

    @app.exception_handler(maps.MapError)
    async def no_map(_: Request, e: maps.MapError):
        return JSONResponse({"message": str(e)}, status_code=e.status)

    @app.exception_handler(fetch.FetchError)
    async def no_picture(_: Request, e: fetch.FetchError):
        return JSONResponse({"message": str(e)}, status_code=e.status)

    @app.exception_handler(files.FileError)
    async def no_file(_: Request, e: files.FileError):
        return JSONResponse({"message": str(e)}, status_code=422)

    @app.exception_handler(sync.Mismatch)
    async def mismatch(_: Request, e: sync.Mismatch):
        return JSONResponse(e.body, status_code=409)

    def author_of(d: dict, asked: str | None) -> str:
        if d["kind"] == "cli":
            a = asked or "agent"
            if not CLI_AUTHOR.match(a):
                raise HTTPException(400, "author is agent or import, optionally with :name")
            return a
        if asked:
            raise HTTPException(400, "an app device always writes as itself")
        return f"device:{d['name']}"

    # --- open ----------------------------------------------------------------------------------------------

    @app.get("/health")
    def health():
        with lock:
            conn.execute("SELECT 1").fetchone()
        return {"ok": True, "version": settings.version}

    @app.post("/api/pair")
    def pair(body: PairIn, response: Response):
        now = time.monotonic()
        pair_failures[:] = [t for t in pair_failures if now - t < 600]
        if len(pair_failures) >= PAIR_FAILURES_PER_10_MIN:
            raise HTTPException(429, "too many wrong codes; wait ten minutes")
        try:
            with lock:
                out = auth.pair(conn, body.code)
        except auth.AuthError as e:
            pair_failures.append(now)
            raise HTTPException(403, str(e)) from None
        response.set_cookie(COOKIE, out["token"], max_age=10 * 365 * 86400, httponly=True, secure=True,
                            samesite="strict")
        return out

    # --- reading -------------------------------------------------------------------------------------------

    @app.get("/api/status")
    def status(d: Device):
        with lock:
            ds = db.dataset(conn)
            backup = db.get_meta(conn, "backup")
            restored = db.get_meta(conn, "restoredFrom")
            count = changes_mod.counts(conn)
        snaps = snapshots.listing(settings.snapshots)
        return {**ds, "version": settings.version, "device": d, "counts": count,
                "lastSnapshot": snaps[0] if snaps else None, "snapshots": len(snaps),
                "backup": json.loads(backup) if backup else None,
                "backupRepository": bool(settings.backup_repo), "restoredFrom": restored}

    @app.get("/api/map")
    def map_settings(_: Device):
        """What a device needs for the online map. The key reaches the browser anyway; Protomaps ties it to the app's address."""
        return {"protomapsKey": settings.protomaps_key}

    @app.get("/api/records")
    def get_records(_: Device, collection: str | None = None, since: int = 0, deleted: bool = True):
        if collection and collection not in TYPES:
            raise HTTPException(404, f"no collection {collection!r}")
        with lock:
            ds = db.dataset(conn)
            recs = changes_mod.records(conn, collection, since, include_deleted=deleted)
            about = sync.about(conn)
        return {"datasetId": ds["datasetId"], "revision": ds["revision"], "schemaVersion": SCHEMA_VERSION,
                "restored": about["restored"], "records": sync.grouped(recs)}

    @app.get("/api/records/{collection}/{id}")
    def get_record(_: Device, collection: str, id: str):
        with lock:
            rec = changes_mod.get(conn, collection, id) if collection in TYPES else None
        if rec is None:
            raise HTTPException(404, f"no record {collection}/{id}")
        return rec

    @app.get("/api/export")
    def export(_: Device):
        with lock:
            ds = db.dataset(conn)
            recs = changes_mod.records(conn)
        grouped: dict[str, list] = {c: [] for c in TYPES}
        for r in recs:
            grouped.setdefault(r.pop("_collection"), []).append(r)
        return {"format": 1, "exportedAt": db.now(), **ds, "records": grouped}

    @app.get("/api/changes")
    def list_changes(_: Device, limit: int = 20, before: int | None = None):
        with lock:
            return changes_mod.changes(conn, min(max(limit, 1), 500), before)

    @app.get("/api/changes/{ref}")
    def get_change(_: Device, ref: str):
        with lock:
            row = changes_mod.find_change(conn, ref)
        if row is None:
            raise HTTPException(404, f"no change {ref!r}")
        return json.loads(row["result"])

    @app.get("/api/history/{collection}/{id}")
    def get_history(_: Device, collection: str, id: str):
        with lock:
            if collection not in TYPES or changes_mod.get(conn, collection, id) is None:
                raise HTTPException(404, f"no record {collection}/{id}")
            return changes_mod.history(conn, collection, id)

    # --- writing -------------------------------------------------------------------------------------------

    @app.post("/api/changes")
    def post_change(d: Device, body: ChangeIn):
        author = author_of(d, body.author)
        with lock:
            return changes_mod.apply(conn, body.ops, author, body.message, dry_run=body.dryRun,
                                     owner_asked=body.ownerAsked, change_id=body.id)

    @app.post("/api/sync")
    def post_sync(d: Device, body: dict[str, Any]):
        if d["kind"] != "app":
            raise HTTPException(403, "only an app device syncs; the command line uses /api/changes")
        with lock:
            return {**sync.exchange(conn, body, author_of(d, None)), "device": d["name"]}

    @app.post("/api/changes/{ref}/undo")
    def post_undo(d: Device, ref: str, body: UndoIn):
        author = author_of(d, body.author)
        with lock:
            return changes_mod.undo(conn, ref, author, dry_run=body.dryRun, owner_asked=body.ownerAsked,
                                    message=body.message)

    @app.post("/api/imports")
    def post_import(d: Device, body: ImportIn):
        if d["kind"] != "cli":
            raise HTTPException(403, "only the command line imports")
        with lock:
            return importing.run(conn, body.source, [r.model_dump(by_alias=True) for r in body.records], body.version,
                                 body.message, dry_run=body.dryRun)

    # --- pictures and route files ------------------------------------------------------------------------------------------

    @app.get("/api/files")
    def list_files(_: Device, sizes: bool = False):
        if not sizes:
            return files.held(settings.files)
        with lock:
            return files.sizes(conn, settings.files)

    @app.put("/api/files/{checksum}")
    async def put_file(_: Device, checksum: str, request: Request):
        data = bytearray()
        async for part in request.stream():
            data += part
            if len(data) > files.MAX_BYTES:
                raise HTTPException(413, f"a file has at most {files.MAX_BYTES // 1024 // 1024} MB")

        def store() -> dict:
            with lock:
                return files.store(conn, settings.files, checksum, bytes(data))
        try:
            return await run_in_threadpool(store)
        except files.FileError as e:
            raise HTTPException(400, str(e)) from None

    def stored(checksum: str) -> dict:
        with lock:
            f = files.about(conn, settings.files, checksum)
        if f is None:
            raise HTTPException(404, "no such file")
        return f

    def picture(path: Path, kind: str) -> FileResponse:
        # The name says what is in it, so it is never asked for again. It is compressed already.
        return FileResponse(path, media_type=kind, headers={
            "Cache-Control": "private, max-age=31536000, immutable", "Content-Encoding": "identity",
            "Content-Security-Policy": "default-src 'none'", "X-Content-Type-Options": "nosniff"})

    @app.get("/api/files/{checksum}")
    def get_file(_: Device, checksum: str):
        return picture(settings.files / checksum, stored(checksum)["type"])

    @app.get("/api/files/{checksum}/view")
    def view_file(_: Device, checksum: str):
        """The size that devices show and keep (D82)."""
        about = stored(checksum)
        if files.is_route(about):
            raise HTTPException(400, "this is a route, and not a picture")
        return picture(*files.view(settings.files, about))

    def light_copy(checksum: str) -> tuple[bytes, bool]:
        # Outside the lock: measuring it on the terrain asks the internet.
        if not files.is_route(stored(checksum)):
            raise HTTPException(400, "this is a picture, and not a route")
        return files.light(settings.files, checksum, terrain)

    @app.get("/api/files/{checksum}/route")
    def route_file(_: Device, checksum: str):
        """The light copy of a route file, which devices keep (D98)."""
        data, final = light_copy(checksum)
        return Response(data, media_type="application/json", headers={
            "Cache-Control": "private, max-age=31536000, immutable" if final else "no-store"})

    @app.post("/api/routes/arrange")
    def arrange_routes(_: Device, body: ArrangeIn):
        """What uploaded route files are together: stages or variants (D97). Nothing is stored."""
        return routes.arrange([(f.checksum, f.name, json.loads(light_copy(f.checksum)[0])) for f in body.files],
                              body.how)

    @app.post("/api/pictures/search")
    def look_for_pictures(_: Device, body: LookIn):
        like = settings.files / body.like if body.like and files.CHECKSUM.match(body.like) else None
        return finder.search(pictures.Asked(body.text, [(x.url, x.kind) for x in body.links], body.at, body.round), like)

    @app.get("/api/pictures/preview/{id}")
    def preview_picture(_: Device, id: str):
        data, kind = finder.preview(id)
        return Response(data, media_type=kind, headers={
            "Cache-Control": "private, max-age=3600", "Content-Encoding": "identity",
            "Content-Security-Policy": "default-src 'none'", "X-Content-Type-Options": "nosniff"})

    @app.post("/api/pictures/take")
    def take_picture(_: Device, body: TakeIn):
        """Stores the chosen picture. The record that names it is made by the app, like any edit."""
        got = finder.take(body.id, body.url)
        data = got.pop("data")
        with lock:
            return {**files.store(conn, settings.files, hashlib.sha256(data).hexdigest(), data), **got}

    # --- looking up details --------------------------------------------------------------------------------

    def google_wanted() -> bool:
        """The owner's switch, the same for all devices. On unless it was turned off."""
        with lock:
            rec = changes_mod.get(conn, "settings", setting_id("googleLookups"))
        return rec is None or bool(rec.get("deleted")) or rec.get("value") is not False

    @app.get("/api/lookup")
    def about_lookups(_: Device):
        return {"reads": details.gemini is not None, "google": {
            "key": details.google is not None, "on": google_wanted(), "used": calls.used(), "most": calls.most}}

    @app.post("/api/lookup")
    def look_up(_: Device, body: DetailsIn):
        """Finds details of a place and stores nothing. What the owner takes is saved by the app, like any edit."""
        return details.look(lookup.Asked(body.names, body.area, body.at, [(x.url, x.kind) for x in body.links]), google_wanted())

    @app.post("/api/lookup/link")
    def read_link(_: Device, body: LinkIn):
        """The places that a page names. One that can't be read is an answer too, because the link is kept all the same."""
        return links.read(details.fetch, details.gemini, body.url)

    # --- map areas -----------------------------------------------------------------------------------------

    @app.get("/api/maps")
    def list_maps(_: Device):
        return areas.listing()

    @app.post("/api/maps/estimate")
    def estimate_map(_: Device, body: BoxIn):
        return areas.estimate(body.box)

    @app.post("/api/maps")
    def add_map(_: Device, body: AreaIn):
        return areas.add(body.name, body.box)

    @app.post("/api/maps/world")
    def add_world(_: Device):
        return areas.world()

    @app.post("/api/maps/{id}/update")
    def update_map(_: Device, id: str):
        return areas.update(id)

    @app.delete("/api/maps/{id}")
    def delete_map(_: Device, id: str):
        areas.remove(id)
        return {"removed": id}

    @app.get("/api/maps/files/{name}")
    def get_map(_: Device, name: str):
        path = areas.file(name)
        if path is None:
            raise HTTPException(404, "no such map file")
        # Asked for in pieces (Range). The name holds the build, so what is behind it never changes.
        return FileResponse(path, media_type="application/octet-stream", headers={
            "Cache-Control": "private, max-age=31536000, immutable", "Content-Encoding": "identity",
            "X-Content-Type-Options": "nosniff"})

    # --- snapshots, backup, devices ------------------------------------------------------------------------

    @app.get("/api/snapshots")
    def list_snapshots(_: Device):
        return snapshots.listing(settings.snapshots)

    @app.post("/api/snapshots")
    def post_snapshot(_: Device):
        with lock:
            return snapshots.take(conn, settings.snapshots, "manual")

    @app.post("/api/backup")
    def post_backup(_: Device):
        if not settings.backup_repo:
            raise HTTPException(409, "no backup repository is set (MIRADOR_BACKUP_REPO)")
        return jobs.run_backup(conn, lock, settings)

    @app.get("/api/devices")
    def list_devices(_: Device):
        with lock:
            return auth.devices(conn)

    @app.post("/api/devices")
    def post_device(_: Device, body: DeviceIn):
        try:
            with lock:
                return auth.add_device(conn, body.name, body.kind)
        except auth.AuthError as e:
            raise HTTPException(400, str(e)) from None

    @app.delete("/api/devices/{ref}")
    def delete_device(d: Device, ref: str):
        try:
            with lock:
                return auth.revoke(conn, ref)
        except auth.AuthError as e:
            raise HTTPException(404, str(e)) from None

    # --- the app -------------------------------------------------------------------------------------------

    @app.get("/{path:path}", include_in_schema=False)
    def web(path: str):
        root = settings.web.resolve()
        file = (root / ("index.html" if path in PAGES else path)).resolve()
        if path.startswith("api/") or not file.is_relative_to(root) or not file.is_file():
            missing = "the app isn't built: npm run build in web/" if path in PAGES else "not found"
            raise HTTPException(404, missing)
        # Files under assets/ have their checksum in the name. The rest is asked for again every time.
        cache = "public, max-age=31536000, immutable" if path.startswith("assets/") else "no-cache"
        return FileResponse(file, headers={"Cache-Control": cache, "Content-Security-Policy": CSP,
                                           "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer"})

    return app


def main() -> None:
    """Run the server: python -m mirador.api [--host H] [--port P]. Settings come from MIRADOR_* variables."""
    import argparse

    import uvicorn

    ap = argparse.ArgumentParser(prog="mirador-server")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8000)
    a = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    # Longer than the app's minute between syncs: a connection closed just as it is used again is a failed request.
    uvicorn.run(create_app(Settings.from_env()), host=a.host, port=a.port, log_level="info", timeout_keep_alive=75,
                proxy_headers=True, forwarded_allow_ips="127.0.0.1")


if __name__ == "__main__":
    main()
