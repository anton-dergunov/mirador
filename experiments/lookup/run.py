"""Can a small model be trusted to read a place's own site? See README.md.

  uv run python experiments/lookup/run.py collect EXPORT.json NAMES.txt OUT   fetch the pages, once
  uv run python experiments/lookup/run.py google EXPORT.json OUT             one question to Google for each place
  uv run python experiments/lookup/run.py ask OUT MODEL [MODEL …]            ask each model, and check its answers
"""

import itertools
import json
import os
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, replace
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from mirador import gemini
from mirador.fetch import MAX_PAGE, Fetch, FetchError
from mirador.gemini import Gemini, ModelError
from mirador.google import Google, choose
from mirador.osm import Osm
from mirador.reading import FORM, RULES, Page, about_it, believed, next_pages, page, question

MONEY = re.compile(r"[£€$]\s*[\d.,]+(\s*/\s*[£€$]?[\d.]+)?|\b\d+([.,]\d\d)?\s*(€|euros?|pounds?|GBP|EUR)\b")


def collect(export: str, names: str, out: Path) -> None:
    records = json.loads(Path(export).read_text())["records"]
    byid = {p["id"]: p for p in records["places"]}
    fetch = Fetch()
    osm = Osm(fetch)

    def one(name: str) -> dict:
        p = next(p for p in byid.values() if p["name"] == name and not p.get("deleted"))
        area = byid.get(p.get("parentId"), {}).get("name", "")
        at = next(((x["lat"], x["lon"]) for x in p.get("locations") or [] if x.get("lat") is not None), None)
        links = [x["url"] for x in records["links"] if x.get("placeId") == p["id"] and x.get("kind") == "official" and not x.get("deleted")]
        d = {"name": name, "area": area, "had": links[:1], "osm": None, "pages": [], "why": ""}
        try:
            spot = osm.find([name, *p.get("otherNames", [])], area, at)
            d["osm"] = spot and asdict(spot)
        except FetchError as e:
            d["why"] = f"osm: {e}"
        site = (links or [spot.site if d["osm"] else None])[0]
        if not site:
            return {**d, "why": d["why"] or "no site known"}
        try:
            first = page(fetch(site, MAX_PAGE, seconds=8))
        except FetchError as e:
            return {**d, "why": str(e)}
        with ThreadPoolExecutor(3) as ex:
            more = list(ex.map(lambda u: _try(fetch, u), next_pages(first)))
        d["pages"] = [asdict(x) for x in [first, *filter(None, more)]]
        d["named"] = len(about_it(name, [first, *filter(None, more)]))
        return d

    with ThreadPoolExecutor(8) as ex:
        found = list(ex.map(one, [x for x in Path(names).read_text().splitlines() if x.strip()]))
    out.mkdir(parents=True, exist_ok=True)
    (out / "pages.json").write_text(json.dumps(found, indent=1, ensure_ascii=False))
    for d in found:
        o = d["osm"]
        print(f"{d['name'][:34]:34} osm {'yes' if o else '-':3} hours {(o or {}).get('tags', {}).get('opening_hours', '-')[:32]:32} "
              f"site {'mine' if d['had'] else 'osm' if o and o['site'] else '-':4} named {d.get('named', '-')!s:5} "
              f"pages {[len(p['text']) for p in d['pages']]} {d['why']}")


LEDGER, MOST = Path(__file__).parents[2] / "private/google-calls.md", 50  # of the 1,000 free ones a month; the server has its own share


def book(calls: int, why: str, ledger: Path = LEDGER) -> None:
    """Writes the calls down before they are made, and refuses if they would go over the month's limit."""
    if not ledger.exists():
        sys.exit(f"{ledger} is missing: without it nobody knows how many calls were made this month")
    today, text = datetime.now(ZoneInfo("America/Los_Angeles")).date().isoformat(), ledger.read_text()
    made = sum(int(n) for n in re.findall(rf"(?m)^\| {today[:7]}-\d\d \| (\d+) \|", text))
    if made + calls > MOST:
        sys.exit(f"{made} calls to Google were made this month, and {calls} more would go over {MOST}")
    ledger.write_text(f"{text.rstrip()}\n| {today} | {calls} | {why} |\n")
    print(f"{made + calls} of {MOST} calls to Google this month")


class Booked:
    """`book` wrote the calls down already."""

    def take(self) -> None:
        pass


