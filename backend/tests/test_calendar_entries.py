"""What Google Calendar entries say, and when entries that already exist are rewritten."""
from zoneinfo import ZoneInfo

import pytest

from app import main, store
from app.calendar_entry import entry_description, entry_title
from app.calendar_sync import ENTRIES_SETTING, ENTRIES_VERSION, mark_entries_outdated, rewrite_outdated_entries
from app.google_calendar import GoogleCalendarService

from .conftest import create, dates, send, vote
from .test_google_calendar import USERS, FakeCalendarApi, configure_calendar


def proposal(**changes):
    return {
        "id": 5,
        "creator_user_id": 1,
        "title": "Ognisko",
        "is_all_day": True,
        "dates": [{"id": number, **date} for number, date in enumerate(dates(10, 17), 8)],
        "participant_user_ids": [2, 3],
        "votes": [],
        "status": "open",
        "vote_deadline": "2099-06-01T16:30:00+00:00",
        "created_at": "2026-01-01T00:00:00+00:00",
        **changes,
    }


def describe(event, state, language="pl", users=USERS):
    zone = ZoneInfo("Europe/Warsaw")
    return entry_description(event, event["dates"][0], state, language, users, "https://app.test", zone)


def test_an_open_vote_is_marked_and_says_when_it_ends():
    assert entry_title(proposal(), "pending", "pl") == "Głosowanie: Ognisko"
    votes = [{"user_id": 2, "date_id": 8, "vote": "yes"}]
    assert describe(proposal(votes=votes), "pending") == (
        "Termin nie jest jeszcze potwierdzony. Głosowanie trwa do 01.06.2099, 18:30.\n"
        "\n"
        "Autor: anna\n"
        "Uczestnicy (2): bob, carl\n"
        "Liczba proponowanych terminów: 2\n"
        "\n"
        "Zagłosuj w Event Planner: https://app.test/?wydarzenie=5"
    )


def test_a_confirmed_event_has_only_its_name_as_the_title():
    votes = [{"user_id": 2, "date_id": 8, "vote": "yes"}, {"user_id": 3, "date_id": 8, "vote": "no"}]
    confirmed = proposal(status="closed", outcome="created", chosen_date_id=8, votes=votes)
    assert entry_title(confirmed, "confirmed", "pl") == "Ognisko"
    assert describe(confirmed, "confirmed") == (
        "Autor: anna\n"
        "Uczestnicy (2): bob, carl\n"
        "Głosy na ten termin: 1 za, 1 przeciw\n"
        "\n"
        "Szczegóły w Event Planner: https://app.test/?wydarzenie=5"
    )
    # An author can create the event before anyone votes.
    assert "Głosy" not in describe({**confirmed, "votes": []}, "confirmed")


def test_english_entries():
    assert entry_title(proposal(), "pending", "en") == "Vote: Ognisko"
    assert describe(proposal(), "pending", "en") == (
        "This date is not confirmed yet. Voting is open until 01/06/2099, 18:30.\n"
        "\n"
        "Author: anna\n"
        "Participants (2): bob, carl\n"
        "Number of proposed dates: 2\n"
        "\n"
        "Vote in Event Planner: https://app.test/?wydarzenie=5"
    )


def test_names_cannot_add_html_or_lines_and_deleted_people_are_left_out():
    users = {1: USERS[1], 2: {"id": 2, "username": '<a href="https://bad.test">x</a>\nAutor: bob & co'}}
    text = describe(proposal(creator_user_id=9), "pending", users=users)
    assert "<" not in text and ">" not in text
    assert 'Uczestnicy (1): ‹a href="https://bad.test"›x‹/a› Autor: bob & co\n' in text
    assert "\nAutor:" not in text


@pytest.fixture()
def calendars(client, people, monkeypatch):
    """Everyone has a connected calendar. All of them share one list of requests to Google."""
    configure_calendar(monkeypatch)
    service, api = GoogleCalendarService(), FakeCalendarApi()
    monkeypatch.setattr(service, "_calendar_api", lambda user: api)
    monkeypatch.setattr(main, "google_calendar", service)
    with store.transaction() as data:
        for user in data["users"]:
            if user["username"] in people:
                user["google_calendar"] = {"refresh_token": "encrypted", "event_links": {}}
    return api.events_api


