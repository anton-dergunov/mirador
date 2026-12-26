"""The places that a pasted link names. Every page is played, and every place invented."""

import json
import logging

import httpx
import pytest
from fastapi.testclient import TestClient
from test_api import paired

from mirador import links
from mirador.api import create_app
from mirador.config import Settings
from mirador.fetch import Fetch
from mirador.gemini import Gemini

KEY = "a-secret-key-that-nobody-may-see"
REEL, SHARED, VIDEO, ARTICLE = ("https://www.instagram.com/reel/abc/", "https://www.facebook.com/reel/7", "https://www.youtube.com/watch?v=abc",
                                "https://example.org/mills")
CAPTION = "Three places for a day out: 📍 Reed Castle, Lower Lakes: towers and a moat. 📍 The Tin Museum. 📍 Old Mill #castlefalls"


def meta(**said: str) -> str:
    return "".join(f'<meta property="{k.replace("_", ":")}" content="{v}">' for k, v in said.items())


class World:
    def __init__(self):
        self.pages = {
            REEL: f"<title>Instagram</title>{meta(og_title=f'Mia on Instagram: {CAPTION}', og_description=f'9 likes - {CAPTION}', description=f'9 likes - {CAPTION}')}",
            SHARED: f"<title>Facebook</title>{meta(og_title=f'2K views | {CAPTION}', og_description=CAPTION[:40] + '...')}",
            VIDEO: f"<title>A day out - YouTube</title>{meta(og_title='A day out', og_description='Three places...')}"
                   f'<script>var x = {{"shortDescription":{json.dumps("Where we went:\n" + CAPTION)},"y":1}}</script>',
            ARTICLE: f"<title>Mills</title><h1>Mills by the water</h1><h2>1. Old Mill, Lower Lakes</h2><p>{'It still turns. ' * 9}</p><nav>Hill Farm</nav>"}
        self.says: object = [{"name": "Reed Castle", "area": "Lower Lakes"}]
        self.asked: list[str] = []
        self.status = 200
        self.net = httpx.MockTransport(self.answer)
        self.fetch, self.gemini = Fetch(self.net), Gemini(KEY, transport=self.net)

    def answer(self, request: httpx.Request) -> httpx.Response:
        assert KEY not in str(request.url)
        self.asked.append(request.url.host)
        if request.url.host == "generativelanguage.googleapis.com":
            self.question = json.loads(request.content)["contents"][0]["parts"][0]["text"]
            return httpx.Response(self.status, json={"candidates": [{"content": {"parts": [{"text": json.dumps(self.says)}]}}]})
        if request.url.path == "/oembed":
            return httpx.Response(200, json={"title": "Reed Castle in the snow"})
        if (found := self.pages.get(str(request.url))) and found.startswith("https://"):
            return httpx.Response(302, headers={"location": found})
        return httpx.Response(200, html=found) if found else httpx.Response(403, text=f"refused {KEY}")

    def read(self, url: str, *names) -> dict:
        if names:
            self.says = [{"name": n, "area": a} for n, a in (x if isinstance(x, tuple) else (x, "") for x in names)]
        said = links.read(self.fetch, self.gemini, url)
        assert KEY not in json.dumps(said)
        return said


@pytest.fixture
def world():
    return World()


def names(said: dict) -> list[str]:
    return [p["name"] for p in said["places"]]


def test_a_reel_gives_the_places_in_its_caption(world):
    said = world.read(REEL, ("Reed Castle", "Lower Lakes"), "The Tin Museum", "Old Mill")
    none = {"english": "", "englishArea": ""}
    assert said["places"] == [{"name": "Reed Castle", "area": "Lower Lakes", **none}, {"name": "The Tin Museum", "area": "", **none}, {"name": "Old Mill", "area": "", **none}]
    assert said["why"] is None and said["title"].startswith("Mia on Instagram")


def test_a_caption_counts_wherever_it_stands_whole(world):
    assert names(world.read(SHARED, "Old Mill")) == ["Old Mill"]  # its description is cut short
    assert names(world.read(VIDEO, "Old Mill")) == ["Old Mill"]  # and so is that of a video, except in the page's own data
    assert "Where we went:" in world.question


def test_a_video_whose_page_says_nothing_has_a_title(world):
    world.pages[VIDEO] = "<p>Before you continue</p>"
    assert names(world.read(VIDEO, "Reed Castle")) == ["Reed Castle"]
    del world.pages[VIDEO]
    assert world.read(VIDEO)["title"] == "Reed Castle in the snow"


def test_an_article_is_read_without_its_menu(world):
    assert names(world.read(ARTICLE, ("Old Mill", "Lower Lakes"), "Hill Farm")) == ["Old Mill"]
    assert "Hill Farm" not in world.question


