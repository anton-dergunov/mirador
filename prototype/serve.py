# /// script
# requires-python = ">=3.12"
# dependencies = ["starlette", "uvicorn"]
# ///
"""Serves the mockups, the private sample content and the map files, and collects the owner's notes.

  uv run prototype/serve.py      # http://127.0.0.1:8792, this machine only; Tailscale puts HTTPS in front
"""
import json, os, secrets, time
from pathlib import Path
import uvicorn
from starlette.applications import Starlette
from starlette.responses import JSONResponse
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

HERE = Path(__file__).resolve().parent
PRIVATE = Path(os.environ.get("MOCKUPS", HERE.parent / "private/mockups"))
TESTED = HERE.parent / "experiments/offline-map"
NOTES = PRIVATE / "feedback.jsonl"
# The offline map test's own areas, except London, which is inside South East England here.
MAPS = {f.stem: f for d in (TESTED / "maps", PRIVATE / "maps") if d.is_dir() for f in sorted(d.glob("*.pmtiles"))}

class Fresh(StaticFiles):
    """Everything is checked again on each load, so that a reload always shows the newest mockup."""
    async def get_response(self, path, scope):
        r = await super().get_response(path, scope)
        r.headers["Cache-Control"] = "public, max-age=86400" if "/pictures" in scope.get("root_path", "") else "no-cache"
        return r

class Maps(StaticFiles):
    def lookup_path(self, path):
        f = MAPS.get(Path(path).stem)
        return (str(f), f.stat()) if f else ("", None)

def notes():
    """Notes in order; a later line with the same id adds to it (an answer, or that it was handled)."""
    out = {}
    for line in NOTES.read_text().splitlines() if NOTES.exists() else []:
        if line.strip():
            n = json.loads(line); out[n["id"]] = {**out.get(n["id"], {}), **n}
    return list(out.values())

async def notes_api(request):
    if request.method == "GET": return JSONResponse(notes())
    origin = request.headers.get("origin", "")
    if origin.split("://")[-1] != request.headers.get("host") or request.headers.get("content-type") != "application/json":
        return JSONResponse({"error": "not from the mockup"}, 403)
    raw = await request.body()
    if len(raw) > 20000: return JSONResponse({"error": "too long"}, 413)
    sent = json.loads(raw)
    note = {k: sent.get(k) for k in ("text", "screen", "direction", "switches", "device", "window")}
    if not str(note["text"] or "").strip(): return JSONResponse({"error": "empty"}, 400)
    note = {"id": secrets.token_hex(4), "at": time.strftime("%Y-%m-%d %H:%M"), **note}
    PRIVATE.mkdir(parents=True, exist_ok=True)
    with NOTES.open("a") as f: f.write(json.dumps(note, ensure_ascii=False) + "\n")
    return JSONResponse(note)

async def maps_api(_): return JSONResponse([k for k in MAPS if k != "london"])

async def data(_):
    f = PRIVATE / "data.json"
    return JSONResponse(json.loads(f.read_text()), headers={"Cache-Control": "no-cache"}) if f.exists() else JSONResponse({}, 404)

app = Starlette(routes=[
    Route("/api/notes", notes_api, methods=["GET", "POST"]), Route("/api/maps", maps_api), Route("/private/data.json", data),
    Mount("/private/pictures", Fresh(directory=PRIVATE / "pictures", check_dir=False)),
    Mount("/maps", Maps(directory=PRIVATE, check_dir=False)),
    Mount("/map-assets", Fresh(directory=TESTED / "public")),
    Mount("/", Fresh(directory=HERE / "dist", html=True)),
])

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("PORT", 8792)), log_level="warning")
