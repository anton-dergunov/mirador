"""Makes reading for whoever writes the texts of an import, and one change out of what they wrote.

    bin/mirador export > FOLDER/export.json
    uv run python scripts/vault/texts.py read FOLDER       writes FOLDER/dossier/*.md: each place with all that facts.py, lookups.py and missing.py found
    uv run python scripts/vault/texts.py write FOLDER      reads FOLDER/texts/*.yaml, checks it, and writes FOLDER/texts-change.json for `bin/mirador apply`

A document in texts/ has one entry for each place, by the short id of the dossier. Only what is there changes:

    m3kq9:                          the start of the id; the name behind it, as a comment, helps a reader
      s: Working mill of 1780, with a cafe under the wheel.
      name: Old Mill                 a corrected name; the old one becomes another name, unless `drop` has it
      others: [Alte Mühle]           other names to add
      drop: [Old Mil]                other names to take away
      facts: {price: {text: 12 EUR, source: "https://…"}, opening: null}      with where it is from; null takes one away
      take: [opening]                the found value, though the record has one already, or it isn't sure
      leave: [site]                  a sure value that is wrong after all
      season: {months: [5, 6], text: …}    duration: {min: 2, max: 3, unit: h}    distanceKm: 14    categories: [museums]
      address: Mill Lane 1
      links: {"https://…": Title}    new titles for its links, by address
      add: [{url: "https://…", title: …, kind: article}]
      pages: {More ideas: "new text"}

What a lookup is sure of is taken by itself where the record has nothing yet. The owner's own words (`note`), ratings and
visits can't be changed here.
"""

from __future__ import annotations

import json
import re
import sys
from datetime import UTC, datetime
from pathlib import Path

import yaml
from missing import candidates_for, instead, mine, tasks

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "src"))
from mirador.importing import record_id

KEYS = {"s", "name", "others", "drop", "facts", "take", "leave", "season", "duration", "distanceKm", "ascentM", "categories", "address", "links", "add", "pages"}
SMOKE = re.compile(r"\b(smok(?:e|er|ers|ing)|tobacco|vap(?:e|es|ing)|cigar\w*)\b", re.IGNORECASE)
CYRILLIC = re.compile(r"[\u0400-\u04ff]")
SIZE = 45  # places in one file of the dossier


def loaded(folder: Path) -> tuple[dict, dict, list[dict]]:
    sys.argv.append("--mine")
    export = json.loads((folder / "export.json").read_text(encoding="utf-8"))
    only = mine(folder)
    places = [p for p in export["records"]["places"] if p["id"] in only and not p.get("deleted")]
    return export, {p["id"]: p for p in export["records"]["places"]}, places


def of_places(export: dict, collection: str) -> dict[str, list]:
    out: dict[str, list] = {}
    for r in export["records"][collection]:
        if not r.get("deleted") and r.get("placeId"):
            out.setdefault(r["placeId"], []).append(r)
    return out


def file_of(folder: Path, name: str) -> dict:
    return json.loads((folder / name).read_text(encoding="utf-8")) if (folder / name).exists() else {}


def short(id: str) -> str:
    return id[:6]


