import pytest

from .conftest import auth, register


def test_admins_create_edit_and_delete_users(client, admin_headers):
    created = client.post("/users", json={"username": " anna ", "password": "password1"}, headers=admin_headers).json()
    assert (created["username"], created["is_admin"]) == ("anna", False)
    url = f"/users/{created['id']}"

    edited = client.put(url, json={"username": "ania", "password": "password2", "is_admin": True}, headers=admin_headers)
    assert (edited.json()["username"], edited.json()["is_admin"]) == ("ania", True)
    assert client.get("/users/me", headers=auth(client, "ania", "password2")).json()["is_admin"] is True
    assert client.put(url, json={"is_admin": False}, headers=admin_headers).json()["is_admin"] is False

    headers = auth(client, "ania", "password2")
    assert client.delete(url, headers=admin_headers).status_code == 200
    assert client.get("/users/me", headers=headers).status_code == 401
    assert client.post("/auth/login", data={"username": "ania", "password": "password2"}).status_code == 401


def test_taken_and_invalid_names_are_refused(client, admin_headers):
    anna = register(client, "anna")
    register(client, "bob")
    assert client.post("/users", json={"username": "bob", "password": "password1"}, headers=admin_headers).status_code == 409
    assert client.put(f"/users/{anna['id']}", json={"username": "bob"}, headers=admin_headers).status_code == 409
    assert client.put(f"/users/{anna['id']}", json={"username": "    "}, headers=admin_headers).status_code in (400, 422)
    assert client.post("/users", json={"username": "    ", "password": "password1"}, headers=admin_headers).status_code in (400, 422)
    assert client.post("/users", json={"username": "carl", "password": "short"}, headers=admin_headers).status_code == 422
    assert sorted(user["username"] for user in client.get("/users", headers=admin_headers).json()) == ["admin", "anna", "bob"]


def test_admins_cannot_lock_themselves_out(client, admin_headers):
    me = client.get("/users/me", headers=admin_headers).json()
    url = f"/users/{me['id']}"
    for change in ({"username": "boss"}, {"is_admin": False}):
        assert client.put(url, json=change, headers=admin_headers).status_code == 400
    assert client.delete(url, headers=admin_headers).status_code == 400
    assert client.get("/users/me", headers=admin_headers).json() == me


def test_only_admins_manage_users(client, admin_headers):
    anna = register(client, "anna")
    headers = auth(client, "anna", "password1")
    assert client.post("/users", json={"username": "carl", "password": "password1"}, headers=headers).status_code == 403
    assert client.put(f"/users/{anna['id']}", json={"is_admin": True}, headers=headers).status_code == 403
    assert client.delete(f"/users/{anna['id']}", headers=headers).status_code == 403
    assert client.put("/users/999", json={"username": "nobody"}, headers=admin_headers).status_code == 404
    assert client.delete("/users/999", headers=admin_headers).status_code == 404


@pytest.mark.parametrize("headers", [{}, {"Authorization": "Bearer not-a-token"}])
def test_every_list_needs_a_login(client, headers):
    for url in ("/users", "/users/me", "/busy", "/busy/common", "/proposals", "/integrations/google-calendar/status"):
        assert client.get(url, headers=headers).status_code == 401, url
