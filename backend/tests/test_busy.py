from .conftest import auth, register

JANUARY = {"start_time": "2027-01-10T00:00:00+00:00", "end_time": "2027-01-12T00:00:00+00:00"}
FEBRUARY = {"start_time": "2027-02-10T00:00:00+00:00", "end_time": "2027-02-12T00:00:00+00:00"}
BACKWARDS = {"start_time": JANUARY["end_time"], "end_time": JANUARY["start_time"]}


def add_busy(client, headers, dates=JANUARY, **fields):
    response = client.post("/busy", json={**dates, **fields}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_people_edit_and_delete_their_own_busy_dates(client):
    register(client, "anna")
    headers = auth(client, "anna", "password1")
    slot = add_busy(client, headers)

    edited = client.put(f"/busy/{slot['id']}", json=FEBRUARY, headers=headers)
    assert edited.status_code == 200
    assert (edited.json()["username"], edited.json()["start_time"][:10]) == ("anna", "2027-02-10")
    assert [item["start_time"][:10] for item in client.get("/busy", headers=headers).json()] == ["2027-02-10"]

    assert client.delete(f"/busy/{slot['id']}", headers=headers).status_code == 200
    assert client.get("/busy", headers=headers).json() == []


def test_other_peoples_busy_dates_are_protected(client):
    register(client, "anna")
    register(client, "bob")
    anna, bob = auth(client, "anna", "password1"), auth(client, "bob", "password1")
    slot = add_busy(client, anna)

    # An API that hides the slot from bob may answer 404 instead.
    assert client.put(f"/busy/{slot['id']}", json=FEBRUARY, headers=bob).status_code in (403, 404)
    assert client.delete(f"/busy/{slot['id']}", headers=bob).status_code in (403, 404)
    assert client.get("/busy", headers=anna).json() == [slot]


def test_admins_manage_everyones_busy_dates(client, admin_headers):
    anna = register(client, "anna")
    slot = add_busy(client, admin_headers, user_id=anna["id"])
    assert slot["username"] == "anna"

    edited = client.put(f"/busy/{slot['id']}", json=FEBRUARY, headers=admin_headers).json()
    assert (edited["username"], edited["start_time"][:10]) == ("anna", "2027-02-10")
    assert client.post("/busy", json={**JANUARY, "user_id": 999}, headers=admin_headers).status_code == 404
    assert client.delete(f"/busy/{slot['id']}", headers=admin_headers).status_code == 200


def test_wrong_busy_dates_are_refused(client, admin_headers):
    slot = add_busy(client, admin_headers)
    assert client.post("/busy", json=BACKWARDS, headers=admin_headers).status_code in (400, 422)
    assert client.put(f"/busy/{slot['id']}", json=BACKWARDS, headers=admin_headers).status_code in (400, 422)
    assert client.put("/busy/999", json=JANUARY, headers=admin_headers).status_code == 404
    assert client.delete("/busy/999", headers=admin_headers).status_code == 404
    assert client.get("/busy", headers=admin_headers).json() == [slot]


def test_common_busy_dates_join_only_ranges_that_touch(client, admin_headers):
    assert client.get("/busy/common", headers=admin_headers).json() == []
    anna, bob = register(client, "anna"), register(client, "bob")
    add_busy(client, admin_headers, FEBRUARY, user_id=anna["id"])
    add_busy(client, admin_headers, JANUARY, user_id=bob["id"])
    after_january = {"start_time": JANUARY["end_time"], "end_time": "2027-01-14T00:00:00+00:00"}
    add_busy(client, admin_headers, after_january, user_id=anna["id"])

    common = client.get("/busy/common", headers=admin_headers).json()
    assert [(item["start_time"][:10], item["end_time"][:10], item["users"]) for item in common] == [
        # From midnight to midnight in Warsaw.
        ("2027-01-09", "2027-01-13", ["anna", "bob"]),
        ("2027-02-09", "2027-02-11", ["anna"]),
    ]
