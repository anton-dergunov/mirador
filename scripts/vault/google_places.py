"""Asks Google once about each imported place, and keeps the whole answer: position, address, site, opening times.

    uv run python scripts/vault/google_places.py list               how many would be asked, in which order; calls nothing
    uv run python scripts/vault/google_places.py ask                asks; can be stopped with Ctrl-C and started again
    uv run python scripts/vault/google_places.py ask --most 10      only so many calls now

Only for a large import that the owner allowed Google for. A place is asked about once, over all runs. Restaurants, cafes and
shops come first, then museums and the like, then what no free source has a position for, then the others. Towns and regions are never asked about.

It changes no record: the answers go into FOLDER/google.json, and missing.py shows them as the candidates g0, g1 and so on.
1,000 calls a month are free. Every call is counted before it is made, and nothing is asked once the calls of this month
(the server's, this computer's, the rows of private/google-calls.md and those made here) come to 950, or those made here to
850 (600 in January 2027). It also stops when Google refuses three times in a row.
"""

from __future__ import annotations

import json
import re
import sys
import time
from collections import Counter
from functools import cache
from pathlib import Path

from facts import all_tasks
from lookups import ORDER

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src"))
from mirador.cli import Api, Fail, _lookup_keys, config
from mirador.fetch import FetchError
from mirador.google import Calls, Google

ALL, MINE, JANUARY = 950, 850, 600
LAST = {"Experiences & festivals", "Trails", "Walks", "Cycling routes", "Motorcycle routes", "Car routes", "Scenic trains, roads & boats"}


@cache
def free_of(folder: Path, name: str) -> dict:
    return json.loads((folder / name).read_text(encoding="utf-8")) if (folder / name).exists() else {}


def tasks(folders: list[Path]) -> list[tuple[int, Path, dict]]:
    by_name, out, kinds = {f.name: f for f in folders}, [], {}
    for f in folders:
        if not kinds:
            records = json.loads((f / "export.json").read_text(encoding="utf-8"))["records"]
            names = {c["id"]: c["name"] for c in records["categories"]}
            kinds = {p["id"]: [names.get(c) for c in p.get("categoryIds") or []] for p in records["places"]}
    for t in all_tasks(folders):
        if t["area"]:
            continue
        mine = kinds[t["id"]]
        rank = min((i for i, group in enumerate(ORDER) for k in mine if k in group), default=len(ORDER))
        free = any(x.get("lat") is not None for part in ("wikipedia", "wikivoyage") for x in free_of(by_name[t["folder"]], "facts.json").get(t["id"], {}).get(part, []))
        free = free or bool(free_of(by_name[t["folder"]], "overture.json").get(t["id"]))
        if rank > 1 and free:
            rank += 10  # after all that nobody else has found
        out.append((rank + 1 if mine and mine[0] in LAST and rank % 10 == len(ORDER) else rank, by_name[t["folder"]], t))
    return sorted(out, key=lambda x: x[0])


def rows(month: str) -> int:
    """This month's calls in the table of private/google-calls.md."""
    text = (ROOT / "private/google-calls.md").read_text(encoding="utf-8")
    return sum(int(n) for n in re.findall(rf"(?m)^\| {month}-\d\d \| (\d+) \|", text))


def main() -> None:
    what, most = sys.argv[1] if len(sys.argv) > 1 else "", int(sys.argv[sys.argv.index("--most") + 1]) if "--most" in sys.argv else 10**6
    if what not in ("list", "ask"):
        sys.exit(__doc__)
    home = ROOT / "private/import"
    folders = [p for p in sorted(home.iterdir()) if (p / "export.json").exists() and p.name not in ("uk", "vietnam-before")]
    todo = tasks(folders)
    kept = {f: json.loads((f / "google.json").read_text(encoding="utf-8")) if (f / "google.json").exists() else {} for f in folders}
    left = [(f, t) for _, f, t in todo if t["id"] not in kept[f]]
    print(f"{len(todo)} places, {len(todo) - len(left)} asked before, {len(left)} left:", dict(sorted(Counter(r for r, f, t in todo if t["id"] not in kept[f]).items())))
    cfg, count = config(), Calls(home / "google-count.json", MINE)
    month = count._month()
    if month == "2027-01":
        count.most = JANUARY
    try:
        server = Api(cfg).get("/api/lookup")["google"]["used"]
    except Fail as e:
        sys.exit(f"The server can't be asked how many calls it made, so nothing is asked: {e}")
    mac, own = Calls(ROOT / "var/data/google-calls.json").used(), count.used()
    if None in (server, mac, own):
        sys.exit("One of the counts can't be read, so nothing is asked.")
    other = server + mac + rows(month)
    count.most = min(count.most, ALL - other)
    print(f"{month}: {own} calls made here, {other} elsewhere; {max(0, count.most - own)} more are allowed now")
    if what == "list":
        return
    if not (key := _lookup_keys(cfg).get("GOOGLE_MAPS_API_KEY")):
        sys.exit("There is no key for Google in the settings.")
    google, failed, asked, found = Google(key, count), 0, 0, 0
    try:
        for f, t in left:
            if asked >= most or count.used() >= count.most:
                print("That is as many as may be asked now.")
                break
            area = ", ".join(dict.fromkeys([*t["labels"][:1], *(a for a in t["areas"] if a not in t["labels"])]))
            asked += 1
            try:
                said = google.ask(t["name"], area, None)
            except FetchError as e:
                failed += 1
                print(f"{t['name']}: {e}")
                if failed == 3:
                    print("Three times in a row, so it stops here. (429) means a limit in Google Cloud: raise the daily quota of 'Places API (New)', then start again.")
                    break
                time.sleep(2)
                continue
            failed, found = 0, found + bool(said)
            kept[f][t["id"]] = {"name": t["name"], "asked": f"{t['name']}, {area}", "when": time.strftime("%Y-%m-%d"), "places": said}
            new = f / "google.new"
            new.write_text(json.dumps(kept[f], ensure_ascii=False, indent=1), encoding="utf-8")
            new.replace(f / "google.json")
            if asked % 25 == 0:
                print(f"{asked} asked, {found} with an answer; now {f.name}: {t['name']}", flush=True)
            time.sleep(0.25)
        else:
            print("All places were asked.")
    except KeyboardInterrupt:
        print("\nStopped. Start it again to go on.")
    print(f"{asked} calls in this run, {found} with an answer; {count.used()} made here this month.")


if __name__ == "__main__":
    main()
