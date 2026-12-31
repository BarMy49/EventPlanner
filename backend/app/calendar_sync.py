"""Runs Google Calendar calls outside database transactions and saves their results.

Google can take seconds to answer, so nothing here holds the database while waiting. Everything
that changes a user's "google_calendar" record holds that user's calendar lock instead, which
keeps two syncs from creating the same event twice. The locks work within one server process.
"""
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from threading import Lock

from fastapi import HTTPException

from .google_calendar import GoogleCalendarService
from .helpers import find_user_by_id, now_iso
from .store import load_data, transaction

# Raise this when the contents of calendar entries change, so that existing ones are rewritten once.
ENTRIES_VERSION = "3"
ENTRIES_SETTING = "calendar_entries_version"

_locks: dict[int, Lock] = {}


def calendar_lock(user_id: int) -> Lock:
    """Take this lock before a transaction, never inside one."""
    return _locks.setdefault(user_id, Lock())


@contextmanager
def user_calendar(user_id: int) -> Iterator[tuple[dict, dict]]:
    """Yields a user and all data, then saves only that user's "google_calendar" record."""
    with calendar_lock(user_id):
        snapshot = load_data()
        user = find_user_by_id(snapshot, user_id)
        yield user, snapshot
        with transaction() as store:
            saved_user = find_user_by_id(store, user_id)
            saved_user.pop("google_calendar", None)
            if "google_calendar" in user:
                saved_user["google_calendar"] = user["google_calendar"]


def sync_proposal(service: GoogleCalendarService, proposal_id: int) -> None:
    def update(user: dict, latest: dict) -> None:
        # The proposal may have changed or gone while this sync waited for its turn.
        proposal = _find_proposal(latest, proposal_id)
        if proposal:
            service.sync_connected_users_for_proposal({"users": [user]}, proposal, _users_by_id(latest))

    store = load_data()
    proposal = _find_proposal(store, proposal_id)
    if proposal:
        _update_calendars(_connected_user_ids(store, proposal), update)


def sync_calendar(service: GoogleCalendarService, user_id: int) -> None:
    """Rewrites all current and future entries of one person. Does nothing if they have no calendar connected."""
    def update(user: dict, latest: dict) -> None:
        if user.get("google_calendar", {}).get("refresh_token"):
            service.sync_user(user, latest["proposals"], _users_by_id(latest))

    _update_calendars([user_id], update)


def mark_entries_outdated(store: dict) -> None:
    """Call this in a transaction that changes something in many entries, such as a person's name.

    The background job then rewrites them, because that can take long.
    """
    # A new value each time, so that a rewrite that is already running does not count for this change.
    store["settings"][ENTRIES_SETTING] = f"outdated since {now_iso()}"


def rewrite_outdated_entries(service: GoogleCalendarService) -> None:
    if not service.is_available():
        return
    store = load_data()
    version = store["settings"].get(ENTRIES_SETTING)
    if version == ENTRIES_VERSION:
        return

    for user in store["users"]:
        if user.get("google_calendar", {}).get("refresh_token"):
            sync_calendar(service, user["id"])
    with transaction() as store:
        if store["settings"].get(ENTRIES_SETTING) == version:
            store["settings"][ENTRIES_SETTING] = ENTRIES_VERSION


def remove_proposal_events(service: GoogleCalendarService, proposal: dict) -> None:
    """Removes the events of all dates in the proposal.

    Call this after the dates are deleted, so that no later sync adds their events again.
    """
    def update(user: dict, _: dict) -> None:
        service.delete_proposal_events({"users": [user]}, proposal)

    _update_calendars(_connected_user_ids(load_data(), proposal), update)


def _update_calendars(user_ids: list[int], update: Callable[[dict, dict], None]) -> None:
    for user_id in user_ids:
        try:
            with user_calendar(user_id) as (user, latest):
                update(user, latest)
        except HTTPException:
            continue  # The user was deleted in the meantime.


def _users_by_id(store: dict) -> dict[int, dict]:
    return {user["id"]: user for user in store["users"]}


def _find_proposal(store: dict, proposal_id: int) -> dict | None:
    return next((item for item in store["proposals"] if item["id"] == proposal_id), None)


def _connected_user_ids(store: dict, proposal: dict) -> list[int]:
    involved = {proposal["creator_user_id"], *proposal["participant_user_ids"]}
    user_ids = []
    for user in store["users"]:
        calendar = user.get("google_calendar", {})
        has_event = any(str(date["id"]) in calendar.get("event_links", {}) for date in proposal["dates"])
        if calendar.get("refresh_token") and (user["id"] in involved or has_event):
            user_ids.append(user["id"])
    return user_ids
