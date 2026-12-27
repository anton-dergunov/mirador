"""mirador: the command line. It talks to the server's API, so a change made here shows in the app at once.

  mirador serve [--port N]                     run the server here, on ./var
  mirador deploy                               ship the code to the server, rebuild, wait until healthy
  mirador status | logs [-n N] | url
  mirador list [PATH] [--all] [--tree] [--proposed | --rejected]
  mirador show PATH|ID [--json]
  mirador add place NAME [--in PATH] [--category NAME]... [field=value]...
  mirador add COLLECTION field=value...        a link, visit, trip, …: mirador add links placeId=… url=…
  mirador edit PATH|ID [--seen REVISION] field=value...
                                               value: text, JSON (5, [..], {..}, null) or @file
  mirador delete PATH|ID [--children up]
  mirador apply FILE|-                         a plan file (docs/agent-places.md), or a JSON list of operations
  mirador upload FILE...                       pictures and route files; prints the checksum that a record names
  mirador route PATH|ID FILE... [--name NAME] [--as stages|variants]
                                               gives a place its route from GPX, KML or KMZ files
  mirador import FILE [--dry-run]              everything a source has, again and again (docs/architecture.md)
  mirador undo CHANGE                          a change's id or revision number
  mirador history PATH|ID | changes [-n N]
  mirador export [-o FILE]
  mirador snapshot | snapshots | backup | restore NAME | restore --git DIR
  mirador device add NAME [--cli] | device list | device revoke NAME

Every write takes --dry-run, -m MESSAGE and --owner-asked. Changes made here are authored "agent", since
agents are the command line's main users: an agent proposes places, and never adds, accepts, rejects, rates,
visits or deletes, unless the owner asked for it (--owner-asked). Scripts may say --author import.

A refused change names a code and what to do: stale (exit code 3: somebody changed it since you read it, so
read again and decide anew), needs_owner, not_found, deleted, exists, still_holds, loop, invalid,
nothing_to_change (exit code 1). Nothing of a refused change is written.

list and show print the revision they read. Given back as --seen, or as the plan's first line, it refuses an
edit of a field that somebody has changed since then.

Places are named by path, "Norland/Lower Lakes/Old Mill", by a unique name, or by id.
Settings: .mirador-deploy beside the README (see .mirador-deploy.example); MIRADOR_* variables win.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import shlex
import subprocess
import sys
import time
from pathlib import Path

import httpx

REPO = Path(__file__).resolve().parents[2]
PROFILE = REPO / ".mirador-deploy"
TOKENS = REPO / ".mirador-token"
KEYS = ("MIRADOR_TARGET", "MIRADOR_ROOT", "MIRADOR_PORT", "MIRADOR_URL", "MIRADOR_UID", "MIRADOR_GID",
        "MIRADOR_HELPER", "MIRADOR_TZ", "MIRADOR_BACKUP_REPO", "MIRADOR_BACKUP_TOKEN_FILE", "MIRADOR_PROTOMAPS_KEY_FILE",
        "MIRADOR_CONTACT", "MIRADOR_LOOKUP_KEYS_FILE", "MIRADOR_DEVICE_NAME")
DEFAULTS = {"MIRADOR_TARGET": "local", "MIRADOR_PORT": "8765", "MIRADOR_HELPER": "sudo -n /usr/local/sbin/deploy-mirador",
            "MIRADOR_DEVICE_NAME": "laptop"}
ID = re.compile(r"^[a-z0-9]{15}$")


class Fail(Exception):
    code = 1


class RefusedChange(Fail):
    """The server refused a change: its code, what is known about it, and what to do."""

    def __init__(self, body: dict):
        self.code = 3 if body["code"] == "stale" else 1
        self.body = body
        lines = [f"refused [{body['code']}]: {body['message']}"]
        lines += [f"  {k}: {json.dumps(v, ensure_ascii=False)}" for k, v in (body.get("details") or {}).items()]
        super().__init__("\n".join([*lines, f"  what to do: {body['advice']}"]))


def die(msg: str, code: int = 1):
    print(f"mirador: {msg}", file=sys.stderr)
    sys.exit(code)


# --- settings and the connection -------------------------------------------------------------------------------


def config() -> dict:
    cfg = dict(DEFAULTS)
    if PROFILE.exists():
        for n, line in enumerate(PROFILE.read_text(encoding="utf-8").splitlines(), 1):
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            k, sep, v = line.partition("=")
            k, v = k.strip(), v.strip().strip('"').strip("'")
            if not sep or k not in KEYS:
                die(f"{PROFILE.name} line {n}: unknown setting {k!r}")
            if v:
                cfg[k] = v
    for k in KEYS:
        if os.environ.get(k):
            cfg[k] = os.environ[k]
    cfg["local"] = cfg["MIRADOR_TARGET"] == "local"
    if cfg["local"]:  # this machine, whatever address the profile gives the server
        cfg["MIRADOR_URL"] = os.environ.get("MIRADOR_URL") or f"http://127.0.0.1:{cfg['MIRADOR_PORT']}"
    if not cfg.get("MIRADOR_URL"):
        die(f"set MIRADOR_URL in {PROFILE.name}")
    cfg["MIRADOR_URL"] = cfg["MIRADOR_URL"].rstrip("/")
    return cfg


def _tokens() -> dict:
    try:
        return json.loads(TOKENS.read_text())
    except (OSError, ValueError):
        return {}


def _save_token(url: str, token: str) -> None:
    t = _tokens()
    t[url] = token
    TOKENS.touch(mode=0o600, exist_ok=True)
    TOKENS.write_text(json.dumps(t, indent=1) + "\n")
    os.chmod(TOKENS, 0o600)


def _ssh(cfg, remote: str, check=True, **kw):
    return subprocess.run(["ssh", cfg["MIRADOR_TARGET"], remote], check=check, **kw)


def _helper(cfg, args: str, **kw):
    return _ssh(cfg, f"{cfg['MIRADOR_HELPER']} {args}", **kw)


def _local_env(cfg) -> dict:
    env = dict(os.environ)
    env.setdefault("MIRADOR_ROOT", str(REPO / "var"))
    if "MIRADOR_PROTOMAPS_KEY" not in env and (key := _protomaps_key(cfg)):
        env["MIRADOR_PROTOMAPS_KEY"] = key
    if cfg.get("MIRADOR_CONTACT"):
        env.setdefault("MIRADOR_CONTACT", cfg["MIRADOR_CONTACT"])
    for k, v in _lookup_keys(cfg).items():
        if v:
            env.setdefault(k, v)
    env.setdefault("MIRADOR_GOOGLE_MOST", "40")  # its share of the free calls; the server has the rest (google.py)
    return env


def _pair_code(cfg) -> str:
    """A pairing code for this computer, made where the database is."""
    name = cfg["MIRADOR_DEVICE_NAME"]
    if cfg["local"]:
        out = subprocess.run([sys.executable, "-m", "mirador.admin", "pair", name, "--kind", "cli"],
                             env=_local_env(cfg), capture_output=True, text=True, check=False)
    else:
        out = _helper(cfg, f"pair {shlex.quote(name)}", check=False, capture_output=True, text=True)
    if out.returncode != 0:
        raise Fail("couldn't make a pairing code: " + (out.stderr.strip() or out.stdout.strip()))
    return json.loads(out.stdout)["code"]


class Api:
    def __init__(self, cfg):
        self.cfg = cfg
        self.url = cfg["MIRADOR_URL"]
        self.http = httpx.Client(base_url=self.url, timeout=httpx.Timeout(30, read=600))

    def _token(self, fresh: bool = False) -> str:
        token = None if fresh else _tokens().get(self.url)
        if token:
            return token
        code = _pair_code(self.cfg)
        try:
            r = self.http.post("/api/pair", json={"code": code})
        except httpx.TransportError as e:
            raise Fail(f"can't reach {self.url}: {e}") from None
        if r.status_code != 200:
            raise Fail(f"pairing failed: {r.text}")
        token = r.json()["token"]
        _save_token(self.url, token)
        print(f"(this computer is now signed in as {self.cfg['MIRADOR_DEVICE_NAME']!r})", file=sys.stderr)
        return token

    def call(self, method: str, path: str, **kw):
        for attempt in (0, 1):
            headers = {"Authorization": f"Bearer {self._token(fresh=attempt == 1)}"}
            try:
                r = self.http.request(method, path, headers=headers, **kw)
            except httpx.TransportError as e:
                hint = " (start it with: mirador serve)" if self.cfg["local"] else ""
                raise Fail(f"can't reach {self.url}{hint}: {e}") from None
            if r.status_code != 401:
                break
        if r.status_code in (409, 422) and r.headers.get("content-type", "").startswith("application/json"):
            body = r.json()
            if body.get("status") == "refused":
                raise RefusedChange(body)
        if r.status_code >= 400:
            try:
                detail = r.json().get("detail")
            except ValueError:
                detail = r.text[:300]
            raise Fail(f"{r.status_code}: {detail}")
        return r.json()

    def get(self, path, **params):
        return self.call("GET", path, params=params or None)

    def post(self, path, body=None):
        return self.call("POST", path, json=body or {})


# --- places by path --------------------------------------------------------------------------------------------


class Index:
    """All records, to name places by path and draw lists."""

    def __init__(self, api: Api, deleted: bool = False):
        body = api.get("/api/records", deleted=str(deleted).lower())
        self.records = body["records"]
        self.revision = body["revision"]
        self.places = {p["id"]: p for p in self.records.get("places", [])}
        self.categories = {c["id"]: c for c in self.records.get("categories", [])}
        self.children: dict[str | None, list[dict]] = {}
        for p in self.places.values():
            self.children.setdefault(p.get("parentId"), []).append(p)
        for v in self.children.values():
            v.sort(key=lambda p: (p.get("position") or math.inf, p["name"].lower()))

    def path(self, p: dict) -> str:
        parts, seen = [], set()
        while p and p["id"] not in seen:
            seen.add(p["id"])
            parts.append(p["name"])
            p = self.places.get(p.get("parentId"))
        return "/".join(reversed(parts))

    def category(self, ref: str) -> str:
        if ref in self.categories:
            return ref
        there = [c for c in self.categories.values() if not c.get("deleted")]
        hits = [c["id"] for c in there if c["name"].lower() == ref.lower()] or [  # else by a former name
            c["id"] for c in there if ref.lower() in (n.lower() for n in c.get("otherNames", []))]
        if len(hits) != 1:
            raise Fail(f"no category {ref!r}" if not hits else f"{ref!r} names several categories: {hits}")
        return hits[0]

    def find(self, ref: str) -> dict:
        if ID.match(ref) and ref in self.places:
            return self.places[ref]
        segments = ref.strip("/").split("/")
        found = self._walk(None, segments)
        if len(found) == 1:
            return found[0]
        if len(found) > 1:
            raise Fail(f"{ref!r} names several places: " + ", ".join(f"{self.path(p)} ({p['id']})" for p in found))
        if len(segments) == 1:  # a unique name anywhere
            hits = [p for p in self.places.values() if p["name"].lower() == ref.lower()]
            if len(hits) == 1:
                return hits[0]
            if hits:
                raise Fail(f"{ref!r} names several places: "
                           + ", ".join(f"{self.path(p)} ({p['id']})" for p in hits))
        raise Fail(f"no place {ref!r}")

    def _walk(self, parent: str | None, segments: list[str]) -> list[dict]:
        """Match segments against names, letting a name contain '/'."""
        out = []
        for n in range(len(segments), 0, -1):
            name = "/".join(segments[:n]).lower()
            for child in self.children.get(parent, []):
                if child["name"].lower() == name:
                    out.extend([child] if n == len(segments) else self._walk(child["id"], segments[n:]))
        return out

    def line(self, p: dict) -> str:
        stars = " " + "★" * p["rating"] if p.get("rating") else ""
        cats = [self.categories[c]["name"] for c in p.get("categoryIds", []) if c in self.categories]
        inside = len([c for c in self.children.get(p["id"], []) if not c.get("state")])
        bits = [f"{p['name']}{stars}"]
        if cats:
            bits.append(f"[{', '.join(cats)}]")
        if inside:
            bits.append(f"({inside} inside)")
        if p.get("state"):
            bits.append(f"<{p['state']}>")
        if p.get("deleted"):
            bits.append("<deleted>")
        bits.append(p["id"])
        return "  ".join(bits)


# --- values on the command line --------------------------------------------------------------------------------


def _text_fields(collection: str) -> set[str]:
    """Fields whose value is text in the model: a value given for them is never read as JSON."""
    from .models import TYPES
    model = TYPES.get(collection)
    if model is None:
        return set()
    out = set()
    for name, prop in model.model_json_schema()["properties"].items():
        kinds = {x.get("type") for x in prop.get("anyOf", [prop])}
        if kinds <= {"string", "null"} and "string" in kinds:
            out.add(name)
    return out


def parse_fields(pairs: list[str], collection: str = "places") -> dict:
    text = _text_fields(collection)
    out = {}
    for pair in pairs:
        k, sep, v = pair.partition("=")
        if not sep or not k:
            raise Fail(f"expected field=value, got {pair!r}")
        if v.startswith("@"):
            out[k] = Path(v[1:]).expanduser().read_text(encoding="utf-8").rstrip("\n")
            continue
        if k in text and v != "null":
            out[k] = v
            continue
        try:
            parsed = json.loads(v)
            out[k] = parsed if not isinstance(parsed, str) else v
        except ValueError:
            out[k] = v
    return out


def show_result(r: dict, ix: Index | None = None) -> None:
    verb = {"applied": "Applied", "dry-run": "Dry run, nothing written"}.get(r["status"], r["status"])
    tail = f" as revision {r['revision']}" if r["status"] == "applied" else ""
    print(f"{verb}{tail}: change {r['id']} by {r['author']}" + (f" ({r['message']})" if r.get("message") else ""))
    for rec in r["records"]:
        place = ix.places.get(rec["id"]) if ix and rec["collection"] == "places" else None
        print(f"  {rec['op']} {rec['collection']}/{rec['id']}" + (f"  {ix.path(place)}" if place else ""))
        for f, v in rec["fields"].items():
            print(f"    {f}: {json.dumps(v['before'], ensure_ascii=False)} -> {json.dumps(v['after'], ensure_ascii=False)}")
    for s in r.get("skipped") or []:
        print(f"  left alone: {s['collection']}/{s['id']}" + (f".{s['field']}" if s.get("field") else "")
              + f" ({s['reason']})")
    if r.get("repeated"):
        print("  (this change had been applied before; nothing new was written)")


def write(api: Api, a, ops: list[dict], message: str | None = None, ix: Index | None = None) -> dict:
    body = {"ops": ops, "message": a.message or message, "dryRun": a.dry_run, "ownerAsked": a.owner_asked}
    if a.author:
        body["author"] = a.author
    r = api.post("/api/changes", body)
    show_result(r, ix)
    return r


# --- commands --------------------------------------------------------------------------------------------------


def cmd_serve(cfg, a):
    env = _local_env(cfg)
    env.setdefault("MIRADOR_WEB", str(REPO / "web/dist"))
    env.setdefault("MIRADOR_JOBS", "off" if a.no_jobs else "on")
    print(f"Serving {env['MIRADOR_ROOT']} on http://127.0.0.1:{a.port}  (Ctrl-C stops)")
    os.execvpe(sys.executable, [sys.executable, "-m", "mirador.api", "--port", str(a.port)], env)


def _version() -> str:
    try:
        v = subprocess.run(["git", "describe", "--always", "--dirty"], cwd=REPO, capture_output=True, text=True,
                           check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        v = "unknown"
    return f"{v} {time.strftime('%Y-%m-%d %H:%M')}"


def _build_web(version: str) -> None:
    """Build the app here and ship the files, so that neither the server nor the image needs Node."""
    web = REPO / "web"
    if not (web / "node_modules").is_dir():
        subprocess.run(["npm", "ci"], cwd=web, check=True)
    subprocess.run(["npm", "run", "--silent", "build"], cwd=web, check=True,
                   env={**os.environ, "MIRADOR_VERSION": version})


def _local_tz() -> str:
    try:
        target = os.readlink("/etc/localtime")
    except OSError:
        return os.environ.get("TZ", "")
    return target.split("zoneinfo/", 1)[1] if "zoneinfo/" in target else ""


def _secret(cfg, name: str, shape: str) -> str:
    """One secret from the local KEY=value file that {name}_FILE names; empty when that isn't set. Never printed."""
    path = cfg.get(f"{name}_FILE")
    if not path:
        return ""
    f = _here(path)
    if not f.is_file():
        die(f"{name}_FILE: no file at {f}")
    return _line(f, name, shape) or die(f"no {name} line in {f}")


