from app import store

from .conftest import auth, register


def test_register_login_and_reject_duplicate_user(client):
    created = register(client, "anna")
    assert created["username"] == "anna"
    again = {"username": "anna", "password": "password1", "invite_code": "shared"}
    assert client.post("/auth/register", json=again).status_code == 409
    assert client.get("/users/me", headers=auth(client, "anna", "password1")).json()["username"] == "anna"


def test_user_visibility_and_admin_protection(client, admin_headers):
    user = register(client, "anna")
    user_headers = auth(client, "anna", "password1")
    assert [item["username"] for item in client.get("/users", headers=user_headers).json()] == ["anna"]
    assert client.delete(f"/users/{user['id']}", headers=user_headers).status_code == 403
    assert client.delete("/users/1", headers=admin_headers).status_code == 400


def test_busy_slots_enforce_ownership_and_merge_ranges(client, admin_headers):
    anna = register(client, "anna")
    bob = register(client, "bob")
    anna_headers = auth(client, "anna", "password1")
    payload = {"start_time": "2026-01-10T00:00:00+00:00", "end_time": "2026-01-12T00:00:00+00:00"}
    first = client.post("/busy", json=payload, headers=anna_headers)
    assert first.status_code == 200
    assert client.put(f"/busy/{first.json()['id']}", json={**payload, "user_id": bob["id"]}, headers=anna_headers).status_code == 403
    client.post("/busy", json={**payload, "user_id": bob["id"]}, headers=admin_headers)
    common = client.get("/busy/common", headers=anna_headers).json()
    assert common[0]["users"] == ["anna", "bob"]


def test_proposals_close_when_every_participant_votes(client, admin_headers):
    anna = register(client, "anna")
    bob = register(client, "bob")
    proposal = client.post("/proposals", json={
        "title": "Weekend", "start_time": "2099-02-10T00:00:00+00:00", "end_time": "2099-02-12T00:00:00+00:00",
        "participant_user_ids": [anna["id"], bob["id"]],
    }, headers=admin_headers).json()
    assert client.post(f"/proposals/{proposal['id']}/vote", json={"vote": "yes"}, headers=auth(client, "anna", "password1")).json()["status"] == "open"
    closed = client.post(f"/proposals/{proposal['id']}/vote", json={"vote": "no"}, headers=auth(client, "bob", "password1")).json()
    assert closed["status"] == "closed"
    assert closed["dates"][0]["results"] == {"yes_count": 1, "no_count": 1, "total_votes": 2, "yes_percent": 50.0, "no_percent": 50.0}


def test_proposal_permissions_and_admin_close(client, admin_headers):
    anna = register(client, "anna")
    proposal = client.post("/proposals", json={
        "title": "Trip", "start_time": "2099-03-10T00:00:00+00:00", "end_time": "2099-03-12T00:00:00+00:00",
        "participant_user_ids": [anna["id"]],
    }, headers=admin_headers).json()
    assert client.post(f"/proposals/{proposal['id']}/close", headers=auth(client, "anna", "password1")).status_code == 403
    assert client.post(f"/proposals/{proposal['id']}/close", headers=admin_headers).json()["status"] == "closed"


def create_trip(client, headers, *participants):
    response = client.post("/proposals", json={
        "title": "Trip", "start_time": "2099-04-10T00:00:00+00:00", "end_time": "2099-04-12T00:00:00+00:00",
        "participant_user_ids": [user["id"] for user in participants],
    }, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_admin_chooses_how_an_event_ends_regardless_of_votes(client, admin_headers):
    anna = register(client, "anna")
    bob = register(client, "bob")
    carl = register(client, "carl")
    anna_headers = auth(client, "anna", "password1")
    bob_headers = auth(client, "bob", "password1")

    for vote, outcome in (("no", "created"), ("yes", "cancelled")):
        proposal = create_trip(client, anna_headers, bob, carl)
        assert proposal["outcome"] is None
        client.post(f"/proposals/{proposal['id']}/vote", json={"vote": vote}, headers=bob_headers)
        url = f"/proposals/{proposal['id']}/close"
        assert client.post(url, json={"outcome": outcome}, headers=bob_headers).status_code == 403
        assert client.post(url, json={"outcome": "postponed"}, headers=admin_headers).status_code == 422

        ended = client.post(url, json={"outcome": outcome}, headers=admin_headers).json()
        assert (ended["status"], ended["outcome"], ended["can_close"]) == ("closed", outcome, False)
        listed = next(item for item in client.get("/proposals", headers=bob_headers).json() if item["id"] == proposal["id"])
        assert listed["outcome"] == outcome

        other = "cancelled" if outcome == "created" else "created"
        assert client.post(url, json={"outcome": outcome}, headers=admin_headers).status_code == 200
        assert client.post(url, json={"outcome": other}, headers=admin_headers).status_code == 409


def test_votes_decide_the_ending_when_admin_does_not_choose(client, admin_headers):
    anna = register(client, "anna")
    bob = register(client, "bob")
    anna_headers = auth(client, "anna", "password1")

    accepted = create_trip(client, admin_headers, anna, bob)
    client.post(f"/proposals/{accepted['id']}/vote", json={"vote": "yes"}, headers=anna_headers)
    assert client.post(f"/proposals/{accepted['id']}/close", headers=admin_headers).json()["outcome"] == "created"

    without_votes = create_trip(client, admin_headers, anna, bob)
    assert client.post(f"/proposals/{without_votes['id']}/close", headers=admin_headers).json()["outcome"] == "cancelled"


def test_events_closed_before_endings_existed_keep_their_result(client, admin_headers):
    anna = register(client, "anna")
    proposal = create_trip(client, admin_headers, anna)
    client.post(f"/proposals/{proposal['id']}/vote", json={"vote": "yes"}, headers=auth(client, "anna", "password1"))

    with store.transaction() as data:
        data["proposals"][0]["outcome"] = None
        data["proposals"][0]["chosen_date_id"] = None

    listed = client.get("/proposals", headers=admin_headers).json()[0]
    assert (listed["outcome"], listed["chosen_date_id"]) == ("created", proposal["dates"][0]["id"])
