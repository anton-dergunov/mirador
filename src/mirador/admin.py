"""Commands run where the database is, not over the API: python -m mirador.admin …

  pair NAME [--kind app|cli]   a pairing code for a device; how the first command-line token is made
  snapshots                    the snapshots, newest first
  restore NAME                 put a snapshot in place (the server must be stopped)
  rebuild DIR                  a new database from a Git backup tree (the server must be stopped)

Settings come from MIRADOR_* variables, as for the server.
"""

from __future__ import annotations

import argparse
import json
import sys

from . import auth, backup, db, snapshots
from .config import Settings


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="mirador.admin", description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("pair")
    p.add_argument("name")
    p.add_argument("--kind", default="app", choices=auth.KINDS)
    sub.add_parser("snapshots")
    p = sub.add_parser("restore")
    p.add_argument("name")
    p = sub.add_parser("rebuild")
    p.add_argument("dir")
    a = ap.parse_args(argv)
    s = Settings.from_env()
    try:
        if a.cmd == "pair":
            conn = db.connect(s.db_path)
            out = auth.add_device(conn, a.name, a.kind)
            conn.close()
        elif a.cmd == "snapshots":
            out = snapshots.listing(s.snapshots)
        elif a.cmd == "restore":
            out = snapshots.restore(s.db_path, s.snapshots, a.name)
        else:
            from pathlib import Path
            out = backup.rebuild(Path(a.dir), s.db_path, s.files)
    except (auth.AuthError, snapshots.SnapshotError, backup.BackupError) as e:
        print(f"mirador: {e}", file=sys.stderr)
        return 1
    json.dump(out, sys.stdout, indent=1, ensure_ascii=False)
    print()
    return 0


if __name__ == "__main__":
    sys.exit(main())
