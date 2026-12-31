"""Registering, names, limits on wrong passwords, and secrets that must not be public."""
import logging
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

from app import attempts, auth as app_auth, store
from app.main import app

from .conftest import auth, register
from .test_store import old_data, write


def log_in(client, username, password="wrong-password", address="8.8.4.1"):
    return client.post("/auth/login", data={"username": username, "password": password}, headers={"X-Real-IP": address})


def test_registering_needs_a_valid_invite(client, admin_headers):
    group = client.post("/groups", json={"name": "Rodzina"}, headers=admin_headers).json()
    anna = {"username": "anna", "password": "password1"}
    for code, status in ((None, 403), ("", 403), ("wrong", 404), (group["invite_code"], 200)):
        body = anna if code is None else {**anna, "invite_code": code}
        assert client.post("/auth/register", json=body).status_code == status

    # Joining stays a separate step, because it shows people's busy dates to each other.
    headers = auth(client, "anna", "password1")
    assert client.get("/groups", headers=headers).json() == []
    assert client.post("/groups/join", json={"code": group["invite_code"]}, headers=headers).status_code == 200

    client.post(f"/groups/{group['id']}/invite", headers=admin_headers)
    replaced = {**anna, "username": "bob", "invite_code": group["invite_code"]}
    assert client.post("/auth/register", json=replaced).status_code == 404


def test_names_that_look_the_same_belong_to_one_account(client, admin_headers):
    anna = register(client, "Anna")
    bob = register(client, "  bob ")
    assert bob["username"] == "bob"
    for name in ("anna", "ANNA", " Anna  ", "Ａnna"):
        taken = {"username": name, "password": "password1", "invite_code": "shared"}
        assert client.post("/auth/register", json=taken).status_code == 409, name
        assert client.post("/users", json=taken, headers=admin_headers).status_code == 409, name
        assert client.put(f"/users/{bob['id']}", json={"username": name}, headers=admin_headers).status_code == 409, name
        assert client.get("/users/me", headers=auth(client, name, "password1")).json()["username"] == "Anna"
    for name in ("     ", " a  "):
        assert client.post("/auth/register", json={**taken, "username": name}).status_code == 422
    renamed = client.put(f"/users/{anna['id']}", json={"username": "ANNA"}, headers=admin_headers)
    assert renamed.json()["username"] == "ANNA"


def test_old_accounts_with_nearly_the_same_name_keep_working(data_file, caplog):
    data = old_data()
    password_hash = data["users"][1]["password_hash"]
    data["users"] += [
        {"id": 10 + number, "username": name, "password_hash": password_hash, "is_admin": False}
        for number, name in enumerate(["Ewa", "ewa", "ewa ", " Olek "])
    ]
    data["next_user_id"] = 20
    write(data_file, data)
    with caplog.at_level(logging.WARNING), TestClient(app) as client:
        admin = auth(client, "admin", "admin123")
        for name, user_id in (("Ewa", 10), ("ewa", 11), ("ewa ", 12), ("olek", 13), ("Olek ", 13)):
            assert client.get("/users/me", headers=auth(client, name, "password1")).json()["id"] == user_id
        assert log_in(client, "EWA", "password1").status_code == 401
        # The form sends the name along with every other change.
        for name, user_id in (("Ewa", 10), ("ewa", 12)):
            assert client.put(f"/users/{user_id}", json={"username": name, "password": "password2"}, headers=admin).status_code == 200
        assert client.put("/users/12", json={"username": "ewelina"}, headers=admin).json()["username"] == "ewelina"
    assert "'Ewa', 'ewa', 'ewa '" in caplog.text and "Olek" not in caplog.text


def test_wrong_passwords_are_limited_for_one_person(client, monkeypatch):
    register(client, "anna")
    now = [1000.0]
    monkeypatch.setattr(attempts, "monotonic", lambda: now[0])
    for number in range(9):
        assert log_in(client, "anna").status_code == 401
    # A correct password does not count, and does not reset the count either.
    assert log_in(client, "anna", "password1").status_code == 200
    now[0] += 60
    assert log_in(client, " ANNA").status_code == 401

    blocked = log_in(client, "anna", "password1")
    assert (blocked.status_code, blocked.headers["Retry-After"]) == (429, str(attempts.WINDOW_SECONDS - 60))
    assert log_in(client, "nobody").status_code == 401
    assert log_in(client, "anna", "password1", "8.8.4.2").status_code == 200
    now[0] += attempts.WINDOW_SECONDS - 59
    assert log_in(client, "anna", "password1").status_code == 200


