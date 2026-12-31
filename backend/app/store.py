"""SQLite storage.

Request handlers work on a dict that holds every record. Use load_data() to read it and
transaction() to change it.
"""
import hashlib
import logging
import os
import sqlite3
from collections.abc import Iterator
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from .data_file import read_data_file
from .dates import parse_time, whole_days
from .names import name_key, trim_usernames

# Where data was kept before the database. It is imported once and never written to.
DATA_FILE = Path(os.getenv("DATA_FILE", Path(__file__).resolve().parent.parent / "data.json"))
BUSY_TIMEOUT_SECONDS = 30

# Uvicorn shows this logger's messages by default, so they appear in `docker compose logs`.
logger = logging.getLogger("uvicorn.error")


def _use_plain_dates(conn: sqlite3.Connection) -> None:
    """All-day dates were saved as midnight in the time zone of whoever added them. See dates.py."""
    def convert(row: sqlite3.Row, zone: str | None) -> tuple[str, str]:
        days = whole_days(parse_time(row["start_time"]), parse_time(row["end_time"]), ZoneInfo(zone) if zone else None)
        return days[0].isoformat(), days[1].isoformat()

    for row in conn.execute("SELECT * FROM busy_slots WHERE is_all_day = 1").fetchall():
        conn.execute(
            "UPDATE busy_slots SET start_time = ?, end_time = ?, time_zone = NULL WHERE id = ?",
            (*convert(row, row["time_zone"]), row["id"]),
        )
    for row in conn.execute(
        "SELECT * FROM proposal_dates WHERE proposal_id IN (SELECT id FROM proposals WHERE is_all_day = 1)"
    ).fetchall():
        conn.execute("UPDATE proposal_dates SET start_time = ?, end_time = ? WHERE id = ?", (*convert(row, None), row["id"]))


def _trim_usernames(conn: sqlite3.Connection) -> None:
    users = [dict(row) for row in conn.execute("SELECT id, username FROM users ORDER BY id")]
    trim_usernames(users)
    conn.executemany("UPDATE users SET username = :username WHERE id = :id", users)


