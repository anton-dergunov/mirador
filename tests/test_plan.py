"""Plan files, against the real server: what is written, what is refused, and on which line."""


import pytest
from test_api import app, paired  # noqa: F401

from mirador import cli, plan
from mirador.apply import apply


class Here:
    """The command line's Api, talking to a server in this process."""

    def __init__(self, client):
        self.client = client

    def call(self, method, path, **kw):
        r = self.client.request(method, path, **kw)
        if r.status_code in (409, 422) and r.json().get("status") == "refused":
            raise cli.RefusedChange(r.json())
        assert r.status_code < 400, r.text
        return r.json()

    def get(self, path, **params):
        return self.call("GET", path, params=params or None)

    def post(self, path, body=None):
        return self.call("POST", path, json=body or {})


@pytest.fixture
def api(app):  # noqa: F811
    rec = lambda c, id, **f: {"op": "create", "collection": c, "id": id.ljust(15, "0"), "fields": f}
    apply(app.state.conn, [
        rec("categories", "museums", name="Museums & galleries", group="Sights"),
        rec("categories", "trains", name="Scenic trains, roads & boats", group="On the move"),
        rec("places", "norland", name="Norland"),
        rec("places", "lakes", name="Lower Lakes", parentId="norland00000000"),
        rec("places", "castle", name="Harbour Castle", parentId="norland00000000",
            locations=[{"lat": 60.1, "lon": 5.2}, {"label": "Annexe"}], facts={"price": {"text": "12 EUR"}}),
        rec("places", "museum", name="The Tin Museum", parentId="norland00000000"),
        rec("places", "pier", name="Old Pier", parentId="norland00000000", state="rejected"),
    ], author="import")
    return Here(paired(app, "laptop", kind="cli"))