def read(folder: Path) -> None:
    export, by_id, places = loaded(folder)
    names = {c["id"]: c["name"] for c in export["records"]["categories"]}
    links, pages, facts, asked, missing = of_places(export, "links"), of_places(export, "pages"), file_of(folder, "facts.json"), file_of(folder, "lookups.json"), file_of(folder, "missing.json")
    lost = {t["id"]: t for t in tasks(export["records"], {p["id"] for p in places}, instead(folder))}

    def order(p):
        path = []
        while p:
            path.insert(0, (p.get("position") or 0, p["name"]))
            p = by_id.get(p.get("parentId"))
        return path

    out = []
    for p in sorted(places, key=order):
        up, path = by_id.get(p.get("parentId")), []
        while up:
            path.append(up["name"])
            up = by_id.get(up.get("parentId"))
        lines = [f"## {short(p['id'])} {p['name']}", f"in {' < '.join(path)} [{', '.join(names[c] for c in p.get('categoryIds') or [])}]" if path else f"[{names[p['categoryIds'][0]]}]"]
        said = {"other names": ", ".join(p.get("otherNames") or []), "summary": p.get("summary"), "OWNER'S WORDS (stay as they are)": p.get("note"),
                "places": "; ".join(" ".join(str(l[k]) for k in ("label", "address", "lat", "lon", "precision") if l.get(k)) for l in p.get("locations") or [])}
        said |= {k: json.dumps(p[k], ensure_ascii=False) for k in ("season", "duration", "distanceKm") if p.get(k)}
        said |= {f"fact {k}": f"{v['text']}{' <' + v['source'] + '>' if v.get('source') else ''}" for k, v in (p.get("facts") or {}).items()}
        lines += [f"- {k}: {v}" for k, v in said.items() if v]
        lines += [f"- link{' [' + x['kind'] + ']' if x.get('kind') else ''}: {x.get('title') or '(no title)'} <{x['url']}>" for x in links.get(p["id"], [])]
        lines += [f"- TEXT \"{x['title']}\", {len(x['body'])} characters{', has Russian' if CYRILLIC.search(x['body']) else ''}" for x in pages.get(p["id"], [])]
        found = facts.get(p["id"], {})
        for i, a in enumerate(found.get("wikipedia", [])[:3]):
            far = f", {a['metres']} m from it" if a.get("metres", 0) and a["metres"] > 300 else ""
            lines.append(f"- Wikipedia {a['lang']} \"{a['title']}\" ({a['about']}{far}): {' '.join(a['text'].split())[:700 if i == 0 else 250]} <{a['url']}>")
        if found.get("site"):
            lines.append(f"- Wikidata, official site: {' '.join(found['site'][:2])}")
        for x in found.get("wikivoyage", [])[:2]:
            detail = "; ".join(f"{k}: {' '.join(str(x[k]).split())[:350]}" for k in ("alt", "address", "directions", "hours", "price", "site", "content", "lastedit", "metres") if x.get(k))
            lines.append(f"- Wikivoyage{'' if x['near'] else ', ANOTHER AREA?'} \"{x['name']}\" on {x['page']}: {detail} <{x['url']}>")
        if a := asked.get(p["id"]):
            if a.get("closed"):
                lines.append(f"- GOOGLE SAYS IT IS CLOSED {a['closed']}")
            for r in a["found"]:
                value = json.dumps(r["value"], ensure_ascii=False) if isinstance(r["value"], dict) else r["value"]
                lines.append(f"- found {r['kind']}{'' if r['sure'] else ' (NOT SURE)'}: {value} ({r['source']}{', by the model' if r['byModel'] else ''}) <{r['url']}>")
        if p["id"] in lost and not places_area(p, export):
            c = candidates_for(folder, missing, lost[p["id"]])
            lines.append("- NO LOCATION YET. " + (" ".join(f"{s[0] if s != 'wikivoyage' else 'v'}{i} {x[0]:.4f},{x[1]:.4f} {x[2]};" for s, list_ in c.items() for i, x in enumerate(list_[:4])) or "Nothing found."))
        out.append("\n".join(lines))
    (folder / "dossier").mkdir(exist_ok=True)
    for old in (folder / "dossier").glob("*.md"):
        old.unlink()
    for i in range(0, len(out), SIZE):
        (folder / "dossier" / f"{i // SIZE + 1:02}.md").write_text("\n\n".join(out[i:i + SIZE]) + "\n", encoding="utf-8")
    print(f"{folder.name}: {len(out)} places in {-(-len(out) // SIZE)} files, {sum(len(x) for x in out) // 1000} thousand characters")


def places_area(p: dict, export: dict) -> bool:
    areas = {c["id"] for c in export["records"]["categories"] if c.get("builtIn")}
    return bool(areas & set(p.get("categoryIds") or []))


def known_urls(p: dict, links: list, found: dict, asked: dict) -> set[str]:
    urls = {x["url"] for x in links} | {f["source"] for f in (p.get("facts") or {}).values() if f.get("source")} | set(found.get("site", []))
    urls |= {x[k] for x in (*found.get("wikipedia", []), *found.get("wikivoyage", [])) for k in ("url", "site") if x.get(k)}
    return urls | {r["url"] for r in asked.get("found", [])} | {r["value"] for r in asked.get("found", []) if r["kind"] == "site"}