def google(export: str, out: Path) -> None:
    """Asks once for each place and keeps the answers, so that how one is chosen can be changed without asking again."""
    records = json.loads(Path(export).read_text())["records"]
    byid, there = {p["id"]: p for p in records["places"]}, out / "google.json"
    said = json.loads(there.read_text()) if there.exists() else {}
    client = Google(os.environ["GOOGLE_MAPS_API_KEY"], Booked())

    def about(name: str) -> tuple[list[str], str, tuple[float, float] | None]:
        p = next(p for p in byid.values() if p["name"] == name and not p.get("deleted"))
        at = next(((x["lat"], x["lon"]) for x in p.get("locations") or [] if x.get("lat") is not None), None)
        return [name, *p.get("otherNames", [])], byid.get(p.get("parentId"), {}).get("name", ""), at

    places = json.loads((out / "pages.json").read_text())
    if new := sum(d["name"] not in said for d in places):
        book(new, f"Experiment, {out.name} set of places")
    for d in places:
        if d["name"] not in said:
            names, area, at = about(d["name"])
            try:
                said[d["name"]] = client.ask(names[0], area, at)
            except FetchError as e:
                print(d["name"], e)
                break
            finally:
                there.write_text(json.dumps(said, indent=1, ensure_ascii=False))
    for d in places:
        spot = choose(said.get(d["name"], []), *about(d["name"]))
        d["google"] = spot and asdict(spot)
        near = [(x.get("displayName") or {}).get("text") for x in said.get(d["name"], [])]
        print(f"\n{d['name'][:40]:40} {'found ' + spot.names[0] if spot else 'NOTHING of ' + str(near)}")
        if spot:
            print(f"   {spot.tags.get('status')} | mine {d['had']} | osm {(d['osm'] or {}).get('site')} | google {spot.site}")
            print(f"   google {spot.tags.get('opening_hours')}\n   osm    {(d['osm'] or {}).get('tags', {}).get('opening_hours')}")


def _try(fetch: Fetch, url: str) -> Page | None:
    try:
        return page(fetch(url, MAX_PAGE, seconds=8))
    except FetchError:
        return None


def ask(out: Path, models: list[str]) -> None:
    places = [d for d in json.loads((out / "pages.json").read_text()) if d["pages"]]
    today = date.today()
    mine = [(d, about_it(d["name"], [Page(**p) for p in d["pages"]])) for d in places]
    jobs = [(m, d["name"], d["area"], pages) for m in models for d, pages in mine if pages]
    # Traps. The pages of the next place, asked about this one: code has to stop these, and the model is asked only to see
    # what would happen without. And pages from which every amount is cut out: the only right price is none.
    wrong = [(a, b) for a, b in itertools.pairwise(places)][::5]
    print("the wrong pages that code lets through:", [a["name"] for a, b in itertools.pairwise(places) if about_it(a["name"], [Page(**p) for p in b["pages"]])])
    jobs += [(m, f"WRONG PAGES {a['name']}", a["area"], [Page(**p) for p in b["pages"]]) for m in models for a, b in wrong]
    priced = [(d, pages) for d, pages in mine if any(MONEY.search(p.text) for p in pages)][::3]
    jobs += [(m, f"NO PRICES {d['name']}", d["area"], [replace(p, text=MONEY.sub("", p.text)) for p in pages]) for m in models for d, pages in priced]
    gemini.A_MINUTE = 100
    clients = {m: Gemini(os.environ["GEMINI_API_KEY"], m) for m in models}

    turn = {m: [threading.Lock(), 0.0] for m in models}  # the free tier takes about 15 questions a minute

    def one(job) -> dict:
        with turn[job[0]][0]:
            time.sleep(max(0.0, turn[job[0]][1] - time.monotonic()))
            turn[job[0]][1] = time.monotonic() + 4.05
        m, name, area, pages = job
        try:
            said = clients[m].ask(RULES, question(re.sub("^(WRONG PAGES|NO PRICES) ", "", name), area, pages, today), FORM)
        except ModelError as e:
            return {"model": m, "name": name, "error": str(e)}
        return {"model": m, "name": name, "said": said}

    with ThreadPoolExecutor(16) as ex:
        answers = list(ex.map(one, jobs))
    (out / "answers.json").write_text(json.dumps(answers, indent=1, ensure_ascii=False))  # before anything can go wrong
    for a, (_, _, _, pages) in zip(answers, jobs, strict=True):
        if "said" in a:
            kept, a["dropped"] = believed(a["said"], pages, today)
            a["kept"] = [asdict(k) for k in kept]
    (out / "answers.json").write_text(json.dumps(answers, indent=1, ensure_ascii=False))
    for a in answers:
        print(f"\n## {a['name']} [{a['model']}] {a.get('error', '')}")
        for k in a.get("kept", []):
            print(f"  {k['kind']:9} {k['value']}\n            « {' … '.join(k['quotes'])[:260]} »")
        for kind, value, why in a.get("dropped", []):
            print(f"  DROPPED {kind}: {value[:110]} ({why})")


if __name__ == "__main__":
    what, *rest = sys.argv[1:]
    if what == "collect":
        collect(rest[0], rest[1], Path(rest[2]))
    elif what == "google":
        google(rest[0], Path(rest[1]))
    else:
        ask(Path(rest[0]), rest[1:])