# Each entry upgrades the database by one version, with SQL statements or functions. Append new
# entries, and never edit one that has been released.
#
# References between people, busy slots and proposals have no foreign key, because old data can
# point to a deleted user, which the app shows as an unknown person. Calendar links outlive their
# proposal on purpose: the next sync uses them to remove the event from Google Calendar.
MIGRATIONS = [
    [
        "CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL)",
        """CREATE TABLE users (
            id INTEGER PRIMARY KEY,
            username TEXT NOT NULL UNIQUE,
            password_hash TEXT,
            is_admin INTEGER NOT NULL,
            oauth_state TEXT,
            oauth_state_expires_at TEXT
        )""",
        """CREATE TABLE google_calendars (
            user_id INTEGER PRIMARY KEY REFERENCES users (id),
            refresh_token TEXT,
            connected_at TEXT,
            last_sync_at TEXT,
            last_error TEXT
        )""",
        """CREATE TABLE google_event_links (
            user_id INTEGER NOT NULL REFERENCES google_calendars (user_id),
            proposal_id INTEGER NOT NULL,
            event_id TEXT NOT NULL,
            state TEXT,
            PRIMARY KEY (user_id, proposal_id)
        )""",
        """CREATE TABLE busy_slots (
            id INTEGER PRIMARY KEY,
            user_id INTEGER NOT NULL,
            start_time TEXT NOT NULL,
            end_time TEXT NOT NULL
        )""",
        """CREATE TABLE proposals (
            id INTEGER PRIMARY KEY,
            creator_user_id INTEGER NOT NULL,
            title TEXT NOT NULL,
            start_time TEXT NOT NULL,
            end_time TEXT NOT NULL,
            is_all_day INTEGER NOT NULL,
            status TEXT NOT NULL,
            outcome TEXT,
            created_at TEXT NOT NULL,
            closed_at TEXT
        )""",
        """CREATE TABLE proposal_participants (
            proposal_id INTEGER NOT NULL REFERENCES proposals (id),
            user_id INTEGER NOT NULL,
            position INTEGER NOT NULL,
            PRIMARY KEY (proposal_id, user_id)
        )""",
        """CREATE TABLE proposal_votes (
            proposal_id INTEGER NOT NULL REFERENCES proposals (id),
            user_id INTEGER NOT NULL,
            vote TEXT NOT NULL,
            PRIMARY KEY (proposal_id, user_id)
        )""",
        "CREATE TABLE data_file_import (sha256 TEXT NOT NULL, imported_at TEXT NOT NULL)",
    ],
    [
        "ALTER TABLE users ADD COLUMN env_password_hash TEXT",
        "ALTER TABLE users ADD COLUMN password_reset_hash TEXT",
        "ALTER TABLE users ADD COLUMN password_reset_expires_at TEXT",
        """CREATE TABLE groups (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            owner_user_id INTEGER REFERENCES users (id) DEFERRABLE INITIALLY DEFERRED,
            invite_code TEXT NOT NULL UNIQUE,
            created_at TEXT NOT NULL
        )""",
        """CREATE TABLE group_members (
            group_id INTEGER NOT NULL REFERENCES groups (id),
            user_id INTEGER NOT NULL REFERENCES users (id),
            position INTEGER NOT NULL,
            PRIMARY KEY (group_id, user_id)
        )""",
        # Everyone could see everyone before groups existed, so they all start in one group.
        # normalize_data() does the same for people who come from data.json.
        """INSERT INTO groups (id, name, invite_code, created_at)
            SELECT 1, 'Główna grupa', lower(hex(randomblob(16))), strftime('%Y-%m-%dT%H:%M:%S+00:00', 'now')
            WHERE EXISTS (SELECT 1 FROM users)""",
        "INSERT INTO group_members (group_id, user_id, position) SELECT 1, id, id FROM users",
        "INSERT INTO counters (name, value) SELECT 'next_group_id', 2 WHERE EXISTS (SELECT 1 FROM users)",
    ],
    [
        # Until now, people could only pick whole days.
        "ALTER TABLE busy_slots ADD COLUMN is_all_day INTEGER NOT NULL DEFAULT 1",
        "ALTER TABLE busy_slots ADD COLUMN repeat TEXT",
        "ALTER TABLE busy_slots ADD COLUMN repeat_until TEXT",
        "ALTER TABLE busy_slots ADD COLUMN time_zone TEXT",
    ],
    [
        # An event can have several proposed dates, and people vote on each of them. Until now an
        # event had exactly one date, so that date gets the ID of its event. This also keeps the
        # links to Google Calendar valid, which now belong to a date.
        """CREATE TABLE proposal_dates (
            id INTEGER PRIMARY KEY,
            proposal_id INTEGER NOT NULL REFERENCES proposals (id),
            start_time TEXT NOT NULL,
            end_time TEXT NOT NULL
        )""",
        "INSERT INTO proposal_dates SELECT id, id, start_time, end_time FROM proposals",
        "INSERT INTO counters SELECT 'next_date_id', value FROM counters WHERE name = 'next_proposal_id'",
        """CREATE TABLE date_votes (
            date_id INTEGER NOT NULL REFERENCES proposal_dates (id),
            user_id INTEGER NOT NULL,
            vote TEXT NOT NULL,
            PRIMARY KEY (date_id, user_id)
        )""",
        "INSERT INTO date_votes SELECT proposal_id, user_id, vote FROM proposal_votes ORDER BY rowid",
        "DROP TABLE proposal_votes",
        "ALTER TABLE google_event_links RENAME COLUMN proposal_id TO date_id",
        "ALTER TABLE proposals DROP COLUMN start_time",
        "ALTER TABLE proposals DROP COLUMN end_time",
        "ALTER TABLE proposals ADD COLUMN chosen_date_id INTEGER",
        "ALTER TABLE proposals ADD COLUMN vote_deadline TEXT",
        """CREATE TABLE notifications (
            id INTEGER PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users (id),
            proposal_id INTEGER,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            created_at TEXT NOT NULL,
            is_read INTEGER NOT NULL,
            is_pushed INTEGER NOT NULL
        )""",
        """CREATE TABLE push_subscriptions (
            endpoint TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users (id),
            p256dh TEXT NOT NULL,
            auth TEXT NOT NULL
        )""",
        "CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL)",
    ],
    [
        # Empty until the person chooses a language.
        "ALTER TABLE users ADD COLUMN language TEXT",
    ],
    [_use_plain_dates, _trim_usernames],
]

