import sqlite3

from fastapi.testclient import TestClient

from app import main, store
from app.google_calendar import GoogleCalendarService
from app.main import app

from .conftest import auth, create, dates, day, hours_from_now, move_time, send, vote
from .test_google_calendar import FakeCalendarApi, configure_calendar


def names(users):
    return [user["username"] for user in users]


def test_an_event_closes_on_the_date_with_the_best_votes(client, people, event):
    proposal = create(client, people["anna"], event)
    assert [date["start_time"][:10] for date in proposal["dates"]] == ["2099-06-10", "2099-06-17"]
    assert send(client, "POST", f"/proposals/{proposal['id']}/vote", people["bob"], {"vote": "yes"}).status_code == 400

    # One of two dates is not a full vote yet.
    assert names(vote(client, people["bob"], proposal, "no")["pending_voters"]) == ["bob", "carl"]
    after_bob = vote(client, people["bob"], proposal, "yes", "yes")
    assert (after_bob["status"], names(after_bob["pending_voters"])) == ("open", ["carl"])
    assert [date["my_vote"] for date in after_bob["dates"]] == ["yes", "yes"]
    assert all(date["results"] is None for date in after_bob["dates"])

    closed = vote(client, people["carl"], proposal, "no", "yes")
    assert (closed["status"], closed["outcome"], closed["pending_voters"]) == ("closed", "created", [])
    assert closed["chosen_date_id"] == proposal["dates"][1]["id"]
    assert closed["start_time"][:10] == "2099-06-17"
    assert [date["results"]["yes_count"] for date in closed["dates"]] == [1, 2]


def test_an_event_without_a_supported_date_is_cancelled(client, people, event):
    proposal = create(client, people["anna"], event)
    vote(client, people["bob"], proposal, "yes", "no")
    closed = vote(client, people["carl"], proposal, "no", "no")
    assert (closed["outcome"], closed["chosen_date_id"]) == ("cancelled", None)


def test_the_creator_ends_the_vote_and_picks_the_date(client, admin_headers, people, event):
    proposal = create(client, people["anna"], event)
    url = f"/proposals/{proposal['id']}/close"
    first, second = (date["id"] for date in proposal["dates"])
    vote(client, people["bob"], proposal, "no", "yes")

    assert send(client, "POST", url, people["bob"], {"outcome": "created"}).status_code == 403
    assert send(client, "POST", url, people["anna"], {"outcome": "created", "date_id": 999}).status_code == 404
    closed = send(client, "POST", url, people["anna"], {"outcome": "created", "date_id": first}).json()
    assert (closed["outcome"], closed["chosen_date_id"], closed["can_close"]) == ("created", first, False)
    assert send(client, "POST", url, people["anna"], {"outcome": "created", "date_id": second}).status_code == 409

    by_votes = create(client, people["anna"], event)
    vote(client, people["bob"], by_votes, "no", "yes")
    closed = send(client, "POST", f"/proposals/{by_votes['id']}/close", people["anna"], {"outcome": "created"}).json()
    assert closed["chosen_date_id"] == by_votes["dates"][1]["id"]


def test_editing_keeps_votes_on_dates_that_did_not_change(client, admin_headers, people, event):
    proposal = create(client, people["anna"], event)
    vote(client, people["bob"], proposal, "yes", "no")
    url = f"/proposals/{proposal['id']}"
    changed = {**event, "title": "Grill", "dates": dates(12, 10)}

    assert send(client, "PUT", url, people["bob"], changed).status_code == 403
    edited = send(client, "PUT", url, people["anna"], changed).json()
    assert (edited["title"], edited["status"], names(edited["pending_voters"])) == ("Grill", "open", ["bob", "carl"])
    kept, added = edited["dates"]
    assert (kept["id"], added["start_time"][:10]) == (proposal["dates"][0]["id"], "2099-06-12")
    assert added["id"] not in [date["id"] for date in proposal["dates"]]
    seen_by_bob = send(client, "GET", "/proposals", people["bob"]).json()[0]
    assert [date["my_vote"] for date in seen_by_bob["dates"]] == ["yes", None]

    # Without Carl and the new date, everyone has voted.
    closed = client.put(url, json={**event, "dates": dates(10), "participant_user_ids": [people["bob"]["id"]]}, headers=admin_headers)
    assert (closed.json()["status"], closed.json()["outcome"]) == ("closed", "created")
    assert send(client, "PUT", url, people["anna"], event).status_code == 409


def test_editing_checks_participants(client, admin_headers, people, event):
    proposal = create(client, people["anna"], event)
    url = f"/proposals/{proposal['id']}"
    admin_id = client.get("/users/me", headers=admin_headers).json()["id"]
    for participants, status in (([], 400), ([people["anna"]["id"]], 400), ([999], 404), ([admin_id, people["bob"]["id"]], 200)):
        response = client.put(url, json={**event, "participant_user_ids": participants}, headers=admin_headers)
        assert response.status_code == status, response.text
    assert names(response.json()["participants"]) == ["admin", "bob"]


