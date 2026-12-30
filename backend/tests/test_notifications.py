import base64
import json
import os
from types import SimpleNamespace

import http_ece
import pytest
import requests
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from py_vapid import Vapid

from app import main, push, store
from app.notifications import notify

from .conftest import create, dates, hours_from_now, move_time, send, vote


def titles(client, person):
    return [item["title"] for item in send(client, "GET", "/notifications", person).json()]


def encode(value):
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode()


class Browser:
    """The browser's side of a push subscription."""

    def __init__(self, endpoint):
        self.endpoint = endpoint
        self.key, self.secret = ec.generate_private_key(ec.SECP256R1()), os.urandom(16)

    def subscription(self):
        public = self.key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
        return {"endpoint": self.endpoint, "keys": {"p256dh": encode(public), "auth": encode(self.secret)}}

    def read(self, body):
        return json.loads(http_ece.decrypt(body, private_key=self.key, auth_secret=self.secret, version="aes128gcm"))


@pytest.fixture()
def push_service(monkeypatch):
    """Stands in for the push services. Put an endpoint in `gone` to end its subscription."""
    service = SimpleNamespace(requests=[], gone=set(), offline=False)

    def post(self, url, data, headers, timeout):
        if service.offline:
            raise requests.ConnectionError("offline")
        service.requests.append((url, data, headers))
        code = 410 if url in service.gone else 201
        return SimpleNamespace(status_code=code, reason="", text="", headers={})

    monkeypatch.setattr(requests.Session, "post", post)
    return service


def test_people_hear_about_events_votes_and_results(client, people, event):
    anna, bob, carl = people["anna"], people["bob"], people["carl"]
    proposal = create(client, anna, {**event, "participant_user_ids": [bob["id"]], "vote_deadline": "2099-06-08T16:00:00+00:00"})
    first = send(client, "GET", "/notifications", bob).json()[0]
    assert (first["title"], first["proposal_id"], first["is_read"]) == ("Nowe głosowanie: Ognisko", proposal["id"], False)
    assert first["body"] == "Autor: anna. Głosowanie trwa do 08.06.2099, 18:00."
    assert titles(client, anna) == titles(client, carl) == []

    send(client, "PUT", f"/proposals/{proposal['id']}", anna, {**event, "title": "Grill", "dates": dates(10, 17)})
    assert (titles(client, bob), titles(client, carl)) == (["Nowe głosowanie: Ognisko"], ["Nowe głosowanie: Grill"])
    edited = send(client, "PUT", f"/proposals/{proposal['id']}", anna, {**event, "dates": dates(10, 18)}).json()
    assert titles(client, bob)[0] == titles(client, carl)[0] == "Nowe terminy: Ognisko"

    vote(client, bob, edited, "no", "yes")
    vote(client, carl, edited, "no", "yes")
    assert titles(client, anna) == ["Utworzone: Ognisko"]
    assert titles(client, bob)[0] == "Utworzone: Ognisko"
    assert titles(client, carl)[0] == "Nowe terminy: Ognisko", "Carl cast the last vote and saw the result"

    assert all(item["is_read"] for item in send(client, "POST", "/notifications/read", bob).json())
    assert not any(item["is_read"] for item in send(client, "GET", "/notifications", carl).json())

    send(client, "DELETE", f"/proposals/{proposal['id']}", anna)
    assert titles(client, anna) == titles(client, bob) == []


def test_everyone_hears_when_a_deadline_ends_the_vote(client, people, event):
    proposal = create(client, people["anna"], {**event, "is_all_day": False, "dates": [
        {"start_time": "2099-06-10T16:00:00+00:00", "end_time": "2099-06-10T18:30:00+00:00"},
    ]})
    vote(client, people["bob"], proposal, "yes")
    move_time(proposal["id"], vote_deadline=hours_from_now(-1))
    main.end_votes_after_deadline()
    main.end_votes_after_deadline()
    for person in people.values():
        latest = send(client, "GET", "/notifications", person).json()[0]
        assert (latest["title"], latest["body"]) == ("Utworzone: Ognisko", "Termin: 10.06.2099, 18:00 - 20:30.")
    assert titles(client, people["bob"]).count("Utworzone: Ognisko") == 1