COUNTERS = ("next_user_id", "next_slot_id", "next_proposal_id", "next_group_id", "next_date_id", "next_notification_id")
SLOT_COLUMNS = ("user_id", "start_time", "end_time", "is_all_day", "repeat", "repeat_until", "time_zone")
PROPOSAL_COLUMNS = (
    "creator_user_id", "title", "is_all_day", "status", "outcome", "chosen_date_id", "vote_deadline",
    "created_at", "closed_at",
)
DATE_COLUMNS = ("start_time", "end_time")
CALENDAR_COLUMNS = ("refresh_token", "connected_at", "last_sync_at", "last_error")
LINK_COLUMNS = ("event_id", "state")
GROUP_COLUMNS = ("name", "owner_user_id", "invite_code", "created_at")
NOTIFICATION_COLUMNS = ("proposal_id", "title", "body", "created_at", "is_read", "is_pushed")
SUBSCRIPTION_COLUMNS = ("p256dh", "auth")

# Table: (key columns, other columns). Tables come after the ones they reference.
TABLES = {
    "counters": (("name",), ("value",)),
    "users": (("id",), (
        "username", "password_hash", "is_admin", "oauth_state", "oauth_state_expires_at",
        "env_password_hash", "password_reset_hash", "password_reset_expires_at", "language",
    )),
    "google_calendars": (("user_id",), CALENDAR_COLUMNS),
    "google_event_links": (("user_id", "date_id"), LINK_COLUMNS),
    "notifications": (("id",), ("user_id", *NOTIFICATION_COLUMNS)),
    "push_subscriptions": (("endpoint",), ("user_id", *SUBSCRIPTION_COLUMNS)),
    "busy_slots": (("id",), SLOT_COLUMNS),
    "proposals": (("id",), PROPOSAL_COLUMNS),
    "proposal_dates": (("id",), ("proposal_id", *DATE_COLUMNS)),
    "proposal_participants": (("proposal_id", "user_id"), ("position",)),
    "date_votes": (("date_id", "user_id"), ("vote",)),
    "groups": (("id",), GROUP_COLUMNS),
    "group_members": (("group_id", "user_id"), ("position",)),
    "settings": (("name",), ("value",)),
}

# The fields a record can have. Saving any other field is an error, because it would be lost.
RECORD_FIELDS = {
    "users": {
        "id", "username", "password_hash", "is_admin", "google_calendar_oauth_state", "google_calendar",
        "env_password_hash", "password_reset", "language", "notifications", "push_subscriptions",
    },
    "busy_slots": {"id", *SLOT_COLUMNS},
    "proposals": {"id", *PROPOSAL_COLUMNS, "dates", "participant_user_ids", "votes"},
    "groups": {"id", *GROUP_COLUMNS, "member_user_ids"},
}

Rows = dict[str, dict[tuple, tuple]]


def database_file() -> Path:
    configured = os.getenv("DATABASE_FILE")
    return Path(configured) if configured else DATA_FILE.with_name("event_planner.db")


