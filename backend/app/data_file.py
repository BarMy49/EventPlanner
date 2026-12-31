"""Reads data.json, the file that held all data before the SQLite database."""
import json
import secrets
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .dates import parse_time, whole_days
from .names import trim_usernames


def read_data_file(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict):
        raise ValueError("expected a JSON object at the top level")
    return normalize_data(data)


def normalize_data(data: dict[str, Any]) -> dict[str, Any]:
    """Fills in fields that older versions of the app did not write yet."""
    data.setdefault("users", [])
    data.setdefault("busy_slots", [])
    data.setdefault("proposals", [])
    data.setdefault("settings", {})

    for user in data["users"]:
        user.setdefault("is_admin", user.get("username") == "admin")
        calendar = user.get("google_calendar")
        if isinstance(calendar, dict):
            calendar.setdefault("event_links", {})
            calendar.setdefault("last_sync_at", None)
            calendar.setdefault("last_error", None)
            normalized_links = {}
            for proposal_id, link in calendar["event_links"].items():
                if isinstance(link, str):
                    normalized_links[str(proposal_id)] = {"event_id": link}
                elif isinstance(link, dict) and link.get("event_id"):
                    normalized_links[str(proposal_id)] = link
            calendar["event_links"] = normalized_links
    trim_usernames(data["users"])

    for slot in data["busy_slots"]:
        slot.setdefault("is_all_day", True)
        _use_plain_dates(slot, slot["is_all_day"])

    for proposal in data["proposals"]:
        proposal.setdefault("status", "open")
        proposal.setdefault("is_all_day", True)
        proposal.setdefault("votes", [])
        participant_user_ids = []
        for user_id in proposal.get("participant_user_ids", []):
            try:
                normalized_user_id = int(user_id)
            except (TypeError, ValueError):
                continue
            if normalized_user_id not in participant_user_ids:
                participant_user_ids.append(normalized_user_id)
        proposal["participant_user_ids"] = participant_user_ids
        proposal.setdefault("created_at", "1970-01-01T00:00:00")
        proposal.setdefault("closed_at", None)
        # An event had exactly one date then. The date gets the ID of its event, as in the
        # database upgrade, so the links to Google Calendar stay valid.
        proposal["dates"] = [{
            "id": proposal["id"],
            "start_time": proposal.pop("start_time"),
            "end_time": proposal.pop("end_time"),
        }]
        _use_plain_dates(proposal["dates"][0], proposal["is_all_day"])
        for vote in proposal["votes"]:
            vote["date_id"] = proposal["id"]

    # Everyone could see everyone before groups existed, so they all start in one group.
    data["groups"] = [{
        "id": 1,
        "name": "Główna grupa",
        "owner_user_id": None,
        "invite_code": secrets.token_hex(16),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "member_user_ids": [user["id"] for user in data["users"]],
    }] if data["users"] else []

    # A new record must never get an ID that is already taken.
    for counter, records in (
        ("next_user_id", data["users"]),
        ("next_slot_id", data["busy_slots"]),
        ("next_proposal_id", data["proposals"]),
        ("next_group_id", data["groups"]),
    ):
        highest_id = max((record["id"] for record in records), default=0)
        data[counter] = max(data.get(counter, 1), highest_id + 1)
    data["next_date_id"] = data["next_proposal_id"]
    data["next_notification_id"] = 1

    return data


def _use_plain_dates(record: dict[str, Any], is_all_day: bool) -> None:
    """All-day dates were saved as midnight in the time zone of whoever added them. See dates.py."""
    if is_all_day:
        first_day, end = whole_days(parse_time(record["start_time"]), parse_time(record["end_time"]))
        record.update(start_time=first_day.isoformat(), end_time=end.isoformat())