def _here(path: str) -> Path:
    f = Path(path).expanduser()
    return f if f.is_absolute() else REPO / f


def _line(f: Path, name: str, shape: str) -> str:
    for line in f.read_text(encoding="utf-8").splitlines():
        k, sep, v = line.strip().partition("=")
        if sep and k.strip().removeprefix("export ").strip() == name:
            v = v.strip().strip('"').strip("'")
            if not re.match(shape, v):
                die(f"{name} in {f} doesn't look like a key")
            return v
    return ""


def _lookup_keys(cfg) -> dict[str, str]:
    """The keys for looking up details, by the names that their services give them. One that is missing turns only its
    source off."""
    f = _here(cfg.get("MIRADOR_LOOKUP_KEYS_FILE") or ".env")
    return {k: _line(f, k, r"^[A-Za-z0-9_.-]{20,255}$") if f.is_file() else "" for k in ("GEMINI_API_KEY", "GOOGLE_MAPS_API_KEY")}


def _backup_token(cfg) -> str:
    return _secret(cfg, "MIRADOR_BACKUP_TOKEN", r"^[A-Za-z0-9_]{20,255}$")


def _protomaps_key(cfg) -> str:
    return _secret(cfg, "MIRADOR_PROTOMAPS_KEY", r"^[A-Za-z0-9_-]{8,128}$")