def test_many_attempts_at_once_do_not_get_through(client):
    register(client, "anna")
    with ThreadPoolExecutor(10) as pool:
        codes = list(pool.map(lambda _: log_in(client, "anna").status_code, range(30)))
    assert (codes.count(401), codes.count(429)) == (10, 20)


def test_wrong_passwords_are_limited_for_an_address_and_a_name(client, monkeypatch):
    monkeypatch.setattr(attempts, "MAX_PER_ADDRESS", 5)
    monkeypatch.setattr(attempts, "MAX_PER_NAME", 5)
    networks = ["8.8.4.1", "2a00:1450:1:2::{}"]
    for network in networks:
        codes = [log_in(client, f"user{number}", address=network.format(number)).status_code for number in range(1, 7)]
        assert codes == [401] * 5 + [429]
    codes = [log_in(client, "anna", address=f"8.8.4.{number}").status_code for number in range(10, 16)]
    assert codes == [401] * 5 + [429]
    # Docker shows many visitors under one internal address, so that one is limited only for each name.
    assert {log_in(client, f"user{number}", address="172.18.0.1").status_code for number in range(20, 40)} == {401}


def test_old_attempts_do_not_pile_up(client, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(attempts, "monotonic", lambda: now[0])
    monkeypatch.setattr(attempts, "CLEAN_UP_ABOVE", 10)
    for number in range(10):
        log_in(client, f"user{number}")
    now[0] += attempts.WINDOW_SECONDS + 1
    log_in(client, "anna")
    assert len(attempts._attempts) == 3


def test_guessing_the_current_password_is_limited(client):
    register(client, "anna")
    headers = auth(client, "anna", "password1")
    change = {"current_password": "wrong", "new_password": "password2"}
    codes = [client.post("/users/me/password", json=change, headers=headers).status_code for _ in range(11)]
    assert codes == [400] * 10 + [429]


def test_long_passwords_work_as_they_did_with_older_bcrypt(client):
    password = "zażółć gęślą jaźń " * 5
    register(client, "anna", password)
    auth(client, "anna", password)
    assert log_in(client, "anna", "zażółć").status_code == 401
    # Made by bcrypt 4.0.1, which ignored everything after 72 bytes.
    old_hash = "$2b$04$PK2z36LO8dJDnTZ9N2UGxeF2xCd7/NE5ghqQT2SRiewwFRpB0PGGq"
    assert app_auth.verify_password("a" * 100, old_hash)
    assert not app_auth.verify_password("a" * 71, old_hash)
    assert log_in(client, "anna", "a\0b").status_code == 401


@pytest.mark.parametrize("key", [None, "", "CHANGE_ME_IN_PRODUCTION", "replace-with-a-long-random-secret"])
def test_a_public_secret_key_stops_the_start(data_file, monkeypatch, key):
    monkeypatch.delenv("ALLOW_PUBLIC_SECRETS")
    monkeypatch.setenv("ADMIN_PASSWORD", "my-own-password")
    monkeypatch.delenv("SECRET_KEY", raising=False) if key is None else monkeypatch.setenv("SECRET_KEY", key)
    with pytest.raises(RuntimeError, match="Set SECRET_KEY in .env"), TestClient(app):
        pass
    assert not store.database_file().exists()

    monkeypatch.setenv("SECRET_KEY", "short but my own")
    with TestClient(app) as client:
        auth(client, "admin", "my-own-password")


def test_a_public_admin_password_stops_the_start_only_while_it_works(data_file, monkeypatch):
    with TestClient(app):
        pass
    monkeypatch.delenv("ALLOW_PUBLIC_SECRETS")
    monkeypatch.setenv("SECRET_KEY", "my-own-key")
    for password in ("admin123", "replace-with-a-strong-password"):
        monkeypatch.setenv("ADMIN_PASSWORD", password)
        with pytest.raises(RuntimeError, match="Set ADMIN_PASSWORD in .env"), TestClient(app):
            pass

    monkeypatch.setenv("ADMIN_PASSWORD", "my-own-password")
    with TestClient(app) as client:
        auth(client, "admin", "my-own-password")
        with store.transaction() as data:
            data["users"][0]["env_password_hash"] = app_auth.hash_password("admin123")
    # admin123 was replaced in the app, so it no longer matters that .env still has it.
    monkeypatch.setenv("ADMIN_PASSWORD", "admin123")
    with TestClient(app) as client:
        auth(client, "admin", "my-own-password")
