from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app import password_routes, store
from app.main import app

from .conftest import auth, register


def me(client, headers):
    return client.get("/users/me", headers=headers).status_code


def bearer(response):
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_changing_your_password_logs_out_other_devices(client):
    register(client, "anna")
    laptop, phone = auth(client, "anna", "password1"), auth(client, "anna", "password1")

    wrong = client.post("/users/me/password", json={"current_password": "nope", "new_password": "password2"}, headers=laptop)
    assert wrong.status_code == 400
    short = client.post("/users/me/password", json={"current_password": "password1", "new_password": "x"}, headers=laptop)
    assert short.status_code == 422
    assert me(client, phone) == 200

    changed = client.post("/users/me/password", json={"current_password": "password1", "new_password": "password2"}, headers=laptop)
    assert me(client, bearer(changed)) == 200
    assert me(client, laptop) == me(client, phone) == 401
    assert client.post("/auth/login", data={"username": "anna", "password": "password1"}).status_code == 401
    auth(client, "anna", "password2")


def test_a_reset_link_works_once(client, admin_headers):
    anna = register(client, "anna")
    old_login = auth(client, "anna", "password1")
    assert client.post(f"/users/{anna['id']}/password-reset", headers=old_login).status_code == 403

    replaced = client.post(f"/users/{anna['id']}/password-reset", headers=admin_headers).json()["token"]
    token = client.post(f"/users/{anna['id']}/password-reset", headers=admin_headers).json()["token"]
    assert token not in str(store.load_data())
    assert client.post("/auth/password-reset/check", json={"token": replaced}).status_code == 400
    assert client.post("/auth/password-reset/check", json={"token": token}).json() == {"username": "anna"}
    assert me(client, old_login) == 200

    reset = client.post("/auth/password-reset", json={"token": token, "new_password": "password2"})
    assert me(client, bearer(reset)) == 200
    assert me(client, old_login) == 401
    auth(client, "anna", "password2")
    assert client.post("/auth/password-reset", json={"token": token, "new_password": "password3"}).status_code == 400


def test_a_reset_link_expires_and_is_cancelled_by_a_password_change(client, admin_headers, monkeypatch):
    anna = register(client, "anna")
    url = f"/users/{anna['id']}/password-reset"

    with monkeypatch.context() as patch:
        patch.setattr(password_routes, "RESET_LINK_LIFETIME", timedelta(seconds=-1))
        expired = client.post(url, headers=admin_headers).json()
    assert datetime.fromisoformat(expired["expires_at"]) < datetime.now(timezone.utc)
    unused = client.post(url, headers=admin_headers).json()
    client.put(f"/users/{anna['id']}", json={"password": "password2"}, headers=admin_headers)

    for link in (expired, unused, {"token": "żółć"}):
        response = client.post("/auth/password-reset", json={"token": link["token"], "new_password": "password3"})
        assert response.status_code == 400
    auth(client, "anna", "password2")


def test_a_login_does_not_carry_over_to_a_new_account_with_the_same_name(client, admin_headers):
    anna = register(client, "anna")
    old_login = auth(client, "anna", "password1")
    client.delete(f"/users/{anna['id']}", headers=admin_headers)
    register(client, "anna")
    assert me(client, old_login) == 401


def test_a_restart_keeps_the_admin_password_until_env_changes(data_file, monkeypatch):
    with TestClient(app) as client:
        change = {"current_password": "admin123", "new_password": "changed-in-app"}
        assert client.post("/users/me/password", json=change, headers=auth(client, "admin", "admin123")).status_code == 200
    with TestClient(app) as client:
        login = auth(client, "admin", "changed-in-app")
    with TestClient(app) as client:
        assert me(client, login) == 200

    monkeypatch.setenv("ADMIN_PASSWORD", "changed-in-env")
    with TestClient(app) as client:
        auth(client, "admin", "changed-in-env")
        assert me(client, login) == 401
