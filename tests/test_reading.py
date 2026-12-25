"""What is believed of a small model's answers. Every case here is a mistake that one really made, with invented places."""

from datetime import date

import pytest

from mirador.fetch import Got
from mirador.reading import Page, about_it, believed, names_it, next_pages, page, why_not

TODAY = date(2026, 12, 25)


def why(kind: str, value: str, *quotes: str, text: str | None = None) -> str | None:
    return why_not(kind, value, list(quotes), text if text is not None else "\n".join(quotes), TODAY)


@pytest.mark.parametrize("kind, value, quotes", [
    ("opening", "Monday to Friday 9am - 5pm", ["MONDAY – FRIDAY", "9.00am – 5pm"]),
    ("opening", "Daily 10am to 5pm, except 24 to 26 December", ["Open daily 10am-5pm, except 24 to 26 December"]),
    ("opening", "First Sunday of every month", ["We are open on the first Sunday of every month."]),
    ("opening", "Daily 10am - 5pm from 1 April to 31 October 2027", ["1 April to 31 October 2027", "10am - 5pm daily"]),
    ("opening", "Monday 11am-5pm, Tuesday to Sunday 10am-5pm", ["Open Monday, 11am*-5pm and Tuesday – Sunday, 10am-5pm."]),
    ("booking", "Book in advance, or you may pay on the door", ["Book your tickets in advance, or pay on the door"]),
    ("price", "£12 for adults", ["Adults: £12.00"]),
    ("price", "Free", ["Entry is free"]),
    ("booking", "You don't need to book", ["you don’t need to book."]),
    ("booking", "Advance booking is required", ["Advance booking only"]),
    ("access", "Guided tours only", ["it is not possible to explore the house without a tour"]),
    ("duration", "About 2 hours", ["Allow about 2 hours"]),
    ("transport", "Norland station, a 10 minute walk", ["Norland station (10 minute walk)"]),
    ("summary", "A lighthouse with a small museum", ["Climb the lighthouse and see the museum"]),
])
def test_what_the_page_says_is_believed(kind, value, quotes):
    assert why(kind, value, *quotes) is None


@pytest.mark.parametrize("kind, value, quotes, reason", [
    ("price", "£14", ["Adults: £12"], "a number"),
    ("opening", "Monday to Sunday 9am - 5pm", ["9am - 5pm"], "a day or month"),
    ("opening", "Daily 9am - 5pm", ["9am - 5pm"], "daily"),
    ("opening", "Monday 12pm - 9pm, Sunday 12pm - 9pm", ["MONDAY 12pm - 9pm", "SUNDAY:"], "more times"),
    ("opening", "Every day 28 Dec - 3 Jan, 11am - 4pm", ["Open every day 28 Dec - 3 Jan, 11am - 4pm"], "a few days"),
    ("opening", "Daily 11 June until 5 August 2026, 10am - 5pm", ["Daily 11 June until 5 August 2026, 10am - 5pm"], "over"),
    ("opening", "March to October: 10am to 5pm", ["Opening hours on open dates", "March to October: 10am to 5pm"], "which days"),
    ("booking", "Booking online is advised", ["Booking tickets online is the fastest way"], "advised"),
    ("opening", "Toilets are open daily 9am - 5pm", ["Our toilets are open daily 9am - 5pm"], "beside"),
    ("opening", "Open in the season", ["Open in the season"], "no time"),
    ("price", "£10", ["Prices 2024: adults £10"], "past year"),
    ("price", "£18", ["Observatory + planetarium: adult £18"], "more than this place"),
    ("price", "Cheap", ["Cheap"], "no amount"),
    ("booking", "Booking is required", ["Please book your tickets online"], "only"),
    ("booking", "Book 3 days in advance", ["the scooter must be booked at least 3 days in advance of a visit"], "getting in"),
    ("booking", "Cannot be booked, not needed", ["Tickets are sold on the day of your visit"], "not"),
    ("transport", "A five-minute walk from Mill Street", ["The closest one is Mill Street, a five-minute walk"], "no station"),
    ("transport", "Bus or car park at Mill Street", ["Bus stop and car park at Mill Street"], "driving"),
    ("access", "Children under 16 must be accompanied by an adult", ["Children under 16 must be accompanied by an adult."], "ordinary adult"),
    ("access", "No dogs, except assistance dogs", ["No dogs, except assistance dogs"], "ordinary adult"),
    ("duration", "A couple of hours", ["Spent a couple of hours wandering around"], "no time"),
    ("summary", "A church with windows by Astrid Holm", ["A church with famous windows"], "a name"),
])
def test_what_it_makes_of_it_is_not(kind, value, quotes, reason):
    assert reason in (why(kind, value, *quotes) or "")


def test_an_invented_quote_is_never_believed():
    assert "isn't on the page" in (why("price", "£12", "Adults: £12", text="Welcome to the lighthouse") or "")


def a_page(url: str, title: str, text: str = "") -> Page:
    return Page(url, title, text or f"About {title}", f"{title} {url.split('/')[2]}")


def test_only_pages_about_the_place_are_read():
    inn, light = a_page("https://inn.example/", "The Old Inn"), a_page("https://norland-lighthouse.example/", "Norland Lighthouse")
    times = a_page("https://norland-lighthouse.example/times", "Opening times")
    assert about_it("Norland Lighthouse", [light, times]) == [light, times]
    assert about_it("Norland Lighthouse", [inn]) == []
    # On a site for the whole region the other pages are about the region.
    first = a_page("https://visit.example/see/norland-lighthouse", "Norland Lighthouse")
    plan, below = a_page("https://visit.example/plan", "Plan your visit"), a_page("https://visit.example/see/norland-lighthouse/prices", "Prices")
    assert about_it("Norland Lighthouse", [first, plan, below]) == [first, below]


def test_a_title_may_leave_out_what_kind_of_place_it_is():
    assert names_it("Norland Village and Railway", "Norland Village", "the railway runs daily")
    assert not names_it("Norland Museum", "Norland Hotel", "near the station")
    assert not names_it("Old Museum", "Museum", "the museum is old")
    assert names_it("Norland Lighthouse", "Welcome www.norlandlighthouse.example")
    assert not names_it("The Line", "Book online")


def test_the_text_of_a_page_and_where_it_leads():
    html = """<title>Norland Lighthouse</title><script>var x = "£99"</script><nav><a href="/times">Opening times</a></nav>
      <h1>Lighthouse</h1><table><tr><td>Adult</td><td>£5</td></tr></table>
      <a href="/shop/tickets">Shop</a><a href="https://other.example/visit">Visit</a><a href="/prices#top">Prices</a>"""
    p = page(Got(html.encode(), "text/html", "https://lighthouse.example/"))
    assert "Adult | £5" in p.text and "£99" not in p.text
    assert sorted(next_pages(p)) == ["https://lighthouse.example/prices", "https://lighthouse.example/times"]


def test_answers_that_have_the_wrong_form_or_page():
    pages = [a_page("https://a.example/", "A", "Adults: £5"), a_page("https://a.example/b", "B", "Allow 2 hours")]
    said = [{"kind": "duration", "value": "2 hours", "quotes": ["Allow 2 hours"], "page": 1}, {"kind": "rating", "value": "5", "quotes": ["5"], "page": 1},
            {"kind": "price", "value": "£5", "quotes": ["Adults: £5"], "page": 9}, "nonsense", {"kind": "price"}]
    kept, dropped = believed(said, pages, TODAY)
    assert [(k.kind, k.url) for k in kept] == [("duration", "https://a.example/b")] and dropped == []
    assert believed({"no": "list"}, pages, TODAY) == ([], [])
