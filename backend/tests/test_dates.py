"""All-day dates are the same day for everyone, whatever time zone they were added in."""
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from app import store
from app.google_calendar import GoogleCalendarService
from app.main import app

from .conftest import auth, hours_from_now, send
from .test_google_calendar import FakeCalendarApi, configure_calendar
from .test_store import old_data, write

DAY = {"start_time": "2099-06-10", "end_time": "2099-06-11"}


def midnight(zone, day=10, month=6):
    """What older versions sent for an all-day date that starts then."""
    return datetime(2099, month, day, tzinfo=ZoneInfo(zone)).astimezone(timezone.utc).isoformat()


@pytest.mark.parametrize("zone", ["Europe/Warsaw", "Europe/Kyiv", "Europe/London", "America/Los_Angeles", "Asia/Tokyo"])
@pytest.mark.parametrize("month", [1, 6])
def test_midnight_anywhere_becomes_the_day_that_was_picked(client, admin_headers, zone, month):
    sent = {"start_time": midnight(zone, 10, month), "end_time": midnight(zone, 12, month)}
    slot = client.post("/busy", json=sent, headers=admin_headers).json()
    assert (slot["start_time"], slot["end_time"]) == (f"2099-{month:02}-10", f"2099-{month:02}-12")


def test_plain_dates_come_back_unchanged(client, people):
    anna, bob = people["anna"], people["bob"]
    slot = send(client, "POST", "/busy", bob, {**DAY, "repeat": "weekly", "repeat_until": "2099-06-17", "time_zone": "America/New_York"}).json()
    assert (slot["start_time"], slot["end_time"]) == ("2099-06-10", "2099-06-11")
    period = {"start": "2099-06-01T00:00:00Z", "end": "2099-06-30T00:00:00Z"}
    found = client.get("/busy/occurrences", params=period, headers=anna["headers"]).json()
    assert [(item["start_time"], item["end_time"]) for item in found] == [("2099-06-10", "2099-06-11"), ("2099-06-17", "2099-06-18")]

    event = {"title": "Kino", "dates": [DAY], "participant_user_ids": [bob["id"]]}
    created = send(client, "POST", "/proposals", anna, event).json()
    assert created["start_time"] == created["dates"][0]["start_time"] == "2099-06-10"
    query = {"participant_user_ids": [bob["id"]]}
    conflicts = send(client, "POST", "/availability/conflicts", anna, {**query, **DAY}).json()
    assert [(item["username"], item["start_time"], item["end_time"]) for item in conflicts] == [("bob", "2099-06-10", "2099-06-11")]
    free = {**query, "first_day": "2099-06-09", "last_day": "2099-06-11", "time_zone": "Asia/Tokyo"}
    suggestions = send(client, "POST", "/availability/suggestions", anna, free).json()["suggestions"]
    assert [item["start_time"] for item in suggestions] == ["2099-06-09", "2099-06-11"]


@pytest.mark.parametrize(("fields", "status"), [
    ({"end_time": "2099-06-10"}, 400),
    ({"start_time": "2099-06-31"}, 422),
    ({"start_time": "2099-06-10T00:00:00"}, 422),
    ({"is_all_day": False}, 400),
    ({"repeat": "weekly", "repeat_until": "2099-06-09"}, 400),
])
def test_unusable_plain_dates_are_refused(client, admin_headers, fields, status):
    response = client.post("/busy", json={**DAY, **fields}, headers=admin_headers)
    assert response.status_code == status
    if status == 422:
        assert response.json()["detail"][0]["msg"].startswith("Początek: ")


@pytest.fixture()
def bobs_calendar(client, people, monkeypatch):
    configure_calendar(monkeypatch)
    api = FakeCalendarApi()
    monkeypatch.setattr(GoogleCalendarService, "_calendar_api", lambda self, user: api)
    with store.transaction() as data:
        next(user for user in data["users"] if user["username"] == "bob")["google_calendar"] = {"refresh_token": "encrypted"}
    return api.events_api