def init_database() -> None:
    """Creates or upgrades the database. A new database takes over the contents of data.json."""
    path = database_file()
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(_connect()) as conn:
        # One transaction, so an interrupted or failed import leaves an empty file and the next
        # start tries again.
        conn.execute("BEGIN IMMEDIATE")
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        if version > len(MIGRATIONS):
            raise RuntimeError(f"{path} was created by a newer version of the app. Update the app to use it.")
        for statements in MIGRATIONS[version:]:
            for statement in statements:
                statement(conn) if callable(statement) else conn.execute(statement)
        conn.execute(f"PRAGMA user_version = {len(MIGRATIONS)}")
        if version == 0:
            if DATA_FILE.exists():
                _import_data_file(conn)
            else:
                logger.info("Created a new empty database in %s", path)
        else:
            _warn_about_ignored_data_file(conn)
        conn.execute("COMMIT")


def load_data() -> dict[str, Any]:
    with closing(_connect()) as conn:
        conn.execute("BEGIN")
        return _read(conn)


@contextmanager
def transaction() -> Iterator[dict[str, Any]]:
    """Yields all data and saves the changes made to it when the block ends.

    Only one transaction runs at a time, so do slow work such as Google Calendar calls outside
    it. If the block raises, nothing is saved.
    """
    with closing(_connect()) as conn:
        conn.execute("BEGIN IMMEDIATE")
        data = _read(conn)
        before = _to_rows(data)
        yield data
        _save_changes(conn, before, _to_rows(data))
        conn.execute("COMMIT")


def find_user_by_username(data: dict[str, Any], username: str) -> dict[str, Any] | None:
    """Old accounts can share a key. Each of them is then found only by its exact name."""
    same_key = [user for user in data["users"] if name_key(user["username"]) == name_key(username)]
    exact = next((user for user in same_key if user["username"] == username), None)
    return exact or (same_key[0] if len(same_key) == 1 else None)


