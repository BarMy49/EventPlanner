"""Busy hours, repeating busy dates, conflicts and free dates. Local times are in Warsaw."""
import sqlite3
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest

from app import store

from .conftest import auth, register

WARSAW = ZoneInfo("Europe/Warsaw")
# A year with the same weekdays every time the tests run, always in the future.
YEAR = 2091


def at(month, day, hour=0, minute=0, year=YEAR):
    return datetime(year, month, day, hour, minute, tzinfo=WARSAW).astimezone(timezone.utc).isoformat()


def local(value):
    if len(value) == 10:
        return f"{value[5:]} 00:00"
    return datetime.fromisoformat(value).astimezone(WARSAW).strftime("%m-%d %H:%M")


def add_busy(client, headers, start, end, status=200, **fields):
    response = client.post("/busy", json={"start_time": start, "end_time": end, **fields}, headers=headers)
    assert response.status_code == status, response.text
    return response.json()


def busy_dates(client, headers, start, end):
    response = client.get("/busy/occurrences", params={"start": start, "end": end}, headers=headers)
    assert response.status_code == 200, response.text
    return [f"{local(item['start_time'])} - {local(item['end_time'])}" for item in response.json()]


@pytest.fixture()
def people(client):
    """Headers and IDs of anna, who plans the events, and bob and carl, who take part."""
    ids = {name: register(client, name)["id"] for name in ("anna", "bob", "carl")}
    return {name: auth(client, name, "password1") for name in ids}, ids


def ask(client, people, path, status=200, **fields):
    headers, ids = people
    response = client.post(
        f"/availability/{path}", json={"participant_user_ids": [ids["bob"], ids["carl"]], **fields}, headers=headers["anna"],
    )
    assert response.status_code == status, response.text
    return response.json()


def suggest(client, people, **fields):
    result = ask(client, people, "suggestions", time_zone="Europe/Warsaw", **fields)
    return [tuple(local(item[key]) for key in ("start_time", "end_time", "free_until") if item[key]) for item in result["suggestions"]]


def create_event(client, people, start, end, votes, outcome="created", admin_headers=None):
    headers, ids = people
    event = client.post("/proposals", json={
        "title": "Kino", "start_time": start, "end_time": end, "is_all_day": False,
        "participant_user_ids": [ids[name] for name in votes],
    }, headers=headers["anna"]).json()
    for name, vote in votes.items():
        client.post(f"/proposals/{event['id']}/vote", json={"vote": vote}, headers=headers[name])
    return event


def test_a_repeating_slot_keeps_its_clock_time_when_the_clocks_change(client, admin_headers):
    # The clocks change on 25 March 2091.
    slot = add_busy(
        client, admin_headers, at(3, 20, 17), at(3, 20, 19),
        is_all_day=False, repeat="weekly", repeat_until=f"{YEAR}-04-03", time_zone="Europe/Warsaw",
    )
    assert (slot["is_all_day"], slot["repeat"], slot["repeat_until"]) == (False, "weekly", f"{YEAR}-04-03")
    assert busy_dates(client, admin_headers, at(3, 1), at(5, 1)) == [
        "03-20 17:00 - 03-20 19:00", "03-27 17:00 - 03-27 19:00", "04-03 17:00 - 04-03 19:00",
    ]


@pytest.mark.parametrize(("repeat", "days"), [
    (None, ["05-31"]),
    ("weekdays", ["05-31", "06-01", "06-04", "06-05", "06-06", "06-07", "06-08", "06-11"]),
    ("weekly", ["05-31", "06-07"]),
    ("biweekly", ["05-31", "06-14", "06-28", "07-12"]),
    ("monthly", ["05-31", "07-31", "08-31", "10-31", "12-31"]),
])
def test_repeat_rules(client, admin_headers, repeat, days):
    # 31 May 2091 is a Thursday.
    add_busy(client, admin_headers, at(5, 31), at(6, 1), repeat=repeat)
    assert [item[:5] for item in busy_dates(client, admin_headers, at(1, 1), at(12, 31, 12))][:len(days)] == days


