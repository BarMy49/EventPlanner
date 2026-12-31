from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from passlib.context import CryptContext

from app import attempts, auth as app_auth, store
from app.main import app

# Real password hashing is slow on purpose. This makes the tests three times as fast.
app_auth.pwd_context = CryptContext(schemes=["bcrypt"], bcrypt__rounds=4)


@pytest.fixture()
def data_file(tmp_path, monkeypatch):
    """The old data.json. Tests can fill it before the app starts. The database goes next to it."""
    path = tmp_path / "data.json"
    monkeypatch.setattr(store, "DATA_FILE", path)
    monkeypatch.delenv("DATABASE_FILE", raising=False)
    monkeypatch.setenv("ADMIN_USERNAME", "admin")
    monkeypatch.setenv("ADMIN_PASSWORD", "admin123")
    monkeypatch.setenv("ALLOW_PUBLIC_SECRETS", "true")
    attempts._attempts.clear()
    return path


@pytest.fixture()
def client(data_file):
    with TestClient(app) as test_client:
        yield test_client


def auth(client, username, password):
    response = client.post("/auth/login", data={"username": username, "password": password})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


@pytest.fixture()
def admin_headers(client):
    return auth(client, "admin", "admin123")


def register(client, username, password="password1", in_shared_group=True):
    """Creates an account. People see each other by default, because they all join one group."""
    with store.transaction() as data:
        shared_group(data)
    response = client.post("/auth/register", json={"username": username, "password": password, "invite_code": "shared"})
    assert response.status_code == 200, response.text
    with store.transaction() as data:
        group = shared_group(data)
        if in_shared_group:
            group["member_user_ids"].append(response.json()["id"])
        elif not group["member_user_ids"]:
            data["groups"].remove(group)
    return response.json()


def shared_group(data):
    group = next((item for item in data["groups"] if item["invite_code"] == "shared"), None)
    if not group:
        group = {
            "id": data["next_group_id"], "name": "Wspólna", "owner_user_id": None, "invite_code": "shared",
            "created_at": "2026-01-01T00:00:00+00:00", "member_user_ids": [],
        }
        data["next_group_id"] += 1
        data["groups"].append(group)
    return group


def day(number, hour=0):
    return f"2099-06-{number:02}T{hour:02}:00:00+00:00"


def dates(*numbers):
    return [{"start_time": day(number), "end_time": day(number + 1)} for number in numbers]


@pytest.fixture()
def people(client):
    """Anna creates the events. Bob and Carl vote."""
    return {name: {"id": register(client, name)["id"], "headers": auth(client, name, "password1")} for name in ("anna", "bob", "carl")}


@pytest.fixture()
def event(people):
    return {"title": "Ognisko", "dates": dates(10, 17), "participant_user_ids": [people["bob"]["id"], people["carl"]["id"]]}


def send(client, method, path, person, json=None):
    return client.request(method, path, json=json, headers=person["headers"])


def create(client, person, event):
    response = send(client, "POST", "/proposals", person, event)
    assert response.status_code == 200, response.text
    return response.json()


def vote(client, person, proposal, *votes):
    for date, value in zip(proposal["dates"], votes):
        response = send(client, "POST", f"/proposals/{proposal['id']}/vote", person, {"date_id": date["id"], "vote": value})
        assert response.status_code == 200, response.text
    return response.json()


def move_time(proposal_id, **values):
    """Changes stored times, because the API does not accept events in the past."""
    with store.transaction() as data:
        proposal = next(item for item in data["proposals"] if item["id"] == proposal_id)
        for date in proposal["dates"]:
            date.update({key: value for key, value in values.items() if key in date})
        proposal.update({key: value for key, value in values.items() if key in proposal})


def hours_from_now(hours):
    return (datetime.now(timezone.utc) + timedelta(hours=hours)).isoformat()