def test_only_what_stands_on_the_page_is_kept(world):
    said = world.read(REEL, "Glass Palace", ("Reed Castle", "Westmark"), "reed castle", "Castle Falls", "Reed", "Ree", "x" * 200, "")
    assert said["places"][0] == {"name": "Reed Castle", "area": "", "english": "", "englishArea": ""}  # the area isn't on the page
    assert names(said) == ["Reed Castle", "Castle Falls", "Reed"]  # each once; a hashtag counts, a piece of a word doesn't
    for odd in ({"name": "Old Mill"}, "Old Mill", [None, 7, {"name": 3}, ["Old Mill"]]):
        world.says = odd
        assert world.read(REEL)["places"] == []


def test_a_name_in_another_language_gets_an_english_one_to_search_with(world):
    world.pages[ARTICLE] = f"<title>Замки</title><p>Замок Рид, Озёра. Tin Museum, Озёра. {'Он стоит у воды. ' * 5}</p>"
    world.says = [{"name": "Замок Рид", "area": "Озёра", "english": " Reed  Castle.", "englishArea": "Lower Lakes"},
                  {"name": "Tin Museum", "area": "Озёра", "english": "tin museum", "englishArea": "Lower Lakes"},
                  {"name": "Стеклянный дворец", "area": "", "english": "Glass Palace", "englishArea": ""}]
    said = world.read(ARTICLE)["places"]
    assert said[0] == {"name": "Замок Рид", "area": "Озёра", "english": "Reed Castle", "englishArea": "Lower Lakes"}
    assert said[1] == {"name": "Tin Museum", "area": "Озёра", "english": "", "englishArea": "Lower Lakes"}
    assert len(said) == 2  # an English name doesn't bring in a place that the page doesn't name
    world.says = [{"name": "Замок Рид", "area": "Westmark", "english": "x" * 90, "englishArea": "Westmark"}, {"name": "Tin Museum", "area": "", "english": 7}]
    assert [(p["english"], p["englishArea"]) for p in world.read(ARTICLE)["places"]] == [("", ""), ("", "")]


def test_there_is_an_end_to_a_list(world):
    many = [f"Mill {i}" for i in range(60)]
    world.pages[ARTICLE] = f"<title>Mills</title><p>{', '.join(many)}</p>"
    assert names(world.read(ARTICLE, *many)) == many[:links.MOST]


def test_a_page_that_says_nothing_is_not_guessed_at(world):
    world.pages[REEL] = "<title>Instagram</title>"
    assert world.read(REEL) == {"title": "", "places": [], "why": "instagram.com doesn't let programs read it"}
    world.pages |= {REEL: "https://www.instagram.com/accounts/login/", "https://www.instagram.com/accounts/login/": f"<title>Login</title><p>{'Sign in to go on. ' * 9}</p>"}
    assert world.read(REEL)["why"] == "instagram.com asks to sign in"
    assert "doesn't hand it out (403)" in world.read("https://example.org/gone")["why"]
    assert "generativelanguage.googleapis.com" not in world.asked


def test_without_the_model_there_is_the_title(world, caplog):
    said = links.read(world.fetch, None, ARTICLE)
    assert said["title"] and said["places"] == [] and "no model" in said["why"]
    world.status = 400
    with caplog.at_level(logging.DEBUG):
        assert "400" in world.read(ARTICLE)["why"]
    assert KEY not in caplog.text


def test_this_network_is_not_read():
    for url in ("http://127.0.0.1/", "http://localhost/", "file:///etc/hosts"):
        said = links.read(Fetch(), None, url)
        assert said["places"] == [] and said["title"] == "" and said["why"] and "no model" not in said["why"]


def test_the_server_answers_and_stores_nothing(tmp_path, world):
    a = create_app(Settings(data=tmp_path / "data", files=tmp_path / "files", snapshots=tmp_path / "snapshots", backup_work=tmp_path / "backup",
                            maps=tmp_path / "maps", jobs=False, gemini_key=KEY, google_key=KEY))
    a.state.lookup.fetch, a.state.lookup.gemini = world.fetch, world.gemini
    c = paired(a, "pad")
    before = c.get("/api/records").json()["revision"]
    assert names(c.post("/api/lookup/link", json={"url": REEL}).json()) == ["Reed Castle"]
    assert c.post("/api/lookup/link", json={"url": "https://example.org/gone"}).status_code == 200  # the link is kept all the same
    assert c.get("/api/records").json()["revision"] == before and c.get("/api/lookup").json()["google"]["used"] == 0
    assert c.post("/api/lookup/link", json={"url": "x" * 3000}).status_code == 422
    assert TestClient(a).post("/api/lookup/link", json={"url": REEL}).status_code == 401