def _need_server(cfg):
    if cfg["local"]:
        die("this needs a server target (MIRADOR_TARGET in .mirador-deploy); locally use: mirador serve")
    for k in ("MIRADOR_ROOT", "MIRADOR_UID", "MIRADOR_GID"):
        if not cfg.get(k):
            die(f"set {k} in {PROFILE.name}")


def cmd_deploy(cfg, a):
    _need_server(cfg)
    root, version = cfg["MIRADOR_ROOT"].rstrip("/"), _version()
    _build_web(version)
    dirs = " ".join(shlex.quote(f"{root}/{d}") for d in ("", "app", "data", "files", "snapshots", "backup", "maps"))
    # chmod: a parent that hands down ACLs (as on a NAS) would keep the container's user from writing.
    _ssh(cfg, f"mkdir -p {dirs} && chmod 755 {dirs}")
    subprocess.run(["rsync", "-rt", "--delete", "--exclude=__pycache__", "--exclude=.DS_Store",
                    "--chmod=Du=rwx,Dgo=rx,Fu=rw,Fgo=r", "--relative",
                    "./src/mirador", "./web/dist", "./deploy", "./pyproject.toml", "./uv.lock", "./.dockerignore",
                    f"{cfg['MIRADOR_TARGET']}:{root}/app/"], cwd=REPO, check=True)
    env = {"MIRADOR_HOST_ROOT": root, "MIRADOR_PORT": cfg["MIRADOR_PORT"], "MIRADOR_UID": cfg["MIRADOR_UID"],
           "MIRADOR_GID": cfg["MIRADOR_GID"], "MIRADOR_VERSION": version,
           "TZ": cfg.get("MIRADOR_TZ") or _local_tz(),
           "MIRADOR_BACKUP_REPO": cfg.get("MIRADOR_BACKUP_REPO") or "", "MIRADOR_BACKUP_TOKEN": _backup_token(cfg),
           "MIRADOR_PROTOMAPS_KEY": _protomaps_key(cfg), "MIRADOR_CONTACT": cfg.get("MIRADOR_CONTACT") or "", **_lookup_keys(cfg)}
    for k, v in env.items():
        if "\n" in v or "'" in v:
            die(f"{k} must be one line without quotes")
    body = "".join(f"{k}='{v}'\n" for k, v in env.items())
    _ssh(cfg, f"umask 077 && cat > {shlex.quote(root + '/mirador.env')}", input=body, text=True)
    if not env["MIRADOR_BACKUP_REPO"]:
        print("Git backup: no repository set (MIRADOR_BACKUP_REPO); snapshots only.")
    if not env["MIRADOR_PROTOMAPS_KEY"]:
        print("Map: no Protomaps key (MIRADOR_PROTOMAPS_KEY_FILE); only OpenFreeMap is offered.")
    if not env["MIRADOR_CONTACT"]:
        print("Pictures: no contact for Wikimedia (MIRADOR_CONTACT); it answers only a few questions a minute.")
    if not env["GEMINI_API_KEY"]:
        print("Details: no GEMINI_API_KEY (MIRADOR_LOOKUP_KEYS_FILE); places' own sites aren't read.")
    if not env["GOOGLE_MAPS_API_KEY"]:
        print("Details: no GOOGLE_MAPS_API_KEY (MIRADOR_LOOKUP_KEYS_FILE); Google isn't asked.")
    print("Code shipped; rebuilding the container…")
    _helper(cfg, "up")
    for _ in range(60):
        r = _ssh(cfg, f"curl -fsS --max-time 3 http://127.0.0.1:{cfg['MIRADOR_PORT']}/health", check=False,
                 capture_output=True, text=True)
        if r.returncode == 0 and '"ok":true' in r.stdout.replace(" ", ""):
            print(f"Healthy: {r.stdout.strip()}  {cfg['MIRADOR_URL']}")
            return
        time.sleep(2)
    die("the server did not become healthy; see: mirador logs")