def test_old_notifications_make_room_for_new_ones(client, admin_headers):
    with store.transaction() as data:
        for number in range(55):
            notify(data, {1}, f"Test {number}", "")
    listed = client.get("/notifications", headers=admin_headers).json()
    assert (len(listed), listed[0]["title"], listed[-1]["title"]) == (50, "Test 54", "Test 5")


def test_browsers_get_an_encrypted_and_signed_push(client, people, event, push_service):
    bob, phone, laptop = people["bob"], Browser("https://web.push.apple.com/phone"), Browser("https://fcm.googleapis.com/laptop")
    public_key = send(client, "GET", "/push/key", bob).json()["public_key"]
    for browser in (phone, laptop):
        assert send(client, "POST", "/push/subscriptions", bob, browser.subscription()).status_code == 200

    proposal = create(client, people["anna"], event)
    push.send_pending_pushes()
    push.send_pending_pushes()
    assert [url for url, _, _ in push_service.requests] == [phone.endpoint, laptop.endpoint]
    _, body, headers = push_service.requests[0]
    message = phone.read(body)
    assert (message["title"], message["proposal_id"]) == ("Nowe głosowanie: Ognisko", proposal["id"])
    assert headers["authorization"].endswith(f"k={public_key}")
    assert Vapid.verify(headers["authorization"])

    # The phone cancelled its subscription, and the laptop is out of reach for a while.
    push_service.gone.add(phone.endpoint)
    create(client, people["anna"], event)
    push.send_pending_pushes()
    push_service.requests.clear()
    push_service.offline = True
    create(client, people["anna"], event)
    push.send_pending_pushes()
    push_service.offline = False
    create(client, people["anna"], event)
    push.send_pending_pushes()
    assert [url for url, _, _ in push_service.requests] == [laptop.endpoint]


def test_a_browser_belongs_to_the_last_person_who_turned_it_on(client, people, event, push_service):
    browser = Browser("https://updates.push.services.mozilla.com/wpush/v2/abc")
    for name in ("carl", "bob"):
        send(client, "POST", "/push/subscriptions", people[name], browser.subscription())
    create(client, people["anna"], event)
    push.send_pending_pushes()
    assert len(push_service.requests) == 1

    send(client, "POST", "/push/subscriptions/remove", people["bob"], {"endpoint": browser.endpoint})
    create(client, people["anna"], event)
    push.send_pending_pushes()
    assert len(push_service.requests) == 1


def test_only_push_services_are_accepted(client, admin_headers):
    good = Browser("https://fcm.googleapis.com/fcm/send/abc").subscription()
    for endpoint in (
        "http://fcm.googleapis.com/abc", "https://backend:8000/", "https://fcm.googleapis.com.evil.test/",
        "https://fcm.googleapis.com:8000/", "https://fcm.googleapis.com@evil.test/", "https://evilgoogle.com/", "https://[", "",
    ):
        response = client.post("/push/subscriptions", json={**good, "endpoint": endpoint}, headers=admin_headers)
        assert response.status_code == 400, endpoint
    bad_keys = {**good, "keys": {"p256dh": "abc", "auth": "ż"}}
    assert client.post("/push/subscriptions", json=bad_keys, headers=admin_headers).status_code == 400
    assert client.post("/push/subscriptions", json=good, headers=admin_headers).status_code == 200


def test_the_push_key_survives_a_restart(client, admin_headers):
    key = client.get("/push/key", headers=admin_headers).json()
    push.ensure_push_key()
    assert client.get("/push/key", headers=admin_headers).json() == key


def test_a_deleted_person_leaves_nothing_behind(client, admin_headers, people, event):
    create(client, people["anna"], event)
    send(client, "POST", "/push/subscriptions", people["bob"], Browser("https://web.push.apple.com/x").subscription())
    assert client.delete(f"/users/{people['bob']['id']}", headers=admin_headers).status_code == 200
    assert client.delete(f"/users/{people['anna']['id']}", headers=admin_headers).status_code == 200
    data = store.load_data()
    assert data["proposals"] == []
    assert not any(user.get("notifications") or user.get("push_subscriptions") for user in data["users"])
