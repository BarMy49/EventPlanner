"""Runs the real Google client library against canned HTTP answers."""
import json
from datetime import datetime, timezone
from types import SimpleNamespace

import google_auth_httplib2
import httplib2
import pytest
from cryptography.fernet import Fernet
from google.auth.exceptions import RefreshError
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import Flow

from app import main, store
from app.google_calendar import CalendarConfigurationError, CalendarIntegrationError, GoogleCalendarService

from .conftest import auth, register
from .test_google_calendar import USERS, configure_calendar, future_proposal


@pytest.fixture()
def google(monkeypatch):
    """Records requests to Google. Put a status in `answers["PATCH"]` to make those requests fail."""
    fake = SimpleNamespace(requests=[], answers={}, tokens=[])

    def refresh(credentials, _request):
        fake.tokens.append(credentials.refresh_token)
        credentials.token = "access-token"

    def request(_http, uri, method="GET", body=None, **_):
        path = uri.split("/calendars/primary/events")[1].split("?")[0].strip("/")
        fake.requests.append((method, path, json.loads(body) if body else None))
        status = fake.answers.get(method, 200)
        answer = {"id": path or f"new-{len(fake.requests)}"} if status == 200 else {"error": {"code": status}}
        return httplib2.Response({"status": status}), json.dumps(answer).encode()

    monkeypatch.setattr(Credentials, "refresh", refresh)
    monkeypatch.setattr(google_auth_httplib2.AuthorizedHttp, "request", request)
    configure_calendar(monkeypatch)
    return fake


@pytest.fixture()
def service(google):
    return GoogleCalendarService()


def connected_user(service, **links):
    event_links = {proposal_id.strip("_"): {"event_id": event_id, "state": "pending"} for proposal_id, event_id in links.items()}
    return {"id": 1, "google_calendar": {"refresh_token": service.encrypt_refresh_token("secret"), "event_links": event_links}}


def test_sync_adds_missing_events_and_removes_those_of_deleted_proposals(service, google):
    user = connected_user(service, _7="old-event")
    service.sync_user(user, [future_proposal()], USERS)

    assert google.tokens == ["secret"]
    assert [(method, path) for method, path, _ in google.requests] == [("DELETE", "old-event"), ("POST", "")]
    calendar = user["google_calendar"]
    assert calendar["event_links"] == {"44": {"event_id": "new-2", "state": "pending"}}
    assert calendar["last_error"] is None
    assert datetime.fromisoformat(calendar["last_sync_at"]).date() == datetime.now(timezone.utc).date()


@pytest.mark.parametrize(("is_all_day", "field"), [(True, "date"), (False, "dateTime")])
def test_events_keep_their_dates_or_hours(service, google, is_all_day, field):
    service.sync_user(connected_user(service), [{**future_proposal(), "is_all_day": is_all_day}], USERS)
    [(_, _, body)] = google.requests
    assert field in body["start"] and field in body["end"]
    assert body["status"] == "tentative"


def test_an_event_deleted_in_google_is_created_again(service, google):
    google.answers["PATCH"] = 404
    user = connected_user(service, _44="gone")
    service.sync_user(user, [future_proposal()], USERS)
    assert [method for method, _, _ in google.requests] == ["PATCH", "POST"]
    assert user["google_calendar"]["event_links"]["44"]["event_id"] == "new-2"
    assert user["google_calendar"]["last_error"] is None


def test_removing_an_event_that_is_already_gone_is_fine(service, google):
    google.answers["DELETE"] = 404
    user = connected_user(service, _44="gone")
    service.sync_user(user, [], USERS)
    assert user["google_calendar"]["event_links"] == {}
    assert user["google_calendar"]["last_error"] is None


@pytest.mark.parametrize(("method", "proposals", "error"), [
    ("POST", [future_proposal()], "created"),
    ("PATCH", [future_proposal()], "updated"),
    ("DELETE", [], "removed"),
])
def test_a_google_error_is_reported_and_the_link_is_kept(service, google, method, proposals, error):
    google.answers[method] = 500
    links = {} if method == "POST" else {"_44": "google-44"}
    user = connected_user(service, **links)
    before = dict(user["google_calendar"]["event_links"])
    service.sync_user(user, proposals, USERS)
    assert user["google_calendar"]["last_error"] == f"google_calendar.event_not_{error}"
    assert user["google_calendar"]["last_sync_at"] is None
    assert user["google_calendar"]["event_links"] == before