def test_dates_and_deadline_must_leave_time_to_vote(client, people, event):
    past = {"start_time": "2020-01-10T00:00:00+00:00", "end_time": "2020-01-11T00:00:00+00:00"}
    today = {"start_time": hours_from_now(-5), "end_time": hours_from_now(5)}
    for change, status in (
        ({"dates": []}, 422),
        ({"dates": [{"start_time": "2099-06-10T00:00:00", "end_time": "2099-06-11T00:00:00"}]}, 422),
        ({"dates": [{"start_time": day(11), "end_time": day(10)}]}, 400),
        ({"dates": [past, *dates(10)]}, 400),
        ({"vote_deadline": hours_from_now(-1)}, 400),
        ({"vote_deadline": day(12)}, 400),
        ({"vote_deadline": day(9)}, 200),
        ({"dates": [{"start_time": "2099-06-10", "end_time": "2099-06-11"}], "is_all_day": False}, 400),
        ({"dates": [today], "is_all_day": False}, 200),
    ):
        response = send(client, "POST", "/proposals", people["anna"], {**event, **change})
        assert response.status_code == status, (change, response.text)
    assert response.json()["voting_ends_at"] == response.json()["end_time"]
    assert len(send(client, "GET", "/proposals", people["anna"]).json()) == 2


def test_the_same_date_is_kept_once(client, people, event):
    in_another_zone = {"start_time": "2099-06-10T02:00:00+02:00", "end_time": "2099-06-11T02:00:00+02:00"}
    assert len(create(client, people["anna"], {**event, "dates": [*dates(10), in_another_zone]})["dates"]) == 1


def test_a_date_keeps_its_votes_when_the_event_gets_hours(client, people, event):
    proposal = create(client, people["anna"], {**event, "dates": dates(10)})
    vote(client, people["bob"], proposal, "yes")
    whole_day = {"start_time": "2099-06-10T00:00:00+02:00", "end_time": "2099-06-11T00:00:00+02:00"}
    change = {**event, "dates": [whole_day], "is_all_day": False}
    timed = send(client, "PUT", f"/proposals/{proposal['id']}", people["anna"], change).json()
    assert (timed["dates"][0]["id"], timed["dates"][0]["start_time"]) == (proposal["dates"][0]["id"], whole_day["start_time"])
    assert names(timed["pending_voters"]) == ["carl"]


def test_votes_decide_when_the_deadline_passes(client, people, event):
    proposal = create(client, people["anna"], {**event, "vote_deadline": day(9)})
    assert proposal["voting_ends_at"][:10] == "2099-06-09"
    other = create(client, people["anna"], event)
    vote(client, people["bob"], proposal, "no", "yes")

    main.end_votes_after_deadline()
    assert {item["status"] for item in send(client, "GET", "/proposals", people["anna"]).json()} == {"open"}

    move_time(proposal["id"], vote_deadline=hours_from_now(-0.01))
    late = send(client, "POST", f"/proposals/{proposal['id']}/vote", people["carl"], {"date_id": proposal["dates"][0]["id"], "vote": "yes"})
    assert late.status_code == 400
    main.end_votes_after_deadline()

    still_open, closed = send(client, "GET", "/proposals", people["anna"]).json()
    assert (still_open["id"], still_open["status"]) == (other["id"], "open")
    assert (closed["outcome"], closed["chosen_date_id"]) == ("created", proposal["dates"][1]["id"])
    assert names(closed["pending_voters"]) == ["carl"]


def test_votes_without_a_deadline_end_when_the_first_date_starts(client, people, event):
    proposal = create(client, people["anna"], {**event, "dates": dates(10)})
    # Midnight in Warsaw.
    assert (proposal["start_time"], proposal["voting_ends_at"]) == ("2099-06-10", "2099-06-09T22:00:00Z")
    # Older versions could save times without a zone.
    move_time(proposal["id"], created_at="2020-01-01T00:00:00", start_time="2020-02-01T00:00:00", end_time="2020-02-02T00:00:00")
    main.end_votes_after_deadline()
    closed = send(client, "GET", "/proposals", people["bob"]).json()[0]
    assert (closed["status"], closed["outcome"]) == ("closed", "cancelled")
    # The event is long over, so nobody hears about it now.
    assert not any("Odwołane" in item["title"] for item in send(client, "GET", "/notifications", people["bob"]).json())


