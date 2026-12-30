import sqlite3
from contextlib import closing

import pytest
from fastapi.testclient import TestClient

from app import store
from app.auth import hash_password
from app.main import app

from .conftest import auth, register

SLOT = {"start_time": "2099-01-10T00:00:00+00:00", "end_time": "2099-01-12T00:00:00+00:00"}


@pytest.fixture()
def people(client):
    """anna and bob are in "Rodzina", bob and carl in "Praca", dora in no group. Everyone has a busy date."""
    users = {name: register(client, name, in_shared_group=False) for name in ("anna", "bob", "carl", "dora")}
    headers = {name: auth(client, name, "password1") for name in users}
    groups = {}
    for owner, name, member in (("anna", "Rodzina", "bob"), ("carl", "Praca", "bob")):
        groups[name] = client.post("/groups", json={"name": f" {name} "}, headers=headers[owner]).json()
        joined = client.post("/groups/join", json={"code": groups[name]["invite_code"]}, headers=headers[member])
        assert joined.status_code == 200
    for name in users:
        assert client.post("/busy", json=SLOT, headers=headers[name]).status_code == 200
    return {"ids": {name: user["id"] for name, user in users.items()}, "headers": headers, "groups": groups}


def names(client, headers):
    """Who this person sees. All three lists must agree."""
    listed = [user["username"] for user in client.get("/users", headers=headers).json()]
    busy = sorted(slot["username"] for slot in client.get("/busy", headers=headers).json())
    common = [name for item in client.get("/busy/common", headers=headers).json() for name in item["users"]]
    assert listed == busy == common
    return listed


def test_people_see_only_those_they_share_a_group_with(client, admin_headers, people):
    headers = people["headers"]
    assert names(client, headers["anna"]) == ["anna", "bob"]
    assert names(client, headers["bob"]) == ["anna", "bob", "carl"]
    assert names(client, headers["carl"]) == ["bob", "carl"]
    assert names(client, headers["dora"]) == ["dora"]
    assert len(client.get("/busy", headers=admin_headers).json()) == 4

    groups = client.get("/groups", headers=headers["bob"]).json()
    assert [(group["name"], [user["username"] for user in group["members"]]) for group in groups] == [
        ("Rodzina", ["anna", "bob"]), ("Praca", ["bob", "carl"]),
    ]
    assert client.get("/groups", headers=headers["dora"]).json() == []
    assert len(client.get("/groups", headers=admin_headers).json()) == 2


def test_only_people_from_your_groups_can_be_invited_to_an_event(client, admin_headers, people):
    def invite(creator, *participants):
        return client.post("/proposals", json={
            "title": "Kino", **SLOT, "participant_user_ids": [people["ids"][name] for name in participants],
        }, headers=admin_headers if creator == "admin" else people["headers"][creator])

    assert invite("anna", "bob").status_code == 200
    assert invite("anna", "bob", "carl").status_code == 404
    assert invite("dora", "anna").status_code == 404
    assert invite("bob", "anna", "carl").status_code == 200
    assert invite("admin", "anna", "dora").status_code == 200
    assert len(client.get("/proposals", headers=people["headers"]["anna"]).json()) == 3


def test_leaving_a_group_hides_people_but_keeps_shared_events(client, people):
    headers, ids, rodzina = people["headers"], people["ids"], people["groups"]["Rodzina"]
    event = {"title": "Kino", **SLOT, "participant_user_ids": [ids["bob"]]}
    client.post("/proposals", json=event, headers=headers["anna"])

    url = f"/groups/{rodzina['id']}/members"
    assert client.delete(f"{url}/{ids['anna']}", headers=headers["bob"]).status_code == 403
    assert client.delete(f"{url}/{ids['anna']}", headers=headers["dora"]).status_code == 404
    assert client.delete(f"{url}/{ids['bob']}", headers=headers["bob"]).status_code == 200
    assert client.delete(f"{url}/{ids['bob']}", headers=headers["anna"]).status_code == 404

    assert names(client, headers["anna"]) == ["anna"]
    assert names(client, headers["bob"]) == ["bob", "carl"]
    assert [event["title"] for event in client.get("/proposals", headers=headers["bob"]).json()] == ["Kino"]


def test_only_the_owner_and_admins_manage_a_group(client, admin_headers, people):
    headers, rodzina = people["headers"], people["groups"]["Rodzina"]
    url = f"/groups/{rodzina['id']}"
    requests = [
        ("PUT", url, {"name": "Inna"}), ("POST", f"{url}/invite", None), ("DELETE", url, None),
    ]
    for person, status in (("bob", 403), ("carl", 404)):
        for method, path, body in requests:
            assert client.request(method, path, json=body, headers=headers[person]).status_code == status
    assert client.get("/groups", headers=headers["bob"]).json()[0]["invite_code"] is None

    member = {"user_id": people["ids"]["dora"]}
    assert client.post(f"{url}/members", json=member, headers=headers["anna"]).status_code == 403
    assert client.post(f"{url}/members", json=member, headers=admin_headers).status_code == 200
    assert names(client, headers["dora"]) == ["anna", "bob", "dora"]

    for (method, path, body), person in zip(requests, (headers["anna"], admin_headers, headers["anna"])):
        assert client.request(method, path, json=body, headers=person).status_code == 200
    assert names(client, headers["anna"]) == ["anna"]