def test_long_and_old_repeats_are_found_from_any_period(client, admin_headers):
    add_busy(client, admin_headers, at(1, 5, 22, year=2001), at(1, 6, 6, year=2001), is_all_day=False, repeat="weekdays")
    # A Tuesday: the rest of Monday's night and the start of Tuesday's.
    assert busy_dates(client, admin_headers, at(6, 12), at(6, 13)) == ["06-11 22:00 - 06-12 06:00", "06-12 22:00 - 06-13 06:00"]
    add_busy(client, admin_headers, at(1, 30, year=2001), at(2, 3, year=2001), repeat="monthly")
    assert busy_dates(client, admin_headers, at(6, 2), at(6, 2, 1))[0] == "05-30 00:00 - 06-03 00:00"


def test_editing_a_slot_replaces_its_repeat(client, admin_headers):
    slot = add_busy(client, admin_headers, at(6, 1, 8), at(6, 1, 9), is_all_day=False, repeat="weekly", repeat_until=f"{YEAR}-07-01")
    edited = client.put(f"/busy/{slot['id']}", json={"start_time": at(6, 2), "end_time": at(6, 3)}, headers=admin_headers).json()
    assert (edited["is_all_day"], edited["repeat"], edited["repeat_until"]) == (True, None, None)
    assert store.load_data()["busy_slots"][0]["time_zone"] is None


@pytest.mark.parametrize(("fields", "status"), [
    ({"start_time": "2091-06-01T08:00:00"}, 422),
    ({"start_time": "0026-06-01T08:00:00Z"}, 422),
    ({"end_time": "2091-06-01T00:00:00Z"}, 400),
    ({"repeat": "yearly"}, 422),
    ({"repeat": "weekly", "time_zone": "Mars/Olympus"}, 422),
    ({"repeat": "weekly", "time_zone": "../etc/passwd"}, 422),
    ({"repeat": "weekly", "repeat_until": "2091-05-31"}, 400),
])
def test_unusable_busy_dates_are_refused(client, admin_headers, fields, status):
    slot = {"start_time": "2091-06-01T08:00:00Z", "end_time": "2091-06-01T09:00:00Z", **fields}
    assert client.post("/busy", json=slot, headers=admin_headers).status_code == status


def test_common_busy_dates_include_repeats_and_old_times_without_a_zone(client, admin_headers):
    start = datetime.now(timezone.utc).replace(microsecond=0) + timedelta(days=1)
    add_busy(client, admin_headers, start.isoformat(), (start + timedelta(hours=1)).isoformat(), is_all_day=False, repeat="weekly")
    add_busy(client, admin_headers, "2001-01-01T10:00:00Z", "2001-01-01T11:00:00Z")
    with store.transaction() as data:
        data["busy_slots"][1].update(start_time="2001-01-01T10:00:00", end_time="2001-01-01T11:00:00")
    common = client.get("/busy/common", headers=admin_headers).json()
    assert common[0]["start_time"] == "2001-01-01T10:00:00Z"
    assert len(common) == 1 + 53


def test_conflicts_name_the_busy_people(client, people, admin_headers):
    headers, ids = people
    add_busy(client, headers["bob"], at(6, 4, 17), at(6, 4, 19), is_all_day=False, repeat="weekly", time_zone="Europe/Warsaw")
    add_busy(client, headers["anna"], at(6, 12), at(6, 13))
    add_busy(client, admin_headers, at(6, 1), at(6, 30))

    conflicts = ask(client, people, "conflicts", start_time=at(6, 11), end_time=at(6, 26))
    assert [(item["username"], local(item["start_time"]), item["is_all_day"], item["event_title"]) for item in conflicts] == [
        ("bob", "06-11 17:00", False, None), ("anna", "06-12 00:00", True, None),
    ]
    # Ending exactly when the busy hours start is not a conflict.
    assert ask(client, people, "conflicts", start_time=at(6, 11, 15), end_time=at(6, 11, 17)) == []
    ask(client, people, "conflicts", status=400, start_time=at(6, 11), end_time=at(6, 11))
    ask(client, people, "conflicts", status=404, start_time=at(6, 11), end_time=at(6, 12), participant_user_ids=[999])
    ask(client, people, "conflicts", status=400, start_time=at(6, 11), end_time=at(6, 12), participant_user_ids=[])