def cmd_logs(cfg, a):
    _need_server(cfg)
    _helper(cfg, f"logs {int(a.n)}")


def cmd_url(cfg, a):
    print(cfg["MIRADOR_URL"])


def cmd_status(cfg, a):
    api = Api(cfg)
    if not cfg["local"]:
        _helper(cfg, "status", check=False)
    s = api.get("/api/status")
    if a.json:
        print(json.dumps(s, indent=1, ensure_ascii=False))
        return
    print(f"{api.url}  version {s['version']}")
    print(f"dataset {s['datasetId']}, revision {s['revision']}, schema {s['schemaVersion']}"
          + (f", restored from {s['restoredFrom']}" if s.get("restoredFrom") else ""))
    print("records: " + (", ".join(f"{n} {c}" for c, n in sorted(s["counts"].items())) or "none"))
    snap = s.get("lastSnapshot")
    print(f"snapshots: {s['snapshots']}" + (f", newest {snap['name']}" if snap else ""))
    b = s.get("backup")
    if not s["backupRepository"]:
        print("git backup: no repository set")
    elif not b:
        print("git backup: not run yet")
    elif b["status"] == "failed":
        print(f"git backup: FAILED at {b['at']}: {b['error']}")
    else:
        print(f"git backup: {b['status']} at {b['at']} (revision {b['revision']}, commit {b.get('commit')})")
    print(f"signed in as: {s['device']['name']}")


