import pytest
from pydantic import ValidationError

from mirador.models import Picture, Place, TripItem, Visit, edtf

ID = "a" * 15


@pytest.mark.parametrize("v", ["2015", "2015~", "2015-22", "2015-22~", "2015-07", "2015-07-14",
                               "2015-07-14/2015-07-26", "2024-02-29"])
def test_dates_accepted(v):
    assert edtf(v) == v


@pytest.mark.parametrize("v", ["2015-02-30", "2023-02-29", "2015-13", "2015-22-01", "15", "2015/2016/2017",
                               "July 2015", "2015-7"])
def test_dates_refused(v):
    with pytest.raises(ValueError):
        edtf(v)


def test_only_a_name_is_required():
    assert Place(id=ID, name="The Tin Museum").name == "The Tin Museum"
    with pytest.raises(ValidationError):
        Place(id=ID, name="")


def test_ids_are_15_lowercase_letters_and_digits():
    with pytest.raises(ValidationError):
        Place(id="ABC", name="x")


def test_rating_is_one_to_five():
    Place(id=ID, name="x", rating=1)
    for bad in (0, -1, 6):
        with pytest.raises(ValidationError):
            Place(id=ID, name="x", rating=bad)


def test_unknown_fields_are_refused():
    with pytest.raises(ValidationError):
        Place(id=ID, name="x", stars=3)


def test_lat_and_lon_go_together():
    Place(id=ID, name="x", locations=[{"label": "Old Town"}])
    with pytest.raises(ValidationError):
        Place(id=ID, name="x", locations=[{"lat": 60.1}])


def test_a_picture_has_exactly_one_owner():
    f = "0" * 64
    Picture(id=ID, file=f, visitId=ID)
    with pytest.raises(ValidationError):
        Picture(id=ID, file=f)
    with pytest.raises(ValidationError):
        Picture(id=ID, file=f, placeId=ID, tripId=ID)


def test_a_place_in_a_trip_is_ticked_by_its_visit():
    TripItem(id=ID, tripId=ID, kind="item", text="Leave home", done=True)
    with pytest.raises(ValidationError):
        TripItem(id=ID, tripId=ID, kind="item", placeId=ID, done=True)


def test_a_visit_date_must_exist():
    Visit(id=ID, placeId=ID)
    with pytest.raises(ValidationError):
        Visit(id=ID, placeId=ID, date="2015-02-30")


def test_only_a_stop_has_nights_a_date_and_a_way_there():
    TripItem(id=ID, tripId=ID, kind="stop", text="Harbour Town", nights=0, date="2026-05-02", skipped=True,
             arrival={"by": "boat", "text": "20:29"})
    for bad in ({"nights": 2}, {"date": "2026"}, {"arrival": {"by": "boat"}}, {"skipped": True}):
        with pytest.raises(ValidationError):
            TripItem(id=ID, tripId=ID, kind="heading", text="Evening", **bad)
    with pytest.raises(ValidationError):
        TripItem(id=ID, tripId=ID, kind="stop", text="Harbour Town", arrival={})


def test_several_days_need_the_first():
    TripItem(id=ID, tripId=ID, kind="day", day=3, days=2)
    for bad in ({"text": "x", "days": 2}, {"day": 3, "days": 1}):
        with pytest.raises(ValidationError):
            TripItem(id=ID, tripId=ID, kind="day", **bad)
