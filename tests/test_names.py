"""The code may become public, so it says "the owner" and never a name."""

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_no_personal_name_in_the_code():
    name = "ant" + "on"
    r = subprocess.run(["git", "grep", "--untracked", "-niE", name, "--", "src", "tests", "web/src", "web/e2e", "web/test",
                        "prototype/src", "prototype/serve.py", "scripts", "bin", "deploy"],
                       cwd=ROOT, capture_output=True, text=True, check=False)
    assert r.stdout == ""