def cmd_list(cfg, a):
    api = Api(cfg)
    ix = Index(api, deleted=a.all)
    if a.proposed or a.rejected:
        state = "proposed" if a.proposed else "rejected"
        for p in sorted((p for p in ix.places.values() if p.get("state") == state), key=ix.path):
            print(f"{ix.path(p)}  {p['id']}" + (f"  ({p['stateReason']})" if p.get("stateReason") else ""))
        print(f"(revision {ix.revision})")
        return
    parent = ix.find(a.path)["id"] if a.path else None
    if a.path:
        print(ix.line(ix.places[parent]))

    def show(pid, depth):
        for c in ix.children.get(pid, []):
            if c.get("state") and not a.all:
                continue
            print("  " * depth + ("- " if a.path or depth else "") + ix.line(c))
            if a.tree:
                show(c["id"], depth + 1)

    show(parent, 1 if a.path else 0)
    print(f"(revision {ix.revision})")


def cmd_show(cfg, a):
    api = Api(cfg)
    ix = Index(api, deleted=True)
    p = ix.find(a.ref)
    if a.json:
        print(json.dumps(p, indent=1, ensure_ascii=False))
        return
    print(ix.path(p))
    for k, v in p.items():
        if k in ("name",):
            continue
        if k in ("parentId", "alsoIn") and v:
            names = [ix.path(ix.places[x]) if x in ix.places else x for x in ([v] if isinstance(v, str) else v)]
            v = ", ".join(names)
        elif k == "categoryIds":
            v = ", ".join(ix.categories[c]["name"] if c in ix.categories else c for c in v)
        elif k == "border":
            v = f"{sum(len(ring) for poly in v['polygons'] for ring in poly)} points, from {v.get('source', 'somewhere')}"
        elif not isinstance(v, str):
            v = json.dumps(v, ensure_ascii=False)
        print(f"  {k}: {v}")
    for coll, label in (("visits", "visit"), ("links", "link"), ("pages", "page"), ("pictures", "picture"),
                        ("routes", "route")):
        mine = [r for r in ix.records.get(coll, []) if r.get("placeId") == p["id"] and not r.get("deleted")]
        for r in sorted(mine, key=lambda r: r.get("position") or 0):
            desc = r.get("date") or r.get("url") or r.get("title") or r.get("name") or r.get("file") or ""
            if coll == "routes":
                desc = f"{desc or 'without a name'}, {len(r['parts'])} line{'s' * (len(r['parts']) > 1)}"
            print(f"  {label}: {desc}  {r['id']}" + (f"  ({r['note']})" if r.get("note") else ""))
    for c in ix.children.get(p["id"], []):
        print(f"  inside: {ix.line(c)}")
    print(f"(revision {ix.revision})")


def cmd_add(cfg, a):
    api = Api(cfg)
    if a.what in ("place", "places"):
        if not a.args:
            raise Fail("add place NAME [field=value]…")
        name, rest = a.args[0], a.args[1:]
        fields = {"name": name, **parse_fields(rest)}
        if a.into or a.category:
            ix = Index(api)
            if a.into:
                fields["parentId"] = ix.find(a.into)["id"]
            if a.category:
                fields["categoryIds"] = [ix.category(c) for c in a.category]
        write(api, a, [{"op": "create", "collection": "places", "fields": fields}], message=f"add {name}")
    else:
        fields = parse_fields(a.args, a.what)
        write(api, a, [{"op": "create", "collection": a.what, "fields": fields}])


def _target(api: Api, a) -> tuple[str, str]:
    if a.collection == "places":
        return "places", Index(api, deleted=True).find(a.ref)["id"]
    return a.collection, a.ref


