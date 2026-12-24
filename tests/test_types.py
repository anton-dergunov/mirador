from pathlib import Path

from mirador.schema import fingerprint

GENERATED = Path(__file__).resolve().parent.parent / "web" / "src" / "model.gen.ts"


def test_the_typescript_types_are_fresh():
    head = GENERATED.read_text().splitlines()[0]
    assert f"Schema fingerprint: {fingerprint()}" in head, "the models changed: run scripts/gen-types"
