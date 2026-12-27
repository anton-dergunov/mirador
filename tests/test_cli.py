import pytest

from mirador.cli import Fail, Index, parse_fields


class StubApi:
    def __init__(self, places, categories=()):
        self.body = {"revision": 1, "records": {"places": list(places), "categories": list(categories)}}

    def get(self, path, **params):
        return self.body


def P(id, name, parent=None):
    return {"id": id.ljust(15, "0"), "name": name, **({"parentId": parent.ljust(15, "0")} if parent else {})}


@pytest.fixture
def ix():
    return Index(StubApi([
        P("norland", "Norland"), P("lakes", "Lower Lakes", "norland"), P("mill", "Old Mill", "lakes"),
        P("fields", "Lavender / Sunflower fields", "norland"), P("farm", "Hill Farm", "fields"),
        P("osterland", "Osterland"), P("mill2", "Old Mill", "osterland"),
    ], [{"id": "catwalks".ljust(15, "0"), "name": "Walks", "group": "On the move"}]))


def test_paths(ix):
    assert ix.find("Norland/Lower Lakes/Old Mill")["id"].startswith("mill0")
    assert ix.find("norland/lower lakes/old mill")["id"].startswith("mill0")
    assert ix.find("Norland/Lavender / Sunflower fields/Hill Farm")["id"].startswith("farm")
    assert ix.find("Hill Farm")["id"].startswith("farm")  # a unique name anywhere
    assert ix.path(ix.find("farm".ljust(15, "0"))) == "Norland/Lavender / Sunflower fields/Hill Farm"


def test_ambiguous_and_missing(ix):
    with pytest.raises(Fail, match="several"):
        ix.find("Old Mill")
    with pytest.raises(Fail, match="no place"):
        ix.find("Norland/Nowhere")


def test_categories_by_name(ix):
    assert ix.category("walks") == "catwalks0000000"
    with pytest.raises(Fail):
        ix.category("Cafes")


def test_field_values(tmp_path):
    f = tmp_path / "note.md"
    f.write_text("Go for the garden.\n")
    assert parse_fields(["rating=4", "otherNames=[\"Slottet\"]", "note=@" + str(f), "summary=Sea fort",
                         "countryCode=XX", "parentId=null", "name=1540"]) == {
        "rating": 4, "otherNames": ["Slottet"], "note": "Go for the garden.", "summary": "Sea fort",
        "countryCode": "XX", "parentId": None, "name": "1540"}


def test_text_fields_stay_text():
    assert parse_fields(["date=2015", "note=true"], "visits") == {"date": "2015", "note": "true"}
    assert parse_fields(["day=3"], "tripItems") == {"day": 3}


def test_local_means_this_machine(monkeypatch, tmp_path):
    from mirador import cli
    profile = tmp_path / "profile"
    profile.write_text("MIRADOR_TARGET=server\nMIRADOR_URL=https://mirador.example.ts.net\n")
    monkeypatch.setattr(cli, "PROFILE", profile)
    for k in cli.KEYS:
        monkeypatch.delenv(k, raising=False)
    assert cli.config()["MIRADOR_URL"] == "https://mirador.example.ts.net"
    monkeypatch.setenv("MIRADOR_TARGET", "local")
    monkeypatch.setenv("MIRADOR_PORT", "8797")
    assert cli.config()["MIRADOR_URL"] == "http://127.0.0.1:8797"


def test_secrets_come_from_their_file_and_are_checked(tmp_path, capsys):
    from mirador import cli
    f = tmp_path / "keys.env"
    f.write_text("# a comment\nexport MIRADOR_PROTOMAPS_KEY='abcDEF123456'\n")
    assert cli._protomaps_key({"MIRADOR_PROTOMAPS_KEY_FILE": str(f)}) == "abcDEF123456"
    assert cli._protomaps_key({}) == ""
    f.write_text("MIRADOR_PROTOMAPS_KEY=has spaces in it\n")
    with pytest.raises(SystemExit):
        cli._protomaps_key({"MIRADOR_PROTOMAPS_KEY_FILE": str(f)})
    assert "spaces" not in capsys.readouterr().err


def test_a_missing_key_for_details_is_no_error(tmp_path):
    from mirador import cli
    f, key = tmp_path / "keys.env", "AbCdEf-1234567890_xyz"
    cfg = {"MIRADOR_LOOKUP_KEYS_FILE": str(f)}
    assert cli._lookup_keys(cfg) == {"GEMINI_API_KEY": "", "GOOGLE_MAPS_API_KEY": ""}
    f.write_text(f"GEMINI_API_KEY={key}\n")
    assert cli._lookup_keys(cfg) == {"GEMINI_API_KEY": key, "GOOGLE_MAPS_API_KEY": ""}


def test_a_category_by_its_former_name():
    c = lambda id, name, *was, **more: {"id": id.ljust(15, "0"), "name": name, "group": "Sights", "otherNames": list(was), **more}
    ix = Index(StubApi([], [c("forts", "Forts", "Castles & palaces", "Museums"), c("museums", "Museums"),
                            c("gone", "Old", "Castles & palaces", deleted=True)]))
    assert ix.category("castles & palaces").startswith("forts")
    assert ix.category("Museums").startswith("museums")  # a present name comes first
    with pytest.raises(Fail, match="no category"):
        ix.category("Old")


def test_a_place_without_a_position_comes_last():
    a, b, c = P("a", "Alder"), P("b", "Birch"), P("c", "Cedar")
    b["position"], c["position"] = 2, 1.5
    assert [p["name"] for p in Index(StubApi([a, b, c])).children[None]] == ["Cedar", "Birch", "Alder"]


def test_a_route_from_files(tmp_path, monkeypatch, capsys):
    from test_routes import KM, gpx, straight

    from mirador import cli
    sent = []

    class Server(StubApi):
        def get(self, path, **params):
            return [] if path == "/api/files" else self.body

        def call(self, method, path, **more):
            sent.append(path)

        def post(self, path, body):
            sent.append(body)
            return {"status": "dry-run", "records": []}
    monkeypatch.setattr(cli, "Api", lambda cfg: Server([P("trail", "Long Trail")]))
    monkeypatch.setattr(cli, "show_result", lambda r, ix: None)
    names = []
    for i in (1, 2):
        f = tmp_path / f"day {i}.gpx"
        f.write_bytes(gpx((f"Day {i}", straight(60 + 10 * KM * i))))
        names.append(str(f))

    def run(*args):
        sent.clear()
        a = cli.parser().parse_args(["route", "Long Trail", *args])
        cli.cmd_route({}, a)
        return sent[-1]["ops"]
    route, where = run(*names, "--dry-run")
    assert len(sent) == 1  # no file was sent
    assert [p["distanceKm"] for p in route["fields"]["parts"]] == [10.0, 10.0]
    assert where["fields"]["locations"][0]["lat"] == pytest.approx(60 + 10 * KM, abs=1e-5)
    run(*names)
    assert len(sent) == 3
    assert "20.0 km" in capsys.readouterr().out
    with pytest.raises(Fail, match="one variant"):
        run(*names, "--as", "variants", "--name", "x")
    (tmp_path / "x.gpx").write_text("<svg/>")
    with pytest.raises(Fail, match=r"x\.gpx: only GPX"):
        run(str(tmp_path / "x.gpx"))
