"""Which of Google's answers is the place itself. Invented places; Google is never asked."""

import json

import httpx
import pytest

from mirador.fetch import FetchError
from mirador.google import Google, choose

HERE = (60.1, 5.2)


def place(name: str, north: float = 0, **more) -> dict:
    """A place so many metres north of here."""
    return {"displayName": {"text": name}, "location": {"latitude": HERE[0] + north / 111_195, "longitude": HERE[1]}, **more}


def test_the_nearest_of_that_name_right_there():
    found = choose([place("Tin Museum Cafe", 5), place("Tin Museum", 150), place("Tin Museum", 20)], ["Tin Museum"], "Norland", HERE)
    assert found and round(abs(found.at[0] - HERE[0]) * 111_195) in (5, 20)
    assert choose([place("Old Mill")], ["Tin Museum"], "Norland", HERE) is None


def test_a_large_place_may_be_further_but_a_shop_is_another_branch():
    assert choose([place("Norland Castle", 500)], ["Norland Castle"], "", HERE)
    assert choose([place("Norland Castle", 700)], ["Norland Castle"], "", HERE) is None
    assert choose([place("Norland Castle Gardens", 500)], ["Norland Castle"], "", HERE) is None
    assert choose([place("Holm Coffee", 500, types=["cafe", "food"])], ["Holm Coffee"], "", HERE) is None


def test_without_a_position_only_a_single_one():
    assert choose([place("Tin Museum")], ["Tin Museum"], "Norland", None)
    assert choose([place("Tin Museum"), place("Tin Museum", 5000)], ["Tin Museum"], "Norland", None) is None


def test_one_question_and_the_key_stays_out_of_errors():
    asked = []

    def answer(request: httpx.Request) -> httpx.Response:
        asked.append(request)
        return httpx.Response(200, json={"places": [place("Tin Museum", websiteUri="https://tin.example/", regularOpeningHours={"weekdayDescriptions": ["Monday: Closed"]})]})

    spot = Google("secret", httpx.MockTransport(answer)).find(["Tin Museum"], "Norland", HERE)
    assert spot and spot.site == "https://tin.example/" and spot.tags["opening_hours"] == "Monday: Closed"
    assert len(asked) == 1 and "secret" not in str(asked[0].url) and "locationBias" in json.loads(asked[0].content)
    refuses = Google("secret", httpx.MockTransport(lambda r: httpx.Response(403, text="secret is refused")))
    with pytest.raises(FetchError) as e:
        refuses.find(["Tin Museum"], "", None)
    assert "secret" not in str(e.value) + repr(refuses)
