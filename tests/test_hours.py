"""Opening times in the three ways that the sources write them, compared as a week."""

from datetime import date

import pytest

from mirador.hours import in_words, of_google, of_osm, of_words, osm_in_words

TODAY = date(2026, 12, 25)  # in the week when nothing is as usual


def google(**other: str) -> str:
    days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    return "; ".join(f"{d}: {other.get(d[:3].lower(), other.get('rest', 'Closed'))}" for d in days)


@pytest.mark.parametrize("osm, sentence, lines, words", [
    ("Mo-Su 10:00-17:00", "Daily, 10am - 5pm", google(rest="10:00 AM – 5:00 PM"), "Daily 10:00 to 17:00"),
    ("Mo-Su 10:00-17:00; Dec 24-26 off", "Every day from 10:00 am to 5:00 pm.", google(rest="10:00 AM – 5:00 PM"), "Daily 10:00 to 17:00"),
    ("Tu-Su 10:00-17:30", "Tuesday to Sunday, 10am to 5.30pm. Closed Monday.", google(rest="10:00 AM – 5:30 PM", mon="Closed"),
     "Mon closed, Tue to Sun 10:00 to 17:30"),
    ("We-Mo 10:00-17:30", "Wednesday to Monday, 10am to 5.30pm; closed on Tuesdays", google(rest="10:00 AM – 5:30 PM", tue="Closed"),
     "Mon 10:00 to 17:30, Tue closed, Wed to Sun 10:00 to 17:30"),
    ("Sa-Th 10:00-17:00; Fr 10:00-20:30", "Daily 10.00–17.00, Fridays 10.00–20.30", google(rest="10:00 AM – 5:00 PM", fri="10:00 AM – 8:30 PM"),
     "Mon to Thu 10:00 to 17:00, Fri 10:00 to 20:30, Sat and Sun 10:00 to 17:00"),
    ("Fr-Sa 12:00-14:00,18:00-01:00", "Friday and Saturday 12 noon - 2pm and 6pm - 1am", google(fri="12:00 – 2:00 PM, 6:00 PM – 1:00 AM", sat="12:00 – 2:00 PM, 6:00 PM – 1:00 AM"),
     "Mon to Thu closed, Fri and Sat 12:00 to 14:00 and 18:00 to 01:00, Sun closed"),
    ("24/7", "24 hours a day, seven days a week", google(rest="Open 24 hours"), "Always open"),
    ("Mo-Sa 08:00-24:00", "Monday to Saturday 8am to midnight", google(rest="8:00 AM – 12:00 AM", sun="Closed"), "Mon to Sat 08:00 to 24:00, Sun closed"),
    ("Mo-Fr 09:00-17:00; Sa,Su 10:00-16:00", "Weekdays 9am-5pm, weekends 10 to 16:00", google(rest="9:00 AM – 5:00 PM", sat="10:00 AM – 4:00 PM", sun="10:00 AM – 4:00 PM"),
     "Mon to Fri 09:00 to 17:00, Sat and Sun 10:00 to 16:00"),
])
def test_the_same_week_in_three_ways(osm, sentence, lines, words):
    week = of_osm(osm, TODAY)
    assert week and in_words(week) == words
    assert of_words(sentence) == week and of_google(lines) == week
    assert of_words(words) == week  # and what is shown says the same


@pytest.mark.parametrize("text", [
    "10:00 to 17:30",  # on which days?
    "Daily 10am - 4pm (last entry at 3pm)", "March to October: 10am to 5pm daily", "First Sunday of every month",
    "Monday to Saturday 10am to 6pm or 7pm, Sunday closed", "Sundays & Bank Holidays 10am - 5pm", "Daily from 10am", "Daily 9 - 11pm",
    "Daily 10:00 - 5:00", "Monday 9am-5pm, Monday 10am-4pm", "Daily, except Mondays, 10am - 5pm", "Every day 28 Dec - 3 Jan, 11am - 4pm", "", "Daily 25:00 to 26:00",
])
def test_what_is_not_understood_whole_is_not_compared(text):
    assert of_words(text) is None


@pytest.mark.parametrize("text", ["Apr-Sep 10:00-17:00", "Sep sunrise-17:00", "10:00+", "Mo-Fr 10:00-16:00 unknown", "by appointment", "Mo-Su 10:00-1700x",
                                  "Mo-Su 10:00-17:00; Sep 29-Oct 29 We 12:00-17:00"])
def test_seasons_and_unclear_notations_are_not_compared(text):
    assert of_osm(text, TODAY) is None


def test_the_notation_in_words_leaves_nothing_out():
    assert osm_in_words("Mo-Fr 08:30-23:00;Sa,Su 09:00-22:00; PH off") == "Mon to Fri 08:30 to 23:00; Sat, Sun 09:00 to 22:00; public holidays closed"
    assert osm_in_words("Apr-Sep Mo-Su 10:00-17:00; Dec 24-26 off") == "Apr to Sep daily 10:00 to 17:00; Dec 24 to 26 closed"
    assert osm_in_words("24/7") == "Always open"
    assert osm_in_words("08:00-17:00") == "Daily 08:00 to 17:00"