def test_created_events_count_as_busy_but_open_and_cancelled_ones_do_not(client, people):
    headers, ids = people
    create_event(client, people, at(6, 5, 18), at(6, 5, 20), {"bob": "yes", "carl": "no"})
    query = {"start_time": at(6, 5), "end_time": at(6, 6)}
    # carl voted against it but it was not created, because the votes were tied.
    assert ask(client, people, "conflicts", **query) == []

    create_event(client, people, at(6, 5, 18), at(6, 5, 20), {"bob": "yes"})
    conflicts = ask(client, people, "conflicts", **query)
    assert sorted((item["username"], item["event_title"]) for item in conflicts) == [("anna", "Kino"), ("bob", "Kino")]

    # carl cannot see the event, so its title stays hidden.
    hidden = client.post("/availability/conflicts", json={**query, "participant_user_ids": [ids["bob"]]}, headers=headers["carl"]).json()
    assert [(item["username"], item["event_title"]) for item in hidden] == [("bob", None)]


def test_people_who_voted_against_a_created_event_stay_free(client, people, admin_headers):
    event = create_event(client, people, at(6, 5, 18), at(6, 5, 20), {"bob": "no"})
    with store.transaction() as data:
        data["proposals"][0].update(status="closed", outcome="created")
    conflicts = ask(client, people, "conflicts", start_time=event["start_time"], end_time=event["end_time"])
    assert [item["username"] for item in conflicts] == ["anna"]


def test_only_the_chosen_date_of_an_event_takes_up_time(client, people):
    headers, ids = people
    options = [{"start_time": at(6, day, 18), "end_time": at(6, day, 20)} for day in (5, 6)]
    event = client.post("/proposals", json={
        "title": "Kino", "dates": options, "is_all_day": False, "participant_user_ids": [ids["bob"], ids["carl"]],
    }, headers=headers["anna"]).json()
    first, second = (date["id"] for date in event["dates"])
    for name, date_id, vote in [("bob", first, "no"), ("bob", second, "yes"), ("carl", first, "yes"), ("carl", second, "no")]:
        client.post(f"/proposals/{event['id']}/vote", json={"date_id": date_id, "vote": vote}, headers=headers[name])
    with store.transaction() as data:
        data["proposals"][0].update(outcome="created", chosen_date_id=second)

    assert ask(client, people, "conflicts", start_time=at(6, 5), end_time=at(6, 6)) == []
    # carl voted against the chosen date.
    conflicts = ask(client, people, "conflicts", start_time=at(6, 6), end_time=at(6, 7))
    assert [(item["username"], local(item["start_time"])) for item in conflicts] == [("anna", "06-06 18:00"), ("bob", "06-06 18:00")]


def test_free_days_fit_between_everyones_busy_dates(client, people, admin_headers):
    headers, _ = people
    add_busy(client, headers["anna"], at(6, 1), at(6, 3))
    add_busy(client, headers["bob"], at(6, 5, 17), at(6, 5, 18), is_all_day=False)
    add_busy(client, headers["carl"], at(6, 9), at(6, 10))
    add_busy(client, admin_headers, at(6, 1), at(6, 30))
    period = {"first_day": f"{YEAR}-06-01", "last_day": f"{YEAR}-06-10"}

    assert [start[:5] for start, _ in suggest(client, people, **period)] == ["06-03", "06-04", "06-06", "06-07", "06-08", "06-10"]
    assert suggest(client, people, days=2, **period) == [
        ("06-03 00:00", "06-05 00:00"), ("06-06 00:00", "06-08 00:00"), ("06-07 00:00", "06-09 00:00"),
    ]
    assert suggest(client, people, days=4, **period) == []
    assert suggest(client, people, days=11, **period) == []


