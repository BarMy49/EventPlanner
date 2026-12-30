"""Tells people about new events and results: under the bell in the app, and through their browsers.

notify() only stores a notification, inside the transaction that caused it. The background job
(background.py) then sends it to the browsers of people who turned that on.
"""
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends

from .auth import get_current_user
from .config import DEFAULT_EVENT_TIME_ZONE, event_time_zone_name
from .helpers import chosen_date, find_user_by_id, now_iso, voting_ends_at
from .schemas import NotificationOut
from .store import parse_time, transaction

KEPT_PER_USER = 50

router = APIRouter(prefix="/notifications")


@router.get("", response_model=list[NotificationOut])
def list_notifications(current_user: dict = Depends(get_current_user)):
    return list(reversed(current_user.get("notifications", [])))


@router.post("/read", response_model=list[NotificationOut])
def mark_notifications_read(current_user: dict = Depends(get_current_user)):
    with transaction() as store:
        user = find_user_by_id(store, current_user["id"])
        for notification in user.get("notifications", []):
            notification["is_read"] = True
    return list_notifications(user)


def notify(store: dict, user_ids: set[int], title: str, body: str, proposal_id: int | None = None) -> None:
    for user in store["users"]:
        if user["id"] not in user_ids:
            continue
        notifications = user.setdefault("notifications", [])
        notifications.append({
            "id": store["next_notification_id"],
            "proposal_id": proposal_id,
            "title": title,
            "body": body,
            "created_at": now_iso(),
            "is_read": False,
            "is_pushed": False,
        })
        store["next_notification_id"] += 1
        del notifications[:-KEPT_PER_USER]


def notify_about_vote(store: dict, proposal: dict, user_ids: set[int], author: dict) -> None:
    notify(
        store,
        user_ids,
        f"Nowe głosowanie: {proposal['title']}",
        f"Autor: {author['username']}. Głosowanie trwa do {_format_time(voting_ends_at(proposal))}.",
        proposal["id"],
    )


def notify_about_new_dates(store: dict, proposal: dict, user_ids: set[int]) -> None:
    notify(
        store,
        user_ids,
        f"Nowe terminy: {proposal['title']}",
        f"Zagłosuj na nowe terminy do {_format_time(voting_ends_at(proposal))}.",
        proposal["id"],
    )


def notify_about_result(store: dict, proposal: dict, closed_by: int | None = None) -> None:
    """Tells everyone in the event how it ended, except the person who ended it."""
    user_ids = {proposal["creator_user_id"], *proposal["participant_user_ids"]} - {closed_by}
    date = chosen_date(proposal)
    if date:
        title, body = "Utworzone", f"Termin: {_format_date_range(date, proposal['is_all_day'])}."
    else:
        title, body = "Odwołane", "Wydarzenie się nie odbędzie."
    notify(store, user_ids, f"{title}: {proposal['title']}", body, proposal["id"])


def drop_notifications_of_deleted_proposals(store: dict) -> None:
    proposal_ids = {proposal["id"] for proposal in store["proposals"]}
    for user in store["users"]:
        if "notifications" in user:
            user["notifications"] = [
                item for item in user["notifications"] if item["proposal_id"] is None or item["proposal_id"] in proposal_ids
            ]


def _local(time: datetime) -> datetime:
    try:
        return time.astimezone(ZoneInfo(event_time_zone_name()))
    except (KeyError, ValueError, OSError):
        return time.astimezone(ZoneInfo(DEFAULT_EVENT_TIME_ZONE))


def _format_day(time: datetime) -> str:
    return time.strftime("%d.%m.%Y")


def _format_time(time: datetime) -> str:
    return _local(time).strftime("%d.%m.%Y, %H:%M")


def _format_date_range(date: dict, is_all_day: bool) -> str:
    start, end = _local(parse_time(date["start_time"])), _local(parse_time(date["end_time"]))
    if is_all_day:
        # An all-day event ends at midnight after its last day.
        first_day, last_day = _format_day(start), _format_day(end - timedelta(microseconds=1))
        return first_day if first_day == last_day else f"{first_day} - {last_day}"
    if start.date() == end.date():
        return f"{_format_time(start)} - {end:%H:%M}"
    return f"{_format_time(start)} - {_format_time(end)}"