def cmd_edit(cfg, a):
    api = Api(cfg)
    ix = Index(api, deleted=True) if a.collection == "places" else None
    coll, now = a.collection, ix.find(a.ref) if ix else api.get(f"/api/records/{a.collection}/{a.ref}")
    fields = parse_fields(a.fields, coll)
    if ix:
        if isinstance(fields.get("parentId"), str) and not ID.match(fields["parentId"]):
            fields["parentId"] = ix.find(fields["parentId"])["id"]
        if isinstance(fields.get("categoryIds"), list):
            fields["categoryIds"] = [ix.category(c) for c in fields["categoryIds"]]
    op = {"op": "update", "collection": coll, "id": now["id"], "fields": fields, "old": {f: now.get(f) for f in fields}}
    write(api, a, [{**op, "seen": a.seen} if a.seen is not None else op], ix=ix)


def cmd_delete(cfg, a):
    api = Api(cfg)
    coll, rid = _target(api, a)
    ops = []
    if coll == "places" and a.children == "up":
        ix = Index(api)
        parent = ix.places[rid].get("parentId")
        ops = [{"op": "update", "collection": "places", "id": c["id"], "fields": {"parentId": parent}}
               for c in ix.children.get(rid, [])]
    ops.append({"op": "delete", "collection": coll, "id": rid})
    write(api, a, ops)


def cmd_apply(cfg, a):
    text = sys.stdin.read() if a.file == "-" else Path(a.file).read_text(encoding="utf-8")
    api = Api(cfg)
    try:
        ops = json.loads(text)
    except ValueError:
        return _apply_plan(api, a, text)
    if isinstance(ops, dict):
        ops = ops.get("ops", [ops])
    write(api, a, ops)


def _apply_plan(api: Api, a, text: str) -> None:
    from . import plan
    ix = Index(api)
    try:
        built = plan.build(text, ix)
    except plan.PlanError as e:
        raise Fail(f"the plan can't be used, and nothing was written:\n{e}") from None
    try:
        write(api, a, built.ops, ix=ix)
    except RefusedChange as e:
        i = e.body.get("index")
        if i is not None:
            e.args = (f"line {built.lines[i]} of the plan, {e}",)
        raise


def _upload(api: Api, path: Path, checksum: str | None = None) -> str:
    data = path.read_bytes()
    found = hashlib.sha256(data).hexdigest()
    if checksum and checksum != found:
        raise Fail(f"{path} isn't the file that is expected ({checksum[:12]}…)")
    api.call("PUT", f"/api/files/{found}", content=data)
    return found


def cmd_upload(cfg, a):
    api = Api(cfg)
    for f in a.files:
        print(f"{_upload(api, Path(f).expanduser())}  {f}")


def cmd_route(cfg, a):
    """The files are read here, so that a dry run sends nothing. Files that follow each other become stages."""
    from . import routes
    from .heights import Heights

    api, read, terrain = Api(cfg), [], Heights(os.environ.get("MIRADOR_HEIGHT_SOURCE"))
    for f in (Path(x).expanduser() for x in a.files):
        data = f.read_bytes()
        try:
            read.append((hashlib.sha256(data).hexdigest(), f.name, json.loads(routes.packed(data, terrain)[0]), f))
        except routes.RouteError as e:
            raise Fail(f"{f.name}: {e}") from None
    found = routes.arrange([r[:3] for r in read], a.how)
    ix = Index(api)
    p = ix.find(a.ref)
    if a.name and len(found["variants"]) > 1:
        raise Fail(f"--name is for one variant, and these files are {len(found['variants'])}. Add them one after another, "
                   "or say --as stages")
    there = [r for r in ix.records.get("routes", []) if r.get("placeId") == p["id"] and not r.get("deleted")]
    at, ops = max([r.get("position") or 0 for r in there], default=0), []
    for i, v in enumerate(found["variants"], 1):
        name, stages = a.name or v["name"], [x for x in v["parts"] if not x.get("detour")]
        fields = {"name": name, "source": v["source"], "parts": v["parts"], "placeId": p["id"], "position": at + i}
        ops.append({"op": "create", "collection": "routes", "fields": {k: x for k, x in fields.items() if x is not None}})
        print(f"{name or 'without a name'}: {sum(x['distanceKm'] for x in stages):.1f} km")
        for x in v["parts"] if len(v["parts"]) > 1 else []:
            print(f"  {x.get('name') or '(the main line)'}, {x['distanceKm']} km" + (", a detour" if x.get("detour") else ""))
    if found["twice"]:
        print(f"left out, the same line in another format: {', '.join(found['twice'])}")
    if not any(x.get("lat") is not None for x in p.get("locations", [])):
        lon, lat = found["variants"][0]["start"]
        start = {"lat": lat, "lon": lon, "precision": "exact", "source": "start of the route"}
        ops.append({"op": "update", "collection": "places", "id": p["id"],
                    "fields": {"locations": [start, *p.get("locations", [])]}})
    if not a.dry_run:
        used, held = {x["file"] for v in found["variants"] for x in v["parts"]}, set(api.get("/api/files"))
        for checksum, _, _, path in read:
            if checksum in used - held:
                _upload(api, path, checksum)
    write(api, a, ops, message=f"{p['name']}: route", ix=ix)