@pytest.fixture
def run(api, tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(cli, "Api", lambda cfg: api)
    monkeypatch.setattr(cli, "config", dict)

    def run(text, *options):
        f = tmp_path / "plan.txt"
        f.write_text(text)
        cli.main(["apply", str(f), *options])
        return capsys.readouterr().out
    return run


def places(api):
    return {p["name"]: p for p in api.get("/api/records", deleted="false")["records"]["places"]}


PLAN = """
# From an article.
seen 1
propose "Norland/Upper Lakes" [Museums & galleries]
propose "Norland/Upper Lakes/Neal's Mill" [Museums & galleries | Scenic trains, roads & boats]
    because: named in the article
    summary: Working mill: since 1780.
      Has a cafe.

      # Not a comment
    at: 61, 5.25 approximate (OpenStreetMap)
    address: Mill Lane 1
    also called: Kverna | The Mill
    link: https://example.org/a#b Old Mill (official)
    link: https://example.org/c Mill (Norland)
    fact opening: Tue to Sun
    source opening: https://example.org/hours
    season: 11-2, 6; best in snow
    duration: 2-3 h
    distance: 1.5 km
edit "Norland/Harbour Castle"
    at: 60.2, 5.3
    fact opening: daily
move "The Tin Museum" "Norland/Lower Lakes"
{"op": "update", "collection": "places", "id": "lakes0000000000", "fields": {"summary": "Three lakes."}}
"""


def test_a_plan_is_one_change_and_one_undo(api, run):
    before = places(api)
    out = run(PLAN, "--dry-run")
    assert "Norland/Upper Lakes/Neal's Mill" in out and places(api) == before
    run(PLAN, "-m", "mills")
    now = places(api)
    mill = now["Neal's Mill"]
    assert mill["parentId"] == now["Upper Lakes"]["id"] and mill["state"] == now["Upper Lakes"]["state"] == "proposed"
    assert mill["stateReason"] == "named in the article"
    assert mill["summary"] == "Working mill: since 1780.\nHas a cafe.\n\n# Not a comment"
    assert mill["categoryIds"] == ["museums00000000", "trains000000000"]
    assert mill["locations"] == [{"lat": 61, "lon": 5.25, "precision": "approximate", "source": "OpenStreetMap",
                                  "address": "Mill Lane 1"}]
    assert mill["otherNames"] == ["Kverna", "The Mill"] and mill["distanceKm"] == 1.5
    assert mill["season"] == {"months": [1, 2, 6, 11, 12], "text": "best in snow"}
    assert mill["duration"] == {"min": 2, "max": 3, "unit": "h"}
    assert mill["facts"]["opening"]["source"] == "https://example.org/hours" and mill["facts"]["opening"]["checkedAt"]
    links = sorted((x for x in api.get("/api/records")["records"]["links"] if x["placeId"] == mill["id"]),
                   key=lambda x: x["position"])
    assert [(x["url"], x["title"], x.get("kind")) for x in links] == [
        ("https://example.org/a#b", "Old Mill", "official"), ("https://example.org/c", "Mill (Norland)", None)]
    castle = now["Harbour Castle"]
    assert set(castle["facts"]) == {"price", "opening"}
    assert castle["locations"][0]["lat"] == 60.2 and castle["locations"][1] == {"label": "Annexe"}
    assert now["The Tin Museum"]["parentId"] == "lakes0000000000" and now["Lower Lakes"]["summary"]

    change = api.get("/api/changes", limit=1)[0]
    assert change["author"] == "agent" and change["message"] == "mills"
    api.post(f"/api/changes/{change['id']}/undo", {})
    bare = lambda ps: {n: {k: v for k, v in p.items() if k not in ("revision", "editedAt", "editedBy")}
                       for n, p in ps.items()}
    assert bare(places(api)) == bare(before)


def test_every_mistake_is_named_with_its_line(api, run, capsys):
    with pytest.raises(SystemExit):
        run('propose "Nowhere/Mill"\nedit "Norland/Harbour Castle"\n    colour: red\n    season: 13\n'
            'propose "Norland/Glass House" [Glass]\n')
    err = capsys.readouterr().err
    assert "line 1: there is no area 'Nowhere'" in err and "line 3: unknown field 'colour'" in err
    assert "line 4: expected months" in err and "line 5: no category 'Glass'" in err
    for text, line in [('move "Norland"', 1), ("\nedit Norland\nsummary: x", 3), ("    summary: x", 1),
                       ("edit Norland\nseen 3", 2), ('edit "Norland', 1), ("{nonsense", 1), ("# nothing", None)]:
        with pytest.raises(plan.PlanError) as e:
            plan.build(text, cli.Index(api))
        assert line is None or e.value.problems[0][0] == line


def test_a_refusal_names_the_line(api, run, capsys):
    for text, code in [('move "The Tin Museum" "Lower Lakes"\n\nadd "Norland/Glass House"\n', "needs_owner"),
                       ('move "The Tin Museum" "Lower Lakes"\n\nedit "Harbour Castle"\n    rating: 4', "needs_owner"),
                       ('move "The Tin Museum" "Lower Lakes"\n\nmove "Norland" "Lower Lakes"', "loop")]:
        with pytest.raises(SystemExit) as e:
            run(text)
        err = capsys.readouterr().err
        assert e.value.code == 1 and "line 3 of the plan" in err and f"[{code}]" in err
    assert places(api)["The Tin Museum"]["parentId"] == "norland00000000"
    run('add "Norland/Glass House"\n    rating: 4', "--owner-asked")
    assert "state" not in places(api)["Glass House"]


def test_what_changed_since_the_plan_was_written_is_refused(app, api, run, capsys):  # noqa: F811
    edit = lambda **f: apply(app.state.conn, [{"op": "update", "collection": "places", "id": "castle000000000",
                                               "fields": f}], "device:iPad")
    edit(summary="Sea fort.")
    run('seen 1\nedit "Harbour Castle"\n    fact opening: daily')
    with pytest.raises(SystemExit) as e:
        run('seen 1\nedit "Harbour Castle"\n    summary: A castle.')
    assert e.value.code == 3 and "[stale]" in capsys.readouterr().err
    assert places(api)["Harbour Castle"]["summary"] == "Sea fort."


@pytest.mark.parametrize("text,where", [
    ('propose "Norland/Lower Lakes/Tin museum"', "the same name as Norland/The Tin Museum"),
    ('propose "Norland/Old Pier"', "which the owner rejected"),
    ('propose "Norland/Sea Fort"\n    at: 60.1005, 5.2', "very close to Norland/Harbour Castle"),
    ('propose "Norland/Mill"\npropose "Norland/Lower Lakes/The Mill"', "proposed already"),
])
def test_a_place_that_is_there_isnt_proposed_again(api, text, where):
    with pytest.raises(plan.PlanError, match=where):
        plan.build(text, cli.Index(api))
    plan.build(text + "\n    distinct: another one", cli.Index(api))


def test_a_cafe_in_a_museum_and_a_namesake_abroad(api):
    plan.build('propose "Harbour Castle/Cafe"\n    at: 60.1, 5.2\npropose "Osterland"\n'
               'propose "Osterland/The Tin Museum"', cli.Index(api))


def test_edit_sends_what_it_read(api, monkeypatch, capsys):
    monkeypatch.setattr(cli, "Api", lambda cfg: api)
    monkeypatch.setattr(cli, "config", dict)
    sent = []
    post = api.post
    monkeypatch.setattr(api, "post", lambda path, body=None: (sent.append(body), post(path, body))[1])
    cli.main(["edit", "Lower Lakes", "summary=Three lakes.", "parentId=Harbour Castle", "--seen", "1"])
    assert sent[0]["ops"][0]["old"] == {"summary": None, "parentId": "norland00000000"} and sent[0]["ops"][0]["seen"] == 1
    cli.main(["show", "Lower Lakes"])
    assert "(revision 2)" in capsys.readouterr().out
    assert places(api)["Lower Lakes"]["parentId"] == "castle000000000"