def test_withdrawn_access_and_a_changed_key_ask_to_reconnect(service, google, monkeypatch):
    user = connected_user(service)

    def refused(_credentials, _request):
        raise RefreshError("invalid_grant")

    with monkeypatch.context() as patch:
        patch.setattr(Credentials, "refresh", refused)
        service.sync_user(user, [future_proposal()], USERS)
    assert user["google_calendar"]["last_error"] == "google_calendar.reconnect"

    user["google_calendar"]["last_error"] = None
    monkeypatch.setenv("GOOGLE_TOKEN_ENCRYPTION_KEY", Fernet.generate_key().decode())
    service.sync_user(user, [future_proposal()], USERS)
    assert user["google_calendar"]["last_error"] == "google_calendar.reconnect"
    assert google.requests == []


def test_login_link_and_code_exchange(service, monkeypatch):
    url = service.authorization_url("my-state")
    assert url.startswith("https://accounts.google.com/")
    assert "state=my-state" in url and "access_type=offline" in url and "calendar.events" in url

    answer = SimpleNamespace(refresh_token="long-lived")
    monkeypatch.setattr(Flow, "fetch_token", lambda self, code: None)
    monkeypatch.setattr(Flow, "credentials", property(lambda self: answer))
    assert service.exchange_code("code") == "long-lived"

    answer.refresh_token = None
    with pytest.raises(CalendarIntegrationError, match="google_calendar.no_offline_token"):
        service.exchange_code("code")

    def refused(_self, code):
        raise ValueError(code)

    monkeypatch.setattr(Flow, "fetch_token", refused)
    with pytest.raises(CalendarIntegrationError, match="google_calendar.authorization_failed"):
        service.exchange_code("code")


def test_oauth_state_must_match_and_expires(service):
    state = service.create_oauth_state()
    assert service.oauth_state_is_valid(state, state["value"])
    assert not service.oauth_state_is_valid(state, "other")
    assert not service.oauth_state_is_valid({**state, "expires_at": "1"}, state["value"])
    assert not service.oauth_state_is_valid({**state, "expires_at": "soon"}, state["value"])
    assert not service.oauth_state_is_valid(None, "")


def test_wrong_settings_are_reported(service, monkeypatch):
    monkeypatch.setenv("GOOGLE_TOKEN_ENCRYPTION_KEY", "too-short")
    with pytest.raises(CalendarConfigurationError, match="google_calendar.invalid_encryption_key"):
        service.encrypt_refresh_token("secret")
    monkeypatch.setenv("GOOGLE_OAUTH_CLIENT_SECRET", "")
    assert not service.is_available()
    with pytest.raises(CalendarConfigurationError, match="GOOGLE_OAUTH_CLIENT_SECRET"):
        service.config()


CALENDAR = "/integrations/google-calendar"


@pytest.fixture()
def anna(client, service, monkeypatch):
    monkeypatch.setattr(main, "google_calendar", service)
    register(client, "anna")
    return auth(client, "anna", "password1")


def connect(client, headers, monkeypatch, **query):
    """Goes through the Google login and returns the result the app shows."""
    monkeypatch.setattr(GoogleCalendarService, "exchange_code", lambda self, code: "secret")
    client.post(f"{CALENDAR}/connect", headers=headers)
    state = store.load_data()["users"][-1]["google_calendar_oauth_state"]["value"]
    response = client.get(f"{CALENDAR}/callback", params={"state": state, **query}, follow_redirects=False)
    return response.headers["location"].split("googleCalendar=")[1]


def test_connect_sync_and_disconnect(client, anna, google, monkeypatch):
    assert client.post(f"{CALENDAR}/sync", headers=anna).status_code == 409
    assert connect(client, anna, monkeypatch, code="code") == "connected"

    status = client.post(f"{CALENDAR}/sync", headers=anna).json()
    assert (status["connected"], status["last_error"]) == (True, None)
    assert "secret" not in json.dumps(store.load_data())

    assert client.delete(f"{CALENDAR}/connection", headers=anna).json()["connected"] is False
    assert client.get(f"{CALENDAR}/status", headers=anna).json()["connected"] is False


def test_failed_logins_do_not_connect(client, anna, monkeypatch):
    assert connect(client, anna, monkeypatch, error="access_denied") == "cancelled"
    assert client.get(f"{CALENDAR}/callback?state=guess&code=code", follow_redirects=False).headers["location"].endswith("=error")
    assert client.get(f"{CALENDAR}/status", headers=anna).json()["connected"] is False


def test_a_failed_first_sync_stays_connected_and_says_so(client, anna, monkeypatch):
    def refused(_credentials, _request):
        raise RefreshError("try later")

    monkeypatch.setattr(Credentials, "refresh", refused)
    assert connect(client, anna, monkeypatch, code="code") == "sync-error"
    status = client.get(f"{CALENDAR}/status", headers=anna).json()
    assert status["connected"] is True and status["last_error"]


def test_calendar_actions_need_the_settings(client, admin_headers):
    for method, path in (("POST", "connect"), ("POST", "sync"), ("DELETE", "connection")):
        assert client.request(method, f"{CALENDAR}/{path}", headers=admin_headers).status_code == 503