def _connect() -> sqlite3.Connection:
    # isolation_level=None leaves BEGIN and COMMIT to us. Closing without COMMIT rolls back.
    conn = sqlite3.connect(database_file(), timeout=BUSY_TIMEOUT_SECONDS, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def _read(conn: sqlite3.Connection) -> dict[str, Any]:
    data: dict[str, Any] = {name: 1 for name in COUNTERS}
    data.update((row["name"], row["value"]) for row in conn.execute("SELECT name, value FROM counters"))

    users = {}
    for row in conn.execute("SELECT * FROM users ORDER BY id"):
        user = {key: row[key] for key in ("id", "username", "password_hash")}
        user["is_admin"] = bool(row["is_admin"])
        if row["oauth_state"]:
            user["google_calendar_oauth_state"] = {
                "value": row["oauth_state"],
                "expires_at": row["oauth_state_expires_at"],
            }
        if row["env_password_hash"]:
            user["env_password_hash"] = row["env_password_hash"]
        if row["password_reset_hash"]:
            user["password_reset"] = {
                "token_hash": row["password_reset_hash"],
                "expires_at": row["password_reset_expires_at"],
            }
        if row["language"]:
            user["language"] = row["language"]
        users[row["id"]] = user
    for row in conn.execute("SELECT * FROM google_calendars"):
        users[row["user_id"]]["google_calendar"] = {
            **{key: row[key] for key in CALENDAR_COLUMNS},
            "event_links": {},
        }
    for row in conn.execute("SELECT * FROM google_event_links ORDER BY date_id"):
        links = users[row["user_id"]]["google_calendar"]["event_links"]
        links[str(row["date_id"])] = {key: row[key] for key in LINK_COLUMNS}
    for row in conn.execute("SELECT * FROM notifications ORDER BY id"):
        users[row["user_id"]].setdefault("notifications", []).append({
            **{key: row[key] for key in ("id", *NOTIFICATION_COLUMNS)},
            "is_read": bool(row["is_read"]),
            "is_pushed": bool(row["is_pushed"]),
        })
    for row in conn.execute("SELECT * FROM push_subscriptions ORDER BY rowid"):
        users[row["user_id"]].setdefault("push_subscriptions", []).append(
            {key: row[key] for key in ("endpoint", *SUBSCRIPTION_COLUMNS)},
        )

    slots = [
        {**dict(row), "is_all_day": bool(row["is_all_day"])}
        for row in conn.execute("SELECT * FROM busy_slots ORDER BY id")
    ]

    proposals = {}
    for row in conn.execute("SELECT * FROM proposals ORDER BY id"):
        proposals[row["id"]] = {
            **dict(row),
            "is_all_day": bool(row["is_all_day"]),
            "dates": [],
            "participant_user_ids": [],
            "votes": [],
        }
    for row in conn.execute("SELECT * FROM proposal_participants ORDER BY proposal_id, position"):
        proposals[row["proposal_id"]]["participant_user_ids"].append(row["user_id"])
    date_owners = {}
    for row in conn.execute("SELECT * FROM proposal_dates ORDER BY id"):
        date_owners[row["id"]] = proposals[row["proposal_id"]]
        proposals[row["proposal_id"]]["dates"].append({key: row[key] for key in ("id", *DATE_COLUMNS)})
    for proposal in proposals.values():
        proposal["dates"].sort(key=lambda date: parse_time(date["start_time"]))
    for row in conn.execute("SELECT * FROM date_votes ORDER BY rowid"):
        date_owners[row["date_id"]]["votes"].append({key: row[key] for key in ("user_id", "date_id", "vote")})

    groups = {row["id"]: {**dict(row), "member_user_ids": []} for row in conn.execute("SELECT * FROM groups ORDER BY id")}
    for row in conn.execute("SELECT * FROM group_members ORDER BY group_id, position"):
        groups[row["group_id"]]["member_user_ids"].append(row["user_id"])

    data["users"] = list(users.values())
    data["busy_slots"] = slots
    data["proposals"] = list(proposals.values())
    data["groups"] = list(groups.values())
    data["settings"] = {row["name"]: row["value"] for row in conn.execute("SELECT * FROM settings")}
    return data


def _to_rows(data: dict[str, Any]) -> Rows:
    rows: Rows = {table: {} for table in TABLES}

    def add(table: str, key: tuple, values: tuple) -> None:
        if key in rows[table]:
            raise ValueError(f"{table} has two records with the key {key}")
        rows[table][key] = values

    for table, fields in RECORD_FIELDS.items():
        for record in data[table]:
            if unknown := record.keys() - fields:
                raise ValueError(f"{table} has no column for: {', '.join(sorted(unknown))}")

    for name in COUNTERS:
        add("counters", (name,), (data[name],))
    for user in data["users"]:
        state = user.get("google_calendar_oauth_state") or {}
        reset = user.get("password_reset") or {}
        add("users", (user["id"],), (
            user["username"], user.get("password_hash"), bool(user.get("is_admin")),
            state.get("value"), state.get("expires_at"),
            user.get("env_password_hash"), reset.get("token_hash"), reset.get("expires_at"), user.get("language"),
        ))
        calendar = user.get("google_calendar")
        if calendar is not None:
            add("google_calendars", (user["id"],), _values(calendar, CALENDAR_COLUMNS))
            for date_id, link in calendar.get("event_links", {}).items():
                add("google_event_links", (user["id"], int(date_id)), _values(link, LINK_COLUMNS))
        for notification in user.get("notifications", []):
            add("notifications", (notification["id"],), (user["id"], *_values(notification, NOTIFICATION_COLUMNS)))
        for subscription in user.get("push_subscriptions", []):
            add("push_subscriptions", (subscription["endpoint"],), (user["id"], *_values(subscription, SUBSCRIPTION_COLUMNS)))
    for slot in data["busy_slots"]:
        add("busy_slots", (slot["id"],), _values(slot, SLOT_COLUMNS))
    for proposal in data["proposals"]:
        add("proposals", (proposal["id"],), _values(proposal, PROPOSAL_COLUMNS))
        for date in proposal["dates"]:
            add("proposal_dates", (date["id"],), (proposal["id"], *_values(date, DATE_COLUMNS)))
        for position, user_id in enumerate(proposal["participant_user_ids"]):
            add("proposal_participants", (proposal["id"], user_id), (position,))
        for vote in proposal["votes"]:
            add("date_votes", (vote["date_id"], vote["user_id"]), (vote["vote"],))
    for group in data["groups"]:
        add("groups", (group["id"],), _values(group, GROUP_COLUMNS))
        for position, user_id in enumerate(group["member_user_ids"]):
            add("group_members", (group["id"], user_id), (position,))
    for name, value in data["settings"].items():
        add("settings", (name,), (value,))
    return rows


def _values(record: dict[str, Any], columns: tuple[str, ...]) -> tuple:
    return tuple(record.get(column) for column in columns)


def _save_changes(conn: sqlite3.Connection, before: Rows, after: Rows) -> None:
    for table, (keys, _) in reversed(TABLES.items()):
        condition = " AND ".join(f"{key} = ?" for key in keys)
        conn.executemany(f"DELETE FROM {table} WHERE {condition}", before[table].keys() - after[table].keys())
    for table, (keys, columns) in TABLES.items():
        names = (*keys, *columns)
        conn.executemany(
            f"INSERT INTO {table} ({', '.join(names)}) VALUES ({', '.join('?' * len(names))}) "
            f"ON CONFLICT ({', '.join(keys)}) DO UPDATE SET {', '.join(f'{c} = excluded.{c}' for c in columns)}",
            [key + values for key, values in after[table].items() if before[table].get(key) != values],
        )


def _import_data_file(conn: sqlite3.Connection) -> None:
    try:
        checksum = _checksum(DATA_FILE)
        data = read_data_file(DATA_FILE)
        _drop_unknown_fields(data)
        rows = _to_rows(data)
        _save_changes(conn, _to_rows(_read(conn)), rows)
        if _to_rows(_read(conn)) != rows:
            raise ValueError("the database does not match the file")
    except (AttributeError, KeyError, TypeError, ValueError, OSError, sqlite3.Error) as exc:
        raise RuntimeError(
            f"Could not import {DATA_FILE} into the database ({type(exc).__name__}: {exc}). "
            "The file was not changed. Fix or move it, then start the app again."
        ) from exc
    conn.execute(
        "INSERT INTO data_file_import (sha256, imported_at) VALUES (?, ?)",
        (checksum, datetime.now(timezone.utc).isoformat()),
    )
    logger.info(
        "Imported %s into %s: %d users, %d busy slots, %d proposals. The old file was kept.",
        DATA_FILE, database_file(), len(data["users"]), len(data["busy_slots"]), len(data["proposals"]),
    )


def _drop_unknown_fields(data: dict[str, Any]) -> None:
    for table, fields in RECORD_FIELDS.items():
        unknown = {field for record in data[table] for field in record.keys() - fields}
        if unknown:
            logger.warning("%s: ignoring unknown fields in %s: %s", DATA_FILE, table, ", ".join(sorted(unknown)))
        for record in data[table]:
            for field in record.keys() & unknown:
                del record[field]


def _warn_about_ignored_data_file(conn: sqlite3.Connection) -> None:
    if not DATA_FILE.exists():
        return
    imported = conn.execute("SELECT sha256 FROM data_file_import").fetchone()
    if not imported or imported["sha256"] != _checksum(DATA_FILE):
        logger.warning(
            "%s has data that was not imported, for example because an older version of the app ran after "
            "the update. The app uses %s and ignores that file.", DATA_FILE, database_file(),
        )


def _checksum(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()