def test_google_calendar_gets_the_day_that_was_picked(client, people, bobs_calendar):
    sent = {"start_time": midnight("Europe/Kyiv"), "end_time": midnight("Europe/Kyiv", 11)}
    send(client, "POST", "/proposals", people["anna"], {"title": "Kino", **sent, "participant_user_ids": [people["bob"]["id"]]})
    [event] = bobs_calendar.inserted
    assert (event["body"]["start"], event["body"]["end"]) == ({"date": "2099-06-10"}, {"date": "2099-06-11"})


def test_an_event_that_ends_later_today_reaches_google(client, people, bobs_calendar):
    event = {
        "title": "Kino", "start_time": hours_from_now(-1), "end_time": hours_from_now(0.1), "is_all_day": False,
        "participant_user_ids": [people["bob"]["id"]],
    }
    send(client, "POST", "/proposals", people["anna"], event)
    assert len(bobs_calendar.inserted) == 1
    assert not GoogleCalendarService()._is_current_or_future({"end_time": hours_from_now(-0.1)})


def test_saved_all_day_dates_are_converted_once(data_file):
    with closing(sqlite3.connect(store.database_file())) as conn, conn:
        for statements in store.MIGRATIONS[:4]:
            for statement in statements:
                conn.execute(statement)
        conn.executemany("INSERT INTO busy_slots VALUES (?, 1, ?, ?, ?, ?, NULL, ?)", [
            (1, midnight("Europe/Kyiv"), midnight("Europe/Kyiv", 12), 1, None, None),
            (2, midnight("Asia/Tokyo"), midnight("Asia/Tokyo", 11), 1, "weekly", "Asia/Tokyo"),
            (3, midnight("Europe/Kyiv"), midnight("Europe/Kyiv", 11), 0, "weekly", "Europe/Kyiv"),
            (4, "2099-06-10T08:00:00", "2099-06-10T09:00:00", 1, None, None),
        ])
        for proposal_id, is_all_day in ((5, 1), (6, 0)):
            conn.execute(
                "INSERT INTO proposals (id, creator_user_id, title, is_all_day, status, created_at) VALUES (?, 1, 'Kino', ?, 'open', ?)",
                (proposal_id, is_all_day, midnight("UTC", 1)),
            )
            conn.execute("INSERT INTO proposal_dates VALUES (?, ?, ?, ?)", (proposal_id, proposal_id, midnight("Europe/Kyiv"), midnight("Europe/Kyiv", 11)))
        conn.execute("PRAGMA user_version = 4")

    for _ in range(2):
        store.init_database()
        data = store.load_data()
        assert [(slot["start_time"], slot["end_time"], slot["time_zone"]) for slot in data["busy_slots"]] == [
            ("2099-06-10", "2099-06-12", None),
            ("2099-06-10", "2099-06-11", None),
            (midnight("Europe/Kyiv"), midnight("Europe/Kyiv", 11), "Europe/Kyiv"),
            ("2099-06-10", "2099-06-11", None),
        ]
        assert [proposal["dates"][0]["start_time"] for proposal in data["proposals"]] == ["2099-06-10", midnight("Europe/Kyiv")]


def test_the_old_data_file_is_converted_too(data_file):
    old = old_data()
    old["busy_slots"][0].update(start_time=midnight("Europe/Kyiv"), end_time=midnight("Europe/Kyiv", 11))
    write(data_file, old)
    with TestClient(app) as client:
        slots = client.get("/busy", headers=auth(client, "Zażółć", "password1")).json()
    assert [(slot["start_time"], slot["end_time"]) for slot in slots] == [("2099-06-10", "2099-06-11")]
    assert [proposal["dates"][0]["start_time"] for proposal in store.load_data()["proposals"]] == ["2026-02-10", "2026-03-10T18:00:00+00:00"]