def cmd_import(cfg, a):
    """FILE is JSON: source, version, records [{key, collection, from, fields}], files {checksum: path beside FILE}."""
    api, file = Api(cfg), Path(a.file)
    body = json.loads(file.read_text(encoding="utf-8"))
    pictures = body.pop("files", {})
    for r in body["records"]:
        if r["collection"] == "pictures" and r["fields"].get("file") not in pictures:
            raise Fail(f"{r['key']}: `files` doesn't say where its picture is")
    lacking = sorted(set(pictures) - set(api.get("/api/files")))
    if not a.dry_run:
        for c in lacking:
            _upload(api, file.parent / pictures[c], c)
    r = api.post("/api/imports", {**body, "message": a.message or body.get("message"), "dryRun": a.dry_run})
    done = {"applied": "Imported", "unchanged": "Nothing new"}.get(r["status"], "Dry run, nothing written")
    change = f", revision {r['change']['revision']}, change {r['change']['id']}" if r["status"] == "applied" else ""
    print(f"{done}{change}: {r['created']} new, {r['updated']} updated, {r['revived']} back after an undo, "
          f"{r['unchanged']} unchanged; {len(lacking)} pictures {'to upload' if a.dry_run else 'uploaded'}")
    as_text = lambda v: json.dumps(v, ensure_ascii=False)
    for title, items, line in (
            ("Changed here and in the notes, kept as it is here", r["kept"],
             lambda x: f"{x['field']}: here {as_text(x['here'])}, in the notes {as_text(x['notes'])}"),
            ("Not brought in", r["leftOut"], lambda x: x["why"]),
            ("No longer in the notes, kept here", r["gone"], lambda x: "")):
        if items:
            print(f"\n{title} ({len(items)}):")
            for x in items:
                print(f"  {x['key']}  {x['id']}  {line(x)}".rstrip() + (f"  [{', '.join(x['from'])}]" if x["from"] else ""))


def cmd_undo(cfg, a):
    api = Api(cfg)
    body = {"dryRun": a.dry_run, "ownerAsked": a.owner_asked, "message": a.message}
    if a.author:
        body["author"] = a.author
    show_result(api.post(f"/api/changes/{a.change}/undo", body))


def cmd_history(cfg, a):
    api = Api(cfg)
    coll, rid = _target(api, a)
    for e in api.get(f"/api/history/{coll}/{rid}"):
        where = f"{e['collection']}/{e['id']}." if e.get("collection") else ""
        msg = f"  ({e['message']})" if e.get("message") else ""
        print(f"{e['at'][:16].replace('T', ' ')}  {e['author']:<14} {where}{e['field']}: "
              f"{json.dumps(e['before'], ensure_ascii=False)} -> {json.dumps(e['after'], ensure_ascii=False)}"
              f"  [{e['change']}]{msg}")


def cmd_changes(cfg, a):
    for c in Api(cfg).get("/api/changes", limit=a.n):
        n = sum(len(r["fields"]) for r in c["records"])
        undo = f" undoes {c['undoes']}" if c.get("undoes") else ""
        print(f"r{c['revision']:<5} {c['at'][:16].replace('T', ' ')}  {c['author']:<14} {c['id']}  "
              f"{len(c['records'])} records, {n} fields{undo}" + (f"  {c['message']}" if c.get("message") else ""))


def cmd_export(cfg, a):
    data = Api(cfg).get("/api/export")
    text = json.dumps(data, indent=1, ensure_ascii=False, sort_keys=True) + "\n"
    if a.output:
        Path(a.output).write_text(text, encoding="utf-8")
        print(f"wrote {a.output}: revision {data['revision']}, "
              f"{sum(len(v) for v in data['records'].values())} records")
    else:
        sys.stdout.write(text)


def cmd_snapshot(cfg, a):
    s = Api(cfg).post("/api/snapshots")
    print(f"{s['name']}  revision {s['revision']}  {s['size']} bytes")


def cmd_snapshots(cfg, a):
    for s in Api(cfg).get("/api/snapshots"):
        print(f"{s['name']}  revision {s['revision']}  {s['size']} bytes")


def cmd_backup(cfg, a):
    r = Api(cfg).post("/api/backup")
    if r["status"] == "failed":
        raise Fail(f"backup failed: {r['error']}")
    print(f"backup {r['status']}: commit {r['commit']}, {r['records']} records, {r['files']} files"
          + (f", {r['missingFiles']} files missing" if r.get("missingFiles") else "")
          + (f"  ({r['summary']})" if r.get("summary") else ""))


def cmd_restore(cfg, a):
    if bool(a.name) == bool(a.git):
        raise Fail("restore NAME, or restore --git DIR")
    if cfg["local"]:
        try:
            httpx.get(f"{cfg['MIRADOR_URL']}/health", timeout=2)
            raise Fail("stop `mirador serve` first: a restore replaces the database under it")
        except httpx.HTTPError:
            pass
        args = ["restore", a.name] if a.name else ["rebuild", str(Path(a.git).resolve())]
        r = subprocess.run([sys.executable, "-m", "mirador.admin", *args], env=_local_env(cfg), check=False)
        sys.exit(r.returncode)
    _need_server(cfg)
    if a.git:
        raise Fail("--git rebuilds a database locally (MIRADOR_TARGET=local); copy it to the server by hand, "
                   "as deploy/README.md says")
    _helper(cfg, f"restore {shlex.quote(a.name)}")
    print("Restored. Devices will see a new dataset and ask before syncing.")


