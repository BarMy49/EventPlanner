import json
import logging
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Event

import pytest
from fastapi.testclient import TestClient

from app import main, store
from app.auth import hash_password
from app.google_calendar import GoogleCalendarService
from app.main import app

from .conftest import auth, register
from .test_google_calendar import FakeCalendarApi, configure_calendar

ADMIN_HASH, PASSWORD_HASH = hash_password("admin123"), hash_password("password1")
SLOT = {"start_time": "2026-01-10T00:00:00+00:00", "end_time": "2026-01-12T00:00:00+00:00"}


def old_data():
    """A data.json with records from every past version of the app."""
    return {
        "next_user_id": 6,
        "next_slot_id": 8,
        "next_proposal_id": 5,
        "users": [
            {"id": 1, "username": "admin", "password_hash": ADMIN_HASH},
            {
                "id": 2, "username": "Zażółć", "password_hash": PASSWORD_HASH, "is_admin": False,
                "google_calendar": {
                    "refresh_token": "encrypted", "connected_at": "2026-09-30T10:00:00+00:00",
                    "last_sync_at": None, "last_error": "old error",
                    "event_links": {"3": "google-3", "4": {"event_id": "google-4", "state": "pending"}, "99": "google-99"},
                },
            },
            {
                "id": 5, "username": "bob", "password_hash": PASSWORD_HASH, "is_admin": False,
                "google_calendar_oauth_state": {"value": "state", "expires_at": "4102444800"},
            },
        ],
        "busy_slots": [
            {"id": 3, "user_id": 2, **SLOT},
            {"id": 7, "user_id": 4, **SLOT},
        ],
        "proposals": [
            {
                "id": 3, "creator_user_id": 1, "title": "Góry", "start_time": "2026-02-10T00:00:00+00:00",
                "end_time": "2026-02-12T00:00:00+00:00", "participant_user_ids": [5, "2"],
                "status": "closed", "created_at": "2026-01-01T00:00:00+00:00", "closed_at": "2026-01-02T00:00:00+00:00",
                "votes": [{"user_id": 5, "vote": "no"}, {"user_id": 2, "vote": "yes"}],
            },
            {
                "id": 4, "creator_user_id": 5, "title": "Kino", "start_time": "2026-03-10T18:00:00+00:00",
                "end_time": "2026-03-10T20:00:00+00:00", "is_all_day": False, "participant_user_ids": [2],
            },
        ],
    }