def test_free_hours_fit_in_the_chosen_part_of_the_day(client, people):
    headers, _ = people
    add_busy(client, headers["bob"], at(6, 4, 8), at(6, 4, 16, 10), is_all_day=False, repeat="weekdays", time_zone="Europe/Warsaw")
    add_busy(client, headers["carl"], at(6, 5, 18), at(6, 5, 19), is_all_day=False)
    period = {"first_day": f"{YEAR}-06-04", "last_day": f"{YEAR}-06-05", "is_all_day": False, "minutes": 90}

    assert suggest(client, people, day_start="07:00", day_end="22:00", **period) == [
        ("06-04 16:15", "06-04 17:45", "06-04 22:00"),
        ("06-05 16:15", "06-05 17:45", "06-05 18:00"),
        ("06-05 19:00", "06-05 20:30", "06-05 22:00"),
    ]
    # An evening that ends after midnight.
    assert suggest(client, people, day_start="21:00", day_end="02:00", **period) == [
        ("06-04 21:00", "06-04 22:30", "06-05 02:00"), ("06-05 21:00", "06-05 22:30", "06-06 02:00"),
    ]


def test_free_hours_today_start_after_now(client, people):
    now = datetime.now(timezone.utc)
    result = ask(
        client, people, "suggestions", first_day=now.date().isoformat(), last_day=(now + timedelta(days=1)).date().isoformat(),
        is_all_day=False, minutes=15, day_start="00:00", day_end="00:00", time_zone="UTC",
    )
    starts = [datetime.fromisoformat(item["start_time"]) for item in result["suggestions"]]
    assert starts and min(starts) >= now


def test_suggestions_are_limited_and_check_their_input(client, people):
    result = ask(client, people, "suggestions", first_day=f"{YEAR}-01-01", last_day=f"{YEAR}-12-31")
    assert (len(result["suggestions"]), result["has_more"]) == (30, True)
    result = ask(client, people, "suggestions", first_day=f"{YEAR}-01-01", last_day=f"{YEAR}-01-30")
    assert (len(result["suggestions"]), result["has_more"]) == (30, False)
    ask(client, people, "suggestions", status=400, first_day=f"{YEAR}-06-02", last_day=f"{YEAR}-06-01")
    ask(client, people, "suggestions", status=400, first_day="2020-01-01", last_day="2099-01-01")
    ask(client, people, "suggestions", status=422, first_day=f"{YEAR}-06-01", last_day=f"{YEAR}-06-02", days=0)


def test_a_database_from_before_busy_hours_is_upgraded(data_file):
    path = store.database_file()
    with sqlite3.connect(path) as conn:
        for statement in store.MIGRATIONS[0]:
            conn.execute(statement)
        conn.execute("PRAGMA user_version = 1")
        conn.execute("INSERT INTO busy_slots VALUES (4, 1, '2026-01-10T00:00:00+00:00', '2026-01-12T00:00:00+00:00')")
    conn.close()

    store.init_database()
    assert store.load_data()["busy_slots"] == [{
        "id": 4, "user_id": 1, "start_time": "2026-01-10", "end_time": "2026-01-12",
        "is_all_day": True, "repeat": None, "repeat_until": None, "time_zone": None,
    }]


def test_people_outside_the_group_stay_hidden(client, people):
    headers, ids = people
    add_busy(client, headers["bob"], at(6, 4), at(6, 5))
    outsider = register(client, "olga", in_shared_group=False)["id"]
    olga = auth(client, "olga", "password1")
    add_busy(client, olga, at(6, 11), at(6, 12))

    period = at(6, 1), at(6, 30)
    assert busy_dates(client, headers["anna"], *period) == ["06-04 00:00 - 06-05 00:00"]
    assert busy_dates(client, olga, *period) == ["06-11 00:00 - 06-12 00:00"]
    assert [item["users"] for item in client.get("/busy/common", headers=headers["anna"]).json()] == [["bob"]]
    chosen = {"participant_user_ids": [ids["bob"], outsider]}
    ask(client, people, "conflicts", status=404, start_time=period[0], end_time=period[1], **chosen)
    ask(client, people, "suggestions", status=404, first_day=f"{YEAR}-06-01", last_day=f"{YEAR}-06-30", **chosen)
