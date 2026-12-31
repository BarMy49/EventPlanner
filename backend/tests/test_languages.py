import re
from pathlib import Path
from string import Formatter

import pytest

from app import store
from app.google_calendar import GoogleCalendarService
from app.i18n import TEXTS, t
from app.notifications import notify

from .conftest import auth, create, dates, register, send, vote

SOURCES = sorted((Path(__file__).parent.parent / "app").glob("*.py"))


def flatten(texts, prefix=""):
    """Maps "errors.wrong_login" to its text."""
    for name, text in texts.items():
        if isinstance(text, dict):
            yield from flatten(text, f"{prefix}{name}.")
        else:
            yield prefix + name, text


def placeholders(text):
    return {name for _, name, _, _ in Formatter().parse(text) if name}


@pytest.mark.parametrize("language", TEXTS.keys() - {"pl"})
def test_every_language_has_the_same_texts_and_placeholders(language):
    polish, other = dict(flatten(TEXTS["pl"])), dict(flatten(TEXTS[language]))
    assert list(other) == list(polish)
    assert {key: placeholders(text) for key, text in other.items()} == {key: placeholders(text) for key, text in polish.items()}


def test_every_text_that_the_code_asks_for_exists():
    known = dict(flatten(TEXTS["pl"]))
    used = {
        key: path.name for path in SOURCES
        for key in re.findall(r'(?:\bt|Calendar\w+Error)\(\s*"([^"]+)"', path.read_text(encoding="utf-8"))
    }
    assert len(used) > 40
    assert {key: file for key, file in used.items() if key not in known} == {}


@pytest.mark.parametrize("header, expected", [
    (None, "Nieprawidłowa nazwa użytkownika lub hasło."),
    ("en", "Wrong username or password."),
    ("en-US,en;q=0.9,pl;q=0.8", "Wrong username or password."),
    ("de-DE, pl;q=0.5, en;q=0.4", "Nieprawidłowa nazwa użytkownika lub hasło."),
    ("de", "Nieprawidłowa nazwa użytkownika lub hasło."),
    (";,-", "Nieprawidłowa nazwa użytkownika lub hasło."),
])
def test_errors_are_in_the_language_of_the_request(client, header, expected):
    headers = {"Accept-Language": header} if header else {}
    response = client.post("/auth/login", data={"username": "nobody", "password": "wrong"}, headers=headers)
    assert (response.status_code, response.json()["detail"]) == (401, expected)


def test_refused_values_are_explained_and_not_repeated(client, admin_headers):
    def messages(url, json, language):
        response = client.post(url, json=json, headers={**admin_headers, "Accept-Language": language})
        assert response.status_code == 422
        assert "s3cr" not in response.text
        return [error["msg"] for error in response.json()["detail"]]

    account = {"username": "x" * 81, "password": "s3cr"}
    assert messages("/users", account, "pl") == [
        "Nazwa użytkownika: za dużo znaków. Maksimum to 80.", "Hasło: za mało znaków. Minimum to 6.",
    ]
    assert messages("/users", account, "en") == [
        "Username: too long. Enter at most 80 characters.", "Password: too short. Enter at least 6 characters.",
    ]
    assert messages("/users", {"username": "anna"}, "en") == ["Password: this is required."]
    assert messages("/groups", {"name": "  "}, "en") == ["Enter a name for the group."]
    slot = {"start_time": "0026-01-01T00:00:00Z", "end_time": "2026-01-02T00:00:00Z", "user_id": "x"}
    assert messages("/busy", slot, "en") == ["Start: this value is not valid.", "user_id: this value is not valid."]


def test_people_choose_their_language(client, people):
    bob = people["bob"]
    assert send(client, "GET", "/users/me", bob).json()["language"] is None
    assert send(client, "PUT", "/users/me/language", bob, {"language": "en"}).json()["language"] == "en"
    assert send(client, "GET", "/users/me", bob).json()["language"] == "en"
    refused = send(client, "PUT", "/users/me/language", bob, {"language": "xx"})
    assert (refused.status_code, refused.json()["detail"][0]["msg"]) == (422, "Aplikacja nie ma takiego języka.")
    assert all("language" not in user for user in send(client, "GET", "/users", people["anna"]).json())


def test_each_person_gets_notifications_in_their_own_language(client, people, event):
    anna, bob, carl = people["anna"], people["bob"], people["carl"]
    send(client, "PUT", "/users/me/language", bob, {"language": "en"})

    def latest(person):
        item = send(client, "GET", "/notifications", person).json()[0]
        return item["title"], item["body"]

    proposal = create(client, anna, {**event, "vote_deadline": "2099-06-08T16:00:00+00:00"})
    assert latest(bob) == ("New vote: Ognisko", "Author: anna. Voting is open until 08/06/2099, 18:00.")
    assert latest(carl) == ("Nowe głosowanie: Ognisko", "Autor: anna. Głosowanie trwa do 08.06.2099, 18:00.")

    changed = send(client, "PUT", f"/proposals/{proposal['id']}", anna, {**event, "dates": dates(10, 18)}).json()
    assert latest(bob) == ("New dates: Ognisko", "Vote on the new dates by 10/06/2099, 02:00.")
    vote(client, bob, changed, "yes", "no")
    vote(client, carl, changed, "yes", "no")
    assert latest(bob) == ("Created: Ognisko", "Date: 10/06/2099 - 11/06/2099.")

    other = create(client, anna, {**event, "title": "{date}"})
    send(client, "POST", f"/proposals/{other['id']}/close", anna, {"outcome": "cancelled"})
    assert latest(bob) == ("Cancelled: {date}", "The event will not take place.")
    assert latest(carl) == ("Odwołane: {date}", "Wydarzenie się nie odbędzie.")


def test_a_language_that_was_removed_falls_back_to_polish(client):
    register(client, "anna")
    with store.transaction() as data:
        user = data["users"][-1]
        user["language"] = "xx"
        notify(data, {user["id"]}, "cancelled", {"id": 1, "title": "Kino"})
    assert client.get("/notifications", headers=auth(client, "anna", "password1")).json()[0]["title"] == "Odwołane: Kino"


def test_saved_calendar_errors_follow_the_language_of_the_reader():
    def shown(error):
        return GoogleCalendarService().status({"google_calendar": {"refresh_token": "x", "last_error": error}})["last_error"]

    assert shown("google_calendar.reconnect") == t("google_calendar.reconnect", "pl")
    assert shown("Google Calendar is {not} connected") == "Google Calendar is {not} connected", "saved by an older version"
    assert shown(None) is None