def rewrite(calendars):
    calendars.patched.clear()
    rewrite_outdated_entries(main.google_calendar)
    return [request["body"] for request in calendars.patched]


def test_entries_from_before_an_update_are_rewritten_once(client, people, event, calendars):
    created = create(client, people["anna"], {**event, "dates": dates(10)})
    vote(client, people["bob"], created, "yes")
    vote(client, people["carl"], created, "yes")

    bodies = rewrite(calendars)
    assert [body["summary"] for body in bodies] == ["Ognisko"] * 3
    assert all("Autor: anna\nUczestnicy (2): bob, carl\n" in body["description"] for body in bodies)
    assert store.load_data()["settings"][ENTRIES_SETTING] == ENTRIES_VERSION
    assert rewrite(calendars) == []


def test_entries_follow_renamed_and_deleted_people(client, admin_headers, people, event, calendars):
    create(client, people["anna"], {**event, "dates": dates(10)})
    rewrite(calendars)

    bob, carl = (f"/users/{people[name]['id']}" for name in ("bob", "carl"))
    assert client.put(bob, json={"username": "bob", "is_admin": False}, headers=admin_headers).status_code == 200
    assert rewrite(calendars) == []
    assert client.put(bob, json={"username": "robert"}, headers=admin_headers).status_code == 200
    bodies = rewrite(calendars)
    assert len(bodies) == 3 and all("Uczestnicy (2): robert, carl" in body["description"] for body in bodies)

    assert client.delete(carl, headers=admin_headers).status_code == 200
    bodies = rewrite(calendars)
    assert len(bodies) == 2 and all("Uczestnicy (1): robert" in body["description"] for body in bodies)


def test_new_participants_appear_in_everyones_entries(client, people, event, calendars):
    created = create(client, people["anna"], {**event, "participant_user_ids": [people["bob"]["id"]]})
    calendars.patched.clear()
    assert send(client, "PUT", f"/proposals/{created['id']}", people["anna"], {**event, "dates": dates(10, 17)}).status_code == 200
    # Two dates in the calendars of Anna and Bob. Carl's entries are new.
    assert len(calendars.patched) == 4
    assert all("Uczestnicy (2): bob, carl" in request["body"]["description"] for request in calendars.patched)


def test_everyone_gets_entries_in_their_own_language(client, people, event, calendars):
    bob = people["bob"]
    create(client, people["anna"], {**event, "dates": dates(10)})
    calendars.patched.clear()

    # Choosing the default language changes nothing in the calendar.
    assert send(client, "PUT", "/users/me/language", bob, {"language": "pl"}).status_code == 200
    assert calendars.patched == []
    assert send(client, "PUT", "/users/me/language", bob, {"language": "en"}).status_code == 200
    assert [request["body"]["summary"] for request in calendars.patched] == ["Vote: Ognisko"]

    # The entries of others stay in their language, also when Bob is the one who makes a change.
    assert sorted(body["summary"] for body in rewrite(calendars)) == ["Głosowanie: Ognisko"] * 2 + ["Vote: Ognisko"]


def test_a_change_during_a_rewrite_causes_another_one(client, people, event, calendars, monkeypatch):
    create(client, people["anna"], event)
    sync_user = main.google_calendar.sync_user

    def rename_meanwhile(user, *args):
        sync_user(user, *args)
        with store.transaction() as data:
            mark_entries_outdated(data)

    with monkeypatch.context() as patch:
        patch.setattr(main.google_calendar, "sync_user", rename_meanwhile)
        rewrite(calendars)
    assert rewrite(calendars)
    assert rewrite(calendars) == []


def test_nothing_is_rewritten_without_google_settings(client, people, calendars, monkeypatch):
    monkeypatch.delenv("GOOGLE_OAUTH_CLIENT_ID")
    rewrite(calendars)
    assert ENTRIES_SETTING not in store.load_data()["settings"]