def cmd_device(cfg, a):
    api = Api(cfg)
    if a.action == "list":
        for d in api.get("/api/devices"):
            seen = d["last_seen"][:16].replace("T", " ") if d.get("last_seen") else "never"
            print(f"{d['name']:<16} {d['kind']:<4} {'paired' if d['paired'] else 'waiting for its code':<22} "
                  f"last seen {seen}  {d['id']}")
    elif a.action == "revoke":
        d = api.call("DELETE", f"/api/devices/{a.name}")
        print(f"revoked {d['name']}: its token no longer works")
    else:
        if not a.name:
            raise Fail("device add NAME")
        d = api.post("/api/devices", {"name": a.name, "kind": "cli" if a.cli else "app"})
        link = f"{cfg['MIRADOR_URL']}/pair?code={d['code']}"
        print(f"\n  Code for {d['name']}:  {d['code'][:3]} {d['code'][3:]}\n")
        print(f"  Type it in the app when it asks, within 10 minutes. Or scan this ({link}):\n")
        try:
            import qrcode
            q = qrcode.QRCode(border=1)
            q.add_data(link)
            q.print_ascii(invert=True)
        except ImportError:  # a QR code is a convenience
            pass


def parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="mirador", description=__doc__.split("\n\n")[0],
                                 epilog="\n\n".join(__doc__.split("\n\n")[1:]),
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True, metavar="command")

    def writes(p):
        p.add_argument("--dry-run", action="store_true", help="show what would change, write nothing")
        p.add_argument("-m", "--message", help="why, kept with the change")
        p.add_argument("--owner-asked", action="store_true", help="the owner asked for this (lifts the agent rule)")
        p.add_argument("--author", help="agent (default), agent:NAME, import or import:NAME")
        return p

    p = sub.add_parser("serve", help="run the server here")
    p.add_argument("--port", type=int, default=8765)
    p.add_argument("--no-jobs", action="store_true", help="no snapshots or backups")
    sub.add_parser("deploy", help="ship to the server and rebuild")
    p = sub.add_parser("status")
    p.add_argument("--json", action="store_true")
    p = sub.add_parser("logs")
    p.add_argument("-n", default=100, type=int)
    sub.add_parser("url")
    p = sub.add_parser("list")
    p.add_argument("path", nargs="?")
    p.add_argument("--all", action="store_true", help="also deleted, proposed and rejected")
    p.add_argument("--tree", action="store_true", help="everything below, not only the next level")
    p.add_argument("--proposed", action="store_true")
    p.add_argument("--rejected", action="store_true")
    p = sub.add_parser("show")
    p.add_argument("ref")
    p.add_argument("--json", action="store_true")
    p = writes(sub.add_parser("add"))
    p.add_argument("what", help="place, or a collection: links, visits, trips, …")
    p.add_argument("args", nargs="*")
    p.add_argument("--in", dest="into", help="the area, by path")
    p.add_argument("--category", action="append")
    p = writes(sub.add_parser("edit"))
    p.add_argument("ref")
    p.add_argument("fields", nargs="+")
    p.add_argument("--collection", default="places")
    p.add_argument("--seen", type=int, metavar="REVISION", help="refuse if one of these fields changed since then")
    p = writes(sub.add_parser("delete"))
    p.add_argument("ref")
    p.add_argument("--collection", default="places")
    p.add_argument("--children", choices=["up"], help="move what is inside one level up")
    p = writes(sub.add_parser("apply"))
    p.add_argument("file")
    p = sub.add_parser("upload", help="store pictures and route files")
    p.add_argument("files", nargs="+")
    p = writes(sub.add_parser("route", help="give a place its route, from GPX, KML or KMZ files"))
    p.add_argument("ref")
    p.add_argument("files", nargs="+")
    p.add_argument("--name", help="what this variant is called, such as: Five days, running")
    p.add_argument("--as", dest="how", choices=["stages", "variants"], help="what several files are, if it is guessed wrong")
    p = sub.add_parser("import", help="bring in the records of a source, also when it has changed")
    p.add_argument("file")
    p.add_argument("--dry-run", action="store_true", help="show what would change, write nothing")
    p.add_argument("-m", "--message", help="why, kept with the change")
    p = writes(sub.add_parser("undo"))
    p.add_argument("change")
    p = sub.add_parser("history")
    p.add_argument("ref")
    p.add_argument("--collection", default="places")
    p = sub.add_parser("changes")
    p.add_argument("-n", default=20, type=int)
    p = sub.add_parser("export")
    p.add_argument("-o", "--output")
    sub.add_parser("snapshot", help="take a snapshot now")
    sub.add_parser("snapshots")
    sub.add_parser("backup", help="run the Git backup now")
    p = sub.add_parser("restore")
    p.add_argument("name", nargs="?")
    p.add_argument("--git", metavar="DIR")
    p = sub.add_parser("device")
    p.add_argument("action", choices=["add", "list", "revoke"])
    p.add_argument("name", nargs="?")
    p.add_argument("--cli", action="store_true", help="a computer for the command line, not the app")
    return ap


def main(argv: list[str] | None = None) -> int:
    ap = parser()
    a, extra = ap.parse_known_args(argv)
    # field=value pairs after an option (add place X --in Y note=…) land here.
    if extra and a.cmd in ("add", "edit") and all("=" in x and not x.startswith("-") for x in extra):
        (a.args if a.cmd == "add" else a.fields).extend(extra)
    elif extra:
        ap.error(f"unrecognized arguments: {' '.join(extra)}")
    cfg = config()
    try:
        globals()[f"cmd_{a.cmd}"](cfg, a)
    except Fail as e:
        die(str(e), e.code)
    except subprocess.CalledProcessError as e:
        die(f"{shlex.join(str(x) for x in e.cmd)} failed ({e.returncode})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