def test_deleting_the_last_missing_voter_closes_the_vote(client, admin_headers, people, event):
    proposal = create(client, people["anna"], event)
    vote(client, people["bob"], proposal, "yes", "no")
    client.delete(f"/users/{people['carl']['id']}", headers=admin_headers)
    closed = send(client, "GET", "/proposals", people["bob"]).json()[0]
    assert (closed["outcome"], closed["chosen_date_id"]) == ("created", proposal["dates"][0]["id"])


def test_google_calendar_shows_every_open_date_and_then_the_chosen_one(client, people, event, monkeypatch):
    configure_calendar(monkeypatch)
    service, api = GoogleCalendarService(), FakeCalendarApi()
    monkeypatch.setattr(service, "_calendar_api", lambda user: api)
    monkeypatch.setattr(main, "google_calendar", service)
    with store.transaction() as data:
        for user in data["users"]:
            if user["username"] in ("bob", "carl"):
                user["google_calendar"] = {"refresh_token": "encrypted", "event_links": {}}

    def links(name):
        user = next(user for user in store.load_data()["users"] if user["username"] == name)
        return {key: link["state"] for key, link in user["google_calendar"]["event_links"].items()}

    proposal = create(client, people["anna"], event)
    first, second = (str(date["id"]) for date in proposal["dates"])
    assert links("bob") == links("carl") == {first: "pending", second: "pending"}

    # The second date moves and Carl is removed.
    changed = {**event, "dates": dates(10, 20), "participant_user_ids": [people["bob"]["id"]]}
    edited = send(client, "PUT", f"/proposals/{proposal['id']}", people["anna"], changed).json()
    moved = str(edited["dates"][1]["id"])
    assert (links("bob"), links("carl")) == ({first: "pending", moved: "pending"}, {})
    assert len(api.events_api.deleted) == 3

    vote(client, people["bob"], edited, "no", "yes")
    assert links("bob") == {moved: "confirmed"}
    assert len(api.events_api.deleted) == 4


def test_update_from_the_database_with_one_date_per_event(data_file):
    with sqlite3.connect(data_file.with_name("event_planner.db")) as conn:
        for statement in store.MIGRATIONS[0]:
            conn.execute(statement)
        conn.executemany("INSERT INTO users VALUES (?, ?, 'hash', 0, NULL, NULL)", [(2, "anna"), (3, "bob"), (4, "carl")])
        conn.execute("INSERT INTO google_calendars VALUES (3, 'encrypted', NULL, NULL, NULL)")
        conn.executemany("INSERT INTO google_event_links VALUES (3, ?, ?, 'pending')", [(5, "google-5"), (4, "google-4")])
        conn.executemany("INSERT INTO proposals VALUES (?, 2, ?, ?, ?, ?, ?, ?, ?, ?)", [
            (5, "Kajaki", day(10, 12), day(10, 15), 0, "open", None, "2026-01-01T00:00:00+00:00", None),
            (7, "Kino", day(11), day(12), 1, "closed", None, "2026-01-01T00:00:00+00:00", "2026-01-02T00:00:00+00:00"),
            (8, "Góry", day(13), day(15), 1, "closed", "cancelled", "2026-01-01T00:00:00+00:00", "2026-01-02T00:00:00+00:00"),
        ])
        conn.executemany("INSERT INTO proposal_participants VALUES (?, ?, ?)", [(5, 4, 0), (5, 3, 1), (7, 3, 0), (8, 3, 0)])
        conn.executemany("INSERT INTO proposal_votes VALUES (?, ?, ?)", [(5, 3, "no"), (7, 3, "yes"), (8, 3, "yes")])
        conn.executemany("INSERT INTO counters VALUES (?, ?)", [("next_user_id", 5), ("next_proposal_id", 9)])
        conn.execute("PRAGMA user_version = 1")
    conn.close()

    with TestClient(app) as client:
        admin = auth(client, "admin", "admin123")
        kajaki, kino, gory = client.get("/proposals", headers=admin).json()
        data = store.load_data()
        new = client.post("/proposals", json={"title": "Nowe", "dates": dates(1), "participant_user_ids": [3]}, headers=admin).json()

    assert (kajaki["title"], kajaki["start_time"], kajaki["is_all_day"]) == ("Kajaki", "2099-06-10T12:00:00Z", False)
    assert (names(kajaki["participants"]), names(kajaki["pending_voters"])) == (["carl", "bob"], ["carl"])
    assert (kino["outcome"], kino["chosen_date_id"], kino["dates"][0]["results"]["yes_count"]) == ("created", 7, 1)
    assert (gory["outcome"], gory["chosen_date_id"]) == ("cancelled", None)
    assert data["proposals"][0]["votes"] == [{"user_id": 3, "date_id": 5, "vote": "no"}]
    assert next(user for user in data["users"] if user["id"] == 3)["google_calendar"]["event_links"].keys() == {"4", "5"}
    assert (new["id"], new["dates"][0]["id"]) == (9, 9)
