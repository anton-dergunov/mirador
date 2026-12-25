"""Which of Google's answers is the place itself. Invented places; Google is never asked."""

import json
from datetime import UTC, datetime

import httpx
import pytest

from mirador.fetch import FetchError
from mirador.google import Calls, Google, choose

HERE = (60.1, 5.2)


def place(name: str, north: float = 0, **more) -> dict:
    """A place so many metres north of here."""
    return {"displayName": {"text": name}, "location": {"latitude": HERE[0] + north / 111_195, "longitude": HERE[1]}, **more}


def test_the_nearest_of_that_name_right_there():
    found = choose([place("Tin Museum Cafe", 5), place("Tin Museum", 150), place("Tin Museum", 20)], ["Tin Museum"], "Norland", HERE)
    assert found and round(abs(found.at[0] - HERE[0]) * 111_195) in (5, 20)
    assert choose([place("Old Mill")], ["Tin Museum"], "Norland", HERE) is None


def test_the_same_name_comes_before_the_nearest():
    hire, museum = place("Tin Museum Venue Hire", 2), place("The Tin Museum", 120)
    for at in (HERE, None):
        found = choose([hire, museum], ["Tin Museum"], "Norland", at)
        assert found and found.names == ["The Tin Museum"]
    trust = place("National Trust - Tin Museum", 2)
    assert choose([museum, trust], ["Tin Museum"], "Norland", HERE).names == ["National Trust - Tin Museum"]


def test_a_large_place_may_be_further_but_a_shop_is_another_branch():
    assert choose([place("Norland Castle", 500)], ["Norland Castle"], "", HERE)
    assert choose([place("Norland Castle", 700)], ["Norland Castle"], "", HERE) is None
    assert choose([place("Norland Castle Gardens", 500)], ["Norland Castle"], "", HERE) is None
    assert choose([place("Holm Coffee", 500, types=["cafe", "food"])], ["Holm Coffee"], "", HERE) is None


def test_without_a_position_only_a_single_one():
    assert choose([place("Tin Museum")], ["Tin Museum"], "Norland", None)
    assert choose([place("Tin Museum"), place("Tin Museum", 5000)], ["Tin Museum"], "Norland", None) is None


def test_one_question_and_the_key_stays_out_of_errors(tmp_path):
    calls = Calls(tmp_path / "calls.json")
    asked = []

    def answer(request: httpx.Request) -> httpx.Response:
        asked.append(request)
        return httpx.Response(200, json={"places": [place("Tin Museum", websiteUri="https://tin.example/", regularOpeningHours={"weekdayDescriptions": ["Monday: Closed"]})]})

    google = Google("secret", calls, httpx.MockTransport(answer))
    spot = google.find(["Tin Museum"], "Norland", HERE)
    assert google.find(["Tin Museum"], "Norland", HERE) == spot and calls.used() == 1  # the answer is remembered
    assert spot and spot.site == "https://tin.example/" and spot.tags["opening_hours"] == "Monday: Closed"
    assert len(asked) == 1 and "secret" not in str(asked[0].url) and "locationBias" in json.loads(asked[0].content)
    refuses = Google("secret", calls, httpx.MockTransport(lambda r: httpx.Response(403, text="secret is refused")))
    with pytest.raises(FetchError) as e:
        refuses.find(["Tin Museum"], "", None)
    assert "secret" not in str(e.value) + repr(refuses)
    assert calls.used() == 2  # one that fails counts too


def never(request: httpx.Request) -> httpx.Response:
    raise AssertionError("Google was asked")


def test_the_limit_and_the_month_in_california(tmp_path):
    now = [datetime(2027, 1, 1, 7, 59, tzinfo=UTC)]  # still December there
    calls = Calls(tmp_path / "calls.json", 2, lambda: now[0].timestamp())
    calls.take()
    calls.take()
    with pytest.raises(FetchError, match="used up"):
        Google("secret", calls, httpx.MockTransport(never)).find(["Tin Museum"], "", HERE)
    assert Calls(tmp_path / "calls.json", 2, lambda: now[0].timestamp()).used() == 2  # also after a restart
    now[0] = datetime(2027, 1, 1, 8, 0, tzinfo=UTC)
    assert calls.used() == 0
    calls.take()
    assert json.loads((tmp_path / "calls.json").read_text()) == {"2026-12": 2, "2027-01": 1}


@pytest.mark.parametrize("damaged", ["", "[]", '{"2026-12": "many"}', '{"2026-12": -5}'])
def test_a_damaged_count_never_starts_from_zero(tmp_path, damaged):
    (tmp_path / "calls.json").write_text(damaged)
    calls = Calls(tmp_path / "calls.json")
    with pytest.raises(FetchError, match="can't be counted"):
        Google("secret", calls, httpx.MockTransport(never)).find(["Tin Museum"], "", HERE)
    assert calls.used() is None and (tmp_path / "calls.json").read_text() == damaged