def write(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def test_first_start_imports_the_old_data_file(data_file):
    write(data_file, old_data())
    original = data_file.read_bytes()

    with TestClient(app) as client:
        admin = auth(client, "admin", "admin123")
        anna = auth(client, "Zażółć", "password1")

        assert [(u["id"], u["username"], u["is_admin"]) for u in client.get("/users", headers=admin).json()] == [
            (1, "admin", True), (5, "bob", False), (2, "Zażółć", False),
        ]
        slots = client.get("/busy", headers=admin).json()
        assert [(s["id"], s["username"]) for s in slots] == [(3, "Zażółć"), (7, "nieznana osoba")]

        kino, gory = client.get("/proposals", headers=anna).json()
        assert (kino["title"], kino["status"], kino["is_all_day"], kino["dates"][0]["my_vote"]) == ("Kino", "open", False, None)
        assert (gory["title"], gory["status"], gory["is_all_day"], gory["dates"][0]["my_vote"]) == ("Góry", "closed", True, "yes")
        assert [p["id"] for p in gory["participants"]] == [5, 2]
        results = gory["dates"][0]["results"]
        assert results["yes_count"] == results["no_count"] == 1
        assert (kino["outcome"], gory["outcome"]) == (None, "cancelled")

        # Everyone from before groups existed still sees the others.
        bob = auth(client, "bob", "password1")
        for headers in (anna, bob):
            assert [u["username"] for u in client.get("/users", headers=headers).json()] == ["bob", "Zażółć"]
            assert [s["username"] for s in client.get("/busy", headers=headers).json()] == ["Zażółć"]

        # Deleted records keep their IDs, so a new record never takes over an old one's.
        assert register(client, "new")["id"] == 6
        assert client.post("/busy", json=SLOT, headers=anna).json()["id"] == 8

    data = store.load_data()
    assert data["users"][1]["google_calendar"] == {
        "refresh_token": "encrypted", "connected_at": "2026-09-30T10:00:00+00:00",
        "last_sync_at": None, "last_error": "old error",
        "event_links": {
            "3": {"event_id": "google-3", "state": None},
            "4": {"event_id": "google-4", "state": "pending"},
            "99": {"event_id": "google-99", "state": None},
        },
    }
    assert data["users"][2]["google_calendar_oauth_state"] == {"value": "state", "expires_at": "4102444800"}
    assert data["proposals"][0]["outcome"] is None
    assert data_file.read_bytes() == original


def test_later_starts_keep_the_database_and_warn_about_a_changed_file(data_file, caplog):
    write(data_file, old_data())
    with TestClient(app) as client:
        register(client, "new")
    caplog.clear()

    with TestClient(app) as client:
        assert client.get("/users/me", headers=auth(client, "new", "password1")).status_code == 200
    assert not caplog.records

    write(data_file, {**old_data(), "users": []})
    with caplog.at_level(logging.WARNING), TestClient(app) as client:
        assert client.get("/users/me", headers=auth(client, "bob", "password1")).status_code == 200
    assert "ignores that file" in caplog.text


@pytest.mark.parametrize("content", [
    "",
    '{"users": [',
    "[]",
    '{"users": [{"id": 1}]}',
    '{"users": [{"id": 1, "username": "a"}, {"id": 1, "username": "b"}]}',
])
def test_a_broken_data_file_stops_the_start_and_can_be_retried(data_file, content):
    data_file.write_text(content, encoding="utf-8")
    with pytest.raises(RuntimeError, match="Could not import"):
        with TestClient(app):
            pass
    assert data_file.read_text(encoding="utf-8") == content

    write(data_file, old_data())
    with TestClient(app) as client:
        auth(client, "bob", "password1")


def test_unknown_fields_are_reported_and_do_not_stop_the_import(data_file, caplog):
    data = old_data()
    data["busy_slots"][0]["note"] = "wakacje"
    write(data_file, data)
    with caplog.at_level(logging.WARNING), TestClient(app):
        pass
    assert "ignoring unknown fields in busy_slots: note" in caplog.text
    assert len(store.load_data()["busy_slots"]) == 2


def test_a_database_from_a_newer_version_is_refused(client):
    with sqlite3.connect(store.database_file()) as conn:
        conn.execute("PRAGMA user_version = 999")
    conn.close()
    with pytest.raises(RuntimeError, match="newer version"):
        store.init_database()


def test_a_failed_transaction_saves_nothing(client):
    before = store.load_data()
    with pytest.raises(ZeroDivisionError), store.transaction() as data:
        data["users"].clear()
        1 / 0
    with pytest.raises(ValueError, match="no column for: nickname"), store.transaction() as data:
        data["next_user_id"] = 50
        data["users"][0]["nickname"] = "x"
    assert store.load_data() == before


def test_simultaneous_saves_are_all_kept(client, admin_headers):
    with ThreadPoolExecutor(10) as pool:
        users = list(pool.map(lambda number: register(client, f"user{number}"), range(10)))
        slots = list(pool.map(lambda _: client.post("/busy", json=SLOT, headers=admin_headers), range(60)))
    assert {slot.status_code for slot in slots} == {200}
    assert len({user["id"] for user in users}) == 10
    assert len({slot.json()["id"] for slot in slots}) == 60
    assert len(client.get("/users", headers=admin_headers).json()) == 11
    assert len(client.get("/busy", headers=admin_headers).json()) == 60


def test_edits_and_deletes_reach_the_database(client, admin_headers):
    anna, bob, carl = (register(client, name) for name in ("anna", "bob", "carl"))
    slot = client.post("/busy", json={**SLOT, "user_id": anna["id"]}, headers=admin_headers).json()
    moved = {"start_time": SLOT["start_time"], "end_time": "2026-01-15T00:00:00+00:00", "user_id": bob["id"]}
    assert client.put(f"/busy/{slot['id']}", json=moved, headers=admin_headers).json()["username"] == "bob"
    client.post("/busy", json={**SLOT, "user_id": anna["id"]}, headers=admin_headers)

    dates = {"start_time": "2099-01-10T00:00:00+00:00", "end_time": "2099-01-12T00:00:00+00:00"}
    proposal = {"title": "Trip", **dates, "participant_user_ids": [bob["id"], anna["id"], carl["id"]]}
    kept = client.post("/proposals", json=proposal, headers=admin_headers).json()
    anna_headers = auth(client, "anna", "password1")
    by_anna = {**proposal, "participant_user_ids": [bob["id"]]}
    client.post("/proposals", json=by_anna, headers=anna_headers)
    removed = client.post("/proposals", json=by_anna, headers=auth(client, "carl", "password1")).json()
    for vote in ("yes", "no"):
        client.post(f"/proposals/{kept['id']}/vote", json={"vote": vote}, headers=anna_headers)

    renamed = client.put(f"/users/{carl['id']}", json={"username": "karol", "password": "password2"}, headers=admin_headers)
    assert renamed.json()["username"] == "karol"
    auth(client, "karol", "password2")
    assert client.delete(f"/proposals/{removed['id']}", headers=admin_headers).status_code == 200
    assert client.delete(f"/users/{anna['id']}", headers=admin_headers).status_code == 200

    data = store.load_data()
    assert [user["username"] for user in data["users"]] == ["admin", "bob", "karol"]
    assert [(item["id"], item["user_id"], item["end_time"][:10]) for item in data["busy_slots"]] == [
        (slot["id"], bob["id"], "2026-01-15"),
    ]
    assert [(item["id"], item["participant_user_ids"], item["votes"]) for item in data["proposals"]] == [
        (kept["id"], [bob["id"], carl["id"]], []),
    ]


class SlowCalendar(GoogleCalendarService):
    """Talks to a fake Google that answers only after `answer` is set."""

    def __init__(self):
        self.api = FakeCalendarApi()
        self.called, self.answer = Event(), Event()

    def _calendar_api(self, user):
        self.called.set()
        assert self.answer.wait(10)
        return self.api


@pytest.fixture()
def slow_calendar(client, monkeypatch):
    configure_calendar(monkeypatch)
    service = SlowCalendar()
    monkeypatch.setattr(main, "google_calendar", service)
    anna = register(client, "anna")
    with store.transaction() as data:
        data["users"][-1]["google_calendar"] = {"refresh_token": "encrypted", "event_links": {}}
    start = datetime.now(timezone.utc) + timedelta(days=30)
    service.proposal = {
        "title": "Weekend", "start_time": start.isoformat(), "end_time": (start + timedelta(days=2)).isoformat(),
        "participant_user_ids": [anna["id"]],
    }
    return service


def test_calendar_sync_does_not_block_or_erase_other_changes(client, admin_headers, slow_calendar):
    with ThreadPoolExecutor(1) as pool:
        creating = pool.submit(client.post, "/proposals", json=slow_calendar.proposal, headers=admin_headers)
        assert slow_calendar.called.wait(10)
        assert client.post("/busy", json=SLOT, headers=admin_headers).status_code == 200
        slow_calendar.answer.set()
        proposal = creating.result(10).json()

    data = store.load_data()
    assert len(data["busy_slots"]) == 1
    assert data["users"][-1]["google_calendar"]["event_links"] == {
        str(proposal["id"]): {"event_id": "google-1", "state": "pending"},
    }


def test_an_event_deleted_during_its_sync_is_removed_from_google(client, admin_headers, slow_calendar):
    with ThreadPoolExecutor(2) as pool:
        creating = pool.submit(client.post, "/proposals", json=slow_calendar.proposal, headers=admin_headers)
        assert slow_calendar.called.wait(10)
        deleting = pool.submit(client.delete, "/proposals/1", headers=admin_headers)
        slow_calendar.answer.set()
        assert creating.result(10).status_code == deleting.result(10).status_code == 200

    assert store.load_data()["users"][-1]["google_calendar"]["event_links"] == {}
    events = slow_calendar.api.events_api
    assert len(events.inserted) == len(events.deleted) == 1
