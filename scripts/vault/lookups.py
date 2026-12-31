"""Asks the server's own lookup about the places of a folder that have a location, and keeps what it says.

    bin/mirador export > FOLDER/export.json
    uv run python scripts/vault/lookups.py list FOLDER...                           how many would be asked, by order
    uv run python scripts/vault/lookups.py ask FOLDER... --most N [--minutes N]     writes FOLDER/lookups.json; can be stopped and resumed

Only for a large import that the owner allowed Google for: the lookup spends the server's free calls (docs/agent-places.md,
rule 8). The server counts them itself. `--most` is where this stops, in calls of this month, so that some are left for the
app. It also stops when Google is off, doesn't answer three times in a row, or no longer has a count.

It changes no record. A place is asked about once. Restaurants, cafes and shops come first, then museums and whatever else
has opening times, then landmarks; areas, landscapes, streets and trails never.
"""

from __future__ import annotations

import json
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

from missing import mine

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "src"))
from mirador.cli import Api, Fail, config

ORDER = [("Cafes", "Coffee shops", "Tea houses", "Restaurants", "Shops", "Vegan", "Markets", "Classes & workshops", "Concerts & clubs"),
         ("Museums & galleries", "Theatres & shows", "Attractions & theme parks", "Swimming & spas", "Cinemas", "Castles & palaces", "Wildlife & zoos"),
         ("Gardens & parks", "Ruins & ancient sites", "Temples & churches", "Activities", "Places to stay", "Seasonal fields & picking"),
         ("Landmarks & views",)]
PAUSE = 6.5  # the server's small model answers ten questions a minute
CALM = 4  # without the model: the server asks OpenStreetMap each time, which closes the door to whoever asks in bulk


def tasks(export: dict, only: set[str]) -> list[dict]:
    places = {p["id"]: p for p in export["places"] if not p.get("deleted")}
    names = {c["id"]: c["name"] for c in export["categories"]}
    links: dict[str, list] = {}
    for l in export["links"]:
        if not l.get("deleted") and l.get("placeId") and not l.get("categoryId"):
            links.setdefault(l["placeId"], []).append({"url": l["url"], "kind": l.get("kind")})
    out = []
    for p in places.values():
        kinds = [names.get(c) for c in p.get("categoryIds") or []]
        rank = min((i for i, group in enumerate(ORDER) for k in kinds if k in group), default=None)
        at = next(((l["lat"], l["lon"]) for l in p.get("locations") or [] if l.get("lat") is not None and l.get("precision") != "approximate"), None)
        if p["id"] not in only or rank is None or at is None:
            continue
        path, up = [], places.get(p.get("parentId"))
        while up and len(path) < 3:
            path.append(up["name"])
            up = places.get(up.get("parentId"))
        out.append({"id": p["id"], "rank": rank, "body": {
            "names": [n[:200] for n in [p["name"], *(p.get("otherNames") or [])]][:10], "area": ", ".join(path)[:200], "at": at,
            "links": sorted(links.get(p["id"], []), key=lambda x: x["kind"] != "official")[:20]}})
    return out


def main() -> None:
    what, args = sys.argv[1], sys.argv[2:]
    options = {a: float(args[args.index(a) + 1]) for a in ("--most", "--minutes") if a in args}
    folders = [Path(a) for a in args if not a.startswith("--") and not a.replace(".", "").isdigit()]
    sys.argv.append("--mine")
    todo, kept, exports = [], {}, {}
    for f in folders:
        text = (f / "export.json").read_text(encoding="utf-8")
        if text not in exports:
            exports[text] = json.loads(text)["records"]
        file = f / "lookups.json"
        kept[f] = json.loads(file.read_text(encoding="utf-8")) if file.exists() else {}
        todo += [(t["rank"], f, t) for t in tasks(exports[text], mine(f)) if t["id"] not in kept[f]]
    todo.sort(key=lambda x: x[0])
    print(f"{len(todo)} to ask,", {i: sum(r == i for r, _, _ in todo) for i in range(len(ORDER))}, f"{sum(map(len, kept.values()))} asked before", flush=True)
    if what != "ask":
        return
    api, most, until = Api(config()), options["--most"], time.monotonic() + 60 * options.get("--minutes", 1e6)
    asked = silent = 0
    why = "all done"
    for _, f, t in todo:
        google = api.get("/api/lookup")["google"]
        if not google["on"] or google["used"] is None or google["used"] >= most or silent >= 3 or time.monotonic() > until:
            why = f"stopped, with Google at {google}" + (", which didn't answer three times" if silent >= 3 else "")
            break
        began = time.monotonic()
        try:
            said = api.post("/api/lookup", t["body"])
        except Fail as e:
            print(f"{t['body']['names'][0]}: {e}", flush=True)
            silent += 1
            continue
        failed = {x["source"]: x["why"] for x in said["failed"]}
        silent = silent + 1 if "Google" in failed else 0
        asked += 1
        if "OpenStreetMap" in failed:
            print(f"{t['body']['names'][0]}: OpenStreetMap: {failed['OpenStreetMap']}", flush=True)
        kept[f][t["id"]] = {"name": t["body"]["names"][0], "when": datetime.now(UTC).strftime("%Y-%m-%d"), **said}
        (f / "lookups.json").write_text(json.dumps(kept[f], ensure_ascii=False, indent=1), encoding="utf-8")
        read = any(r["byModel"] for r in said["found"]) or any("its own site" in x for x in failed)
        time.sleep(max(0, (PAUSE if read else CALM) - (time.monotonic() - began)))
    print(f"{asked} asked; {why}; Google {api.get('/api/lookup')['google']}", flush=True)


if __name__ == "__main__":
    main()
