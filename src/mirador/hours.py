"""Opening times as a week, so that what several sources say can be compared.

OpenStreetMap has a notation of its own, Google gives seven lines, and a site writes sentences. A text becomes a week only
if all of it is understood: with a season or a last entry left over it can't be compared, and then nobody claims that two
sources agree.
"""

from __future__ import annotations

import re
import unicodedata
from collections import Counter
from datetime import date, datetime, timedelta

from opening_hours import OpeningHours, ParserError, State

DAY = 24 * 60
NAMES = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
Week = tuple[tuple[tuple[int, int], ...], ...]  # for each day from Monday on: from and to, in minutes; past midnight is over 1,440


# --- OpenStreetMap -------------------------------------------------------------------------------------------------

RULED = 0.95  # the share of a year's weeks that have to be alike: a few holidays don't make a season
SHORT = dict(zip(("Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"), NAMES, strict=True))


def of_osm(text: str, today: date) -> Week | None:
    """The week that OpenStreetMap's notation describes; None if it depends on the season, the sun or on asking."""
    if re.search(r"(?i)sunrise|sunset|dawn|dusk|\+", text):
        return None
    monday = datetime.combine(today + timedelta(days=7 - today.weekday()), datetime.min.time())
    weeks = [[[] for _ in NAMES] for _ in range(52)]
    try:
        # From a day earlier, so that a night that ends on Monday belongs to Sunday.
        for start, end, state, _ in OpeningHours(text).intervals(monday - timedelta(days=1), monday + timedelta(weeks=52)):
            if state == State.UNKNOWN:
                return None
            if state != State.OPEN:
                continue
            end = end or monday + timedelta(weeks=52)
            if end - start < timedelta(days=1):
                spans = [(start, end)]
            else:  # open day and night
                first, n = datetime.combine(start.date(), datetime.min.time()), (end - start).days + 2
                spans = [(max(start, a), min(end, a + timedelta(days=1))) for a in (first + timedelta(days=i) for i in range(n))]
            for a, b in spans:
                n = (a.date() - monday.date()).days
                if a < b and 0 <= n < 364:
                    weeks[n // 7][n % 7].append((a.hour * 60 + a.minute, a.hour * 60 + a.minute + round((b - a).total_seconds() / 60)))
    except (ParserError, ValueError, OverflowError):
        return None
    week, times = Counter(tuple(tuple(d) for d in w) for w in weeks).most_common(1)[0]
    return week if times >= RULED * len(weeks) else None


def osm_in_words(text: str) -> str:
    """The same notation for people. Nothing is left out, so what can't be compared can still be read."""
    out = re.sub(r"\s*;\s*", "; ", re.sub(r",(?=\S)", ", ", text.strip()))
    if out == "24/7" or out == "Mo-Su 00:00-24:00":
        return "Always open"
    out = re.sub(r"\bMo-Su\b", "daily", out)
    if re.fullmatch(r"[\d:, -]+", out):  # without days it means every day
        out = f"daily {out}"
    out = re.sub(r"\b(Mo|Tu|We|Th|Fr|Sa|Su)\b", lambda m: SHORT[m[1]], out)
    out = re.sub(r"\bPH\b", "public holidays", re.sub(r"\bSH\b", "school holidays", re.sub(r"\boff\b", "closed", out)))
    out = re.sub(r"(?<=\w)\s*-\s*(?=\w)", " to ", out)
    return out[:1].upper() + out[1:]


# --- sentences, and Google's lines --------------------------------------------------------------------------------------

LONG = r"mon(?:day)?s?|tue(?:s|sday|sdays)?|wed(?:nesday|nesdays|s)?|thu(?:r|rs|rsday|rsdays)?|fri(?:day)?s?|sat(?:urday)?s?|sun(?:day)?s?"
TO = r"\s*(?:-|to|until|till|through)\s*"
CLOCK = r"(\d{1,2})(?:[.:](\d\d))?\s*(am|pm)?"
TOKEN = re.compile("|".join((
    r"(?P<daily>\bdaily\b|\b(?:every|each) ?day\b|\b(?:7|seven) days (?:a|per) week\b)",
    r"(?P<all>\b(?:open )?24 hours(?: a day)?\b)",
    rf"(?P<days>\b({LONG}){TO}({LONG})\b)", rf"(?P<day>\b(?:{LONG})\b)", r"(?P<some>\bweek(?:day|end)s?\b)",
    rf"(?P<span>\b{CLOCK}{TO}{CLOCK}(?![\w:]))", r"(?P<closed>\bclosed\b)",
    r"(?P<nothing>\b(?:from|open|on|and|we|are|is|the|opening|hours|times|between)\b|[\s,:&])", r"(?P<other>.)")))


def _day(word: str) -> int:
    return next(i for i, n in enumerate(NAMES) if word.startswith(n.lower()))


def _time(h: str, m: str | None, half: str | None) -> int | None:
    hour, minute = int(h), int(m or 0)
    if minute > 59 or hour > 24 or (half and not 1 <= hour <= 12):
        return None
    return (hour % 12 + 12 * (half == "pm") if half else hour) * 60 + minute


def _span(g: tuple[str | None, ...]) -> tuple[int, int] | None:
    h1, m1, half1, h2, m2, half2 = g
    if half1 and not half2:
        return None
    end = _time(h2, m2, half2)
    if half2 and not half1:  # "10 - 5pm" begins in the morning; "9 - 11pm" may be either
        late = _time(h1, m1, "pm") if int(h1) <= 12 else None
        if late is not None and end is not None and late < end:
            return None
        half1 = "am" if int(h1) <= 12 else None
    start = _time(h1, m1, half1)
    if start is None or end is None or (end <= start and not half2 and end and start < 13 * 60):
        return None
    return start, end if end > start else end + DAY


def of_words(text: str) -> Week | None:
    """The week that a simple sentence describes: "Tuesday to Sunday 10am - 5pm, closed on Mondays". Days that it doesn't
    name are closed."""
    s = " ".join(unicodedata.normalize("NFKC", text).casefold().split())
    s = re.sub(r"[‐-―−]", "-", re.sub(r"\b(?:12 )?noon\b", "12pm", re.sub(r"\b(?:12 )?midnight\b", "12am", s)))
    s = re.sub(r"\balways open\b", "daily 24 hours", re.sub(r"\b([ap])\.m\.?", r"\1m", s))
    week: dict[int, tuple[tuple[int, int], ...]] = {}
    named: set[int] = set()
    for part in re.split(r"[.;](?!\d)", s):
        said: list[tuple[str, list]] = []  # days, and times: each with its neighbours of the same kind
        for m in TOKEN.finditer(part):
            kind, what = m.lastgroup, []
            if m["other"]:
                return None
            if m["nothing"]:
                continue
            if m["daily"]:
                kind, what = "days", list(range(7))
            elif m["days"]:
                a, b = (_day(x) for x in re.fullmatch(rf"({LONG}){TO}({LONG})", m["days"]).groups())
                kind, what = "days", [(a + i) % 7 for i in range((b - a) % 7 + 1)]
            elif m["day"]:
                kind, what = "days", [_day(m["day"])]
            elif m["some"]:
                kind, what = "days", [5, 6] if "end" in m["some"] else list(range(5))
            elif m["all"]:
                kind, what = "times", [(0, DAY)]
            elif m["closed"]:
                kind, what = "times", []
            else:
                if (span := _span(re.fullmatch(CLOCK + TO + CLOCK, m["span"]).groups())) is None:
                    return None
                kind, what = "times", [span]
            if said and said[-1][0] == kind and not (kind == "times" and not (what and said[-1][1])):
                said[-1][1].extend(what)
            else:
                said.append((kind, what))
        if len(said) % 2:
            return None
        for (k1, a), (k2, b) in zip(said[::2], said[1::2], strict=True):
            if k1 == k2:
                return None
            days, times = (a, b) if k1 == "days" else (b, a)
            single = set(days) if len(set(days)) < 7 else set()
            if single & named:
                return None
            named |= single
            for d in days:  # "daily, Fridays until 8pm": the single day wins
                if d not in named or d in single:
                    week[d] = tuple(sorted(times))
    return tuple(week.get(d, ()) for d in range(7)) if week else None


def of_google(lines: str) -> Week | None:
    """Google's seven lines, joined with semicolons. In "6:00 - 9:00 PM" the half of the day stands only once."""
    lines = re.sub(r"(?i)(\d{1,2}:\d\d)(\s*[‐-―-]\s*\d{1,2}:\d\d\s*)([ap]m)", r"\1 \3\2\3", lines) if lines else ""
    return of_words(lines)


# --- for people ----------------------------------------------------------------------------------------------------------


def _clock(m: int) -> str:
    return "24:00" if m == DAY else f"{m // 60 % 24:02}:{m % 60:02}"


def in_words(week: Week) -> str:
    """"Mon closed, Tue to Sun 10:00 to 17:00"."""
    def times(day) -> str:
        return " and ".join("24 hours" if s == (0, DAY) else f"{_clock(s[0])} to {_clock(s[1])}" for s in day) or "closed"
    if len(set(week)) == 1:
        return "Always open" if week[0] == ((0, DAY),) else "Closed" if not week[0] else f"Daily {times(week[0])}"
    out, start = [], 0
    for i in range(1, 8):
        if i == 7 or week[i] != week[start]:
            days = NAMES[start] if i - start == 1 else f"{NAMES[start]}{' and ' if i - start == 2 else ' to '}{NAMES[i - 1]}"
            out.append(f"{days} {times(week[start])}")
            start = i
    return ", ".join(out)
