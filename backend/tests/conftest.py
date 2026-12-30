import os

import pytest
from fastapi.testclient import TestClient

from app import store
from app.main import app


@pytest.fixture()
def data_file(tmp_path, monkeypatch):
    """The old data.json. Tests can fill it before the app starts. The database goes next to it."""
    path = tmp_path / "data.json"
    monkeypatch.setattr(store, "DATA_FILE", path)
    monkeypatch.delenv("DATABASE_FILE", raising=False)
    monkeypatch.setenv("ADMIN_USERNAME", "admin")
    monkeypatch.setenv("ADMIN_PASSWORD", "admin123")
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
    response = client.post("/auth/register", json={"username": username, "password": password})
    assert response.status_code == 200, response.text
    if in_shared_group:
        join_shared_group(response.json()["id"])
    return response.json()


def join_shared_group(user_id):
    with store.transaction() as data:
        group = next((item for item in data["groups"] if item["name"] == "Wspólna"), None)
        if not group:
            group = {
                "id": data["next_group_id"], "name": "Wspólna", "owner_user_id": None, "invite_code": "shared",
                "created_at": "2026-01-01T00:00:00+00:00", "member_user_ids": [],
            }
            data["next_group_id"] += 1
            data["groups"].append(group)
        group["member_user_ids"].append(user_id)