def write(folder: Path) -> None:
    export, _, places = loaded(folder)
    seen, today = export["revision"], datetime.now(UTC).strftime("%Y-%m")
    links, pages, facts, asked = of_places(export, "links"), of_places(export, "pages"), file_of(folder, "facts.json"), file_of(folder, "lookups.json")
    cats = yaml.safe_load((folder.parent / "common.yaml").read_text(encoding="utf-8"))["categories"]
    wrong, ops, wrote, by_short = [], [], {}, {short(p["id"]): p for p in places}
    for file in sorted((folder / "texts").glob("*.yaml")):
        for k, x in (yaml.safe_load(file.read_text(encoding="utf-8")) or {}).items():
            if str(k) not in by_short or not isinstance(x, dict) or x.keys() - KEYS:
                wrong.append(f"{file.name} {k}: {'unknown place' if str(k) not in by_short else f'unknown keys {sorted(x.keys() - KEYS)}' if isinstance(x, dict) else 'not a record'}")
            elif str(k) in wrote:
                wrong.append(f"{file.name} {k}: written twice")
            else:
                wrote[str(k)] = x
    for key, p in by_short.items():
        x, at = wrote.get(key, {}), f"{key} {p['name']}"
        fields, mine_, look = {}, links.get(p["id"], []), asked.get(p["id"], {})
        urls = known_urls(p, mine_, facts.get(p["id"], {}), look)
        if "s" in x:
            fields["summary"] = x["s"]
        for k in ("season", "duration", "distanceKm", "ascentM"):
            if k in x:
                fields[k] = x[k]
        if "categories" in x:
            if odd := [c for c in x["categories"] if c not in cats["names"]]:
                wrong.append(f"{at}: no category {odd}")
            else:
                fields["categoryIds"] = [cats.get("ids", {}).get(c) or record_id(cats["source"], cats["names"][c]) for c in x["categories"]]
        others = [*(p.get("otherNames") or []), *([p["name"]] if x.get("name") and x["name"] != p["name"] else []), *x.get("others", [])]
        others = [n for n in dict.fromkeys(others) if n not in x.get("drop", []) and n != x.get("name", p["name"])]
        if x.get("name") and x["name"] != p["name"]:
            fields["name"] = x["name"]
        if others != (p.get("otherNames") or []):
            fields["otherNames"] = others
        new = dict(p.get("facts") or {})
        for k, f in (x.get("facts") or {}).items():
            if f is None:
                new.pop(k, None)
            elif not isinstance(f, dict) or f.keys() - {"text", "source"} or not f.get("text"):
                wrong.append(f"{at}: fact {k} needs text and source")
            elif f.get("source") and f["source"] not in urls and f["source"] not in {a["url"] for a in x.get("add", [])}:
                wrong.append(f"{at}: fact {k} is from {f['source']}, which isn't in the dossier")
            else:
                new[k] = {"text": str(f["text"]), **({"source": f["source"], "checkedAt": today, "byModel": True} if f.get("source") else {})}
        for r in look.get("found", []):
            kind = r["kind"]
            if kind in x.get("leave", []) or not (kind in x.get("take", []) or r["sure"]) or look.get("closed") == "for good":
                continue
            if kind == "site":
                if not any(l.get("kind") == "official" for l in mine_) and not any(a.get("kind") == "official" for a in x.get("add", [])):
                    x = {**x, "add": [*x.get("add", []), {"url": r["value"], "kind": "official"}]}
            elif kind == "duration":
                if not p.get("duration") and "duration" not in x or "duration" in x.get("take", []):
                    fields["duration"] = {**r["value"], **({"byModel": True} if r["byModel"] else {})}
            elif kind not in ("location", "summary") and (kind not in new or kind in x.get("take", [])) and kind not in (x.get("facts") or {}):
                new[kind] = {"text": r["value"], "source": r["url"], "checkedAt": today, **({"byModel": True} if r["byModel"] else {})}
        if new != (p.get("facts") or {}):
            fields["facts"] = new
        if "address" in x:
            spots = [dict(l) for l in p.get("locations") or [{}]]
            spots[0]["address"] = x["address"]
            fields["locations"] = spots
        if fields:
            ops.append({"op": "update", "collection": "places", "id": p["id"], "fields": fields, "seen": seen})
        for url, title in (x.get("links") or {}).items():
            if not (hit := [l for l in mine_ if l["url"] == url]):
                wrong.append(f"{at}: it has no link {url}")
            ops += [{"op": "update", "collection": "links", "id": l["id"], "fields": {"title": title}, "seen": seen} for l in hit]
        last = max((l.get("position") or 0 for l in mine_), default=0)
        for i, a in enumerate(x.get("add", []), 1):
            if old := next((l for l in mine_ if l["url"].rstrip("/") == a["url"].rstrip("/")), None):
                if a.get("kind") and old.get("kind") != a["kind"]:
                    ops.append({"op": "update", "collection": "links", "id": old["id"], "fields": {"kind": a["kind"]}, "seen": seen})
                continue
            ops.append({"op": "create", "collection": "links", "id": record_id(f"texts:{folder.name}", f"{p['id']}/{a['url']}"), "fields": {"placeId": p["id"], "position": last + i, **a}})
        for title, body in (x.get("pages") or {}).items():
            if not (hit := [g for g in pages.get(p["id"], []) if g["title"] == title]):
                wrong.append(f"{at}: it has no text {title!r}")
            ops += [{"op": "update", "collection": "pages", "id": g["id"], "fields": {"body": body}, "seen": seen} for g in hit]
        said = " ".join([str(fields.get("summary") or ""), *(f["text"] for k, f in new.items() if (p.get("facts") or {}).get(k) != f), *(x.get("pages") or {}).values()])
        if SMOKE.search(said):
            wrong.append(f"{at}: says something for smokers: {SMOKE.search(said)[0]}")
        if CYRILLIC.search(said):
            wrong.append(f"{at}: still has Russian text")
        if len(fields.get("summary") or "") > 600:
            wrong.append(f"{at}: the summary has {len(fields['summary'])} characters; one to three sentences are enough")
    if missing := [f"{k} {p['name']}" for k, p in by_short.items() if k not in wrote and p.get("categoryIds") and not p.get("countryCode")]:
        wrong.append(f"{len(missing)} places have no entry: {', '.join(missing[:12])}{' …' if len(missing) > 12 else ''}")
    (folder / "texts-change.json").write_text(json.dumps(ops, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{folder.name}: {len(wrote)} entries, {len(ops)} operations, {len(wrong)} problems", *wrong[:40], sep="\n  ")


if __name__ == "__main__":
    {"read": read, "write": write}[sys.argv[1]](Path(sys.argv[2]))