def test_a_new_invite_link_cancels_the_old_one(client, people):
    headers, rodzina = people["headers"], people["groups"]["Rodzina"]
    assert client.post("/groups/invite", json={"code": rodzina["invite_code"]}).json() == {"name": "Rodzina"}
    renewed = client.post(f"/groups/{rodzina['id']}/invite", headers=headers["anna"]).json()
    for code in (rodzina["invite_code"], "", "żółć"):
        assert client.post("/groups/invite", json={"code": code}).status_code == 404
        assert client.post("/groups/join", json={"code": code}, headers=headers["dora"]).status_code == 404
    for _ in range(2):
        joined = client.post("/groups/join", json={"code": renewed["invite_code"]}, headers=headers["dora"])
        assert [user["username"] for user in joined.json()["members"]] == ["anna", "bob", "dora"]


def test_the_next_member_takes_over_when_the_owner_leaves_or_is_deleted(client, admin_headers, people):
    headers, ids, groups = people["headers"], people["ids"], people["groups"]
    assert client.delete(f"/users/{ids['anna']}", headers=admin_headers).status_code == 200
    assert client.delete(f"/groups/{groups['Praca']['id']}/members/{ids['carl']}", headers=headers["carl"]).status_code == 200
    owned = client.get("/groups", headers=headers["bob"]).json()
    assert [(group["name"], group["can_manage"]) for group in owned] == [("Rodzina", True), ("Praca", True)]

    client.delete(f"/groups/{groups['Praca']['id']}/members/{ids['bob']}", headers=headers["bob"])
    assert [group["name"] for group in client.get("/groups", headers=admin_headers).json()] == ["Rodzina"]


def test_an_admin_adds_a_new_person_straight_to_a_group(client, admin_headers, people):
    new = {"username": "ela", "password": "password1", "group_id": people["groups"]["Praca"]["id"]}
    assert client.post("/users", json=new, headers=admin_headers).status_code == 200
    assert client.post("/users", json={**new, "username": "filip", "group_id": 99}, headers=admin_headers).status_code == 404
    assert "ela" in [user["username"] for user in client.get("/users", headers=people["headers"]["carl"]).json()]
    assert "filip" not in str(client.get("/users", headers=admin_headers).json())


def test_an_admin_stays_hidden_in_the_member_list(client, admin_headers, people):
    code = people["groups"]["Rodzina"]["invite_code"]
    joined = client.post("/groups/join", json={"code": code}, headers=admin_headers).json()
    assert [user["username"] for user in joined["members"]] == ["admin", "anna", "bob"]
    rodzina = client.get("/groups", headers=people["headers"]["anna"]).json()[0]
    assert [user["username"] for user in rodzina["members"]] == ["anna", "bob"]


def make_version_1_database(path, usernames):
    with closing(sqlite3.connect(path)) as conn, conn:
        for statement in store.MIGRATIONS[0]:
            conn.execute(statement)
        conn.executemany(
            "INSERT INTO users (id, username, password_hash, is_admin) VALUES (?, ?, ?, ?)",
            [(user_id, name, hash_password("password1"), name == "admin") for user_id, name in usernames.items()],
        )
        conn.execute("INSERT INTO counters (name, value) VALUES ('next_user_id', 10)")
        conn.execute("INSERT INTO busy_slots VALUES (1, 4, ?, ?)", tuple(SLOT.values()))
        conn.execute("PRAGMA user_version = 1")


def test_updating_the_database_keeps_existing_people_together(data_file):
    make_version_1_database(data_file.with_name("event_planner.db"), {1: "admin", 4: "anna", 7: "bob"})
    for _ in range(2):
        with TestClient(app) as client:
            bob = auth(client, "bob", "password1")
            assert [user["username"] for user in client.get("/users", headers=bob).json()] == ["anna", "bob"]
            assert [slot["username"] for slot in client.get("/busy", headers=bob).json()] == ["anna"]
            admin = auth(client, "admin", "admin123")
            group, = client.get("/groups", headers=admin).json()
            assert (group["name"], len(group["members"]), group["owner_user_id"]) == ("Główna grupa", 3, None)
            assert len(group["invite_code"]) == 32

    with TestClient(app) as client:
        assert client.post("/groups", json={"name": "Druga"}, headers=bob).json()["id"] == 2


def test_a_new_installation_has_no_groups(client, admin_headers):
    assert client.get("/groups", headers=admin_headers).json() == []
    assert client.post("/groups", json={"name": "  "}, headers=admin_headers).status_code == 422
