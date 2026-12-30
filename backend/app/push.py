"""Web Push: notifications that browsers show even when the app is not open.

It needs no account anywhere. The app signs its messages with its own key, which it creates on the
first start and keeps in the database. Losing the key would silently end all subscriptions.
"""
import base64
import json
import logging
from urllib.parse import urlsplit

import requests
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from fastapi import APIRouter, Depends, HTTPException
from py_vapid import Vapid
from pywebpush import WebPushException, webpush

from .auth import get_current_user
from .config import push_contact
from .helpers import find_user_by_id
from .schemas import PushKeyOut, PushSubscriptionIn, PushSubscriptionRemove
from .store import load_data, transaction

KEY_SETTING = "push_private_key"
SUBSCRIPTIONS_PER_USER = 10
TIMEOUT_SECONDS = 10
# How long the push service keeps a message for a device that is off.
KEEP_FOR_SECONDS = 3 * 24 * 60 * 60

# The server sends requests to the address that a browser gives it. Accepting only the services
# that browsers use keeps people from pointing it at anything else.
PUSH_SERVICES = (
    "fcm.googleapis.com",  # Chrome, Edge on Android, Opera, Samsung Internet
    "google.com",
    "push.services.mozilla.com",  # Firefox
    "push.apple.com",  # Safari
    "notify.windows.com",  # Edge on Windows
)

logger = logging.getLogger("uvicorn.error")
router = APIRouter(prefix="/push")


@router.get("/key", response_model=PushKeyOut)
def get_push_key(current_user: dict = Depends(get_current_user)):
    public_key = _load_key(load_data()).public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    return PushKeyOut(public_key=base64.urlsafe_b64encode(public_key).rstrip(b"=").decode())


@router.post("/subscriptions")
def add_push_subscription(data: PushSubscriptionIn, current_user: dict = Depends(get_current_user)):
    if not _is_push_service(data.endpoint):
        raise HTTPException(status_code=400, detail="Unknown push service")
    if _decoded_length(data.keys.p256dh) != 65 or _decoded_length(data.keys.auth) != 16:
        raise HTTPException(status_code=400, detail="Invalid push subscription keys")

    with transaction() as store:
        # Someone else may have used this browser before.
        _remove_subscriptions(store, {data.endpoint})
        subscriptions = find_user_by_id(store, current_user["id"]).setdefault("push_subscriptions", [])
        subscriptions.append({"endpoint": data.endpoint, "p256dh": data.keys.p256dh, "auth": data.keys.auth})
        del subscriptions[:-SUBSCRIPTIONS_PER_USER]
    return {"subscribed": True}


@router.post("/subscriptions/remove")
def remove_push_subscription(data: PushSubscriptionRemove, current_user: dict = Depends(get_current_user)):
    with transaction() as store:
        user = find_user_by_id(store, current_user["id"])
        _remove_subscriptions({"users": [user]}, {data.endpoint})
    return {"subscribed": False}


def ensure_push_key() -> None:
    with transaction() as store:
        if KEY_SETTING not in store["settings"]:
            key = Vapid()
            key.generate_keys()
            store["settings"][KEY_SETTING] = key.private_pem().decode()


def send_pending_pushes() -> None:
    """Sends each new notification once. A failed one is not repeated, as it still shows in the app."""
    if not _pending(load_data()):
        return

    messages = []
    with transaction() as store:
        key = _load_key(store)
        for user, notification in _pending(store):
            notification["is_pushed"] = True
            messages.extend((subscription, dict(notification)) for subscription in user.get("push_subscriptions", []))

    expired = {subscription["endpoint"] for subscription, message in messages if not _send(key, subscription, message)}
    if expired:
        with transaction() as store:
            _remove_subscriptions(store, expired)


def _pending(store: dict) -> list[tuple[dict, dict]]:
    return [
        (user, notification)
        for user in store["users"]
        for notification in user.get("notifications", [])
        if not notification["is_pushed"]
    ]


def _send(key: Vapid, subscription: dict, notification: dict) -> bool:
    """Returns False if the browser has cancelled the subscription."""
    session = requests.Session()
    session.max_redirects = 0
    try:
        webpush(
            {"endpoint": subscription["endpoint"], "keys": {name: subscription[name] for name in ("p256dh", "auth")}},
            json.dumps({name: notification[name] for name in ("id", "proposal_id", "title", "body")}),
            vapid_private_key=key,
            vapid_claims={"sub": push_contact()},
            ttl=KEEP_FOR_SECONDS,
            timeout=TIMEOUT_SECONDS,
            requests_session=session,
        )
    except WebPushException as exc:
        if exc.status_code in (404, 410):
            return False
        logger.warning("Push service refused a notification: %s", exc)
    except (requests.RequestException, ValueError) as exc:
        logger.warning("Could not send a notification: %s", exc)
    finally:
        session.close()
    return True


def _remove_subscriptions(store: dict, endpoints: set[str]) -> None:
    for user in store["users"]:
        if "push_subscriptions" in user:
            user["push_subscriptions"] = [
                item for item in user["push_subscriptions"] if item["endpoint"] not in endpoints
            ]


def _load_key(store: dict) -> Vapid:
    return Vapid.from_pem(store["settings"][KEY_SETTING].encode())


def _is_push_service(endpoint: str) -> bool:
    try:
        url = urlsplit(endpoint)
        is_default_port = url.port in (None, 443)
    except ValueError:
        return False
    host = url.hostname or ""
    is_known = any(host == service or host.endswith(f".{service}") for service in PUSH_SERVICES)
    return url.scheme == "https" and is_default_port and not url.username and is_known


def _decoded_length(value: str) -> int:
    try:
        return len(base64.urlsafe_b64decode(value + "=" * (-len(value) % 4)))
    except ValueError:
        return 0
