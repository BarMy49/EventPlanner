import sqlite3
from contextlib import closing
from datetime import datetime, timedelta, timezone

import pytest

from app import backup, store

from .conftest import register


@pytest.fixture()
def folder(tmp_path):
    return tmp_path / "backups"


@pytest.fixture()
def clock(monkeypatch):
    """Lets a test make several backups without waiting: each one is a day after the last."""
    now = datetime(2027, 1, 1, tzinfo=timezone.utc)

    def tick():
        nonlocal now
        now += timedelta(days=1)
        return now

    monkeypatch.setattr(backup, "_now", tick)


def usernames(path):
    with closing(sqlite3.connect(path)) as conn:
        return [row[0] for row in conn.execute("SELECT username FROM users ORDER BY id")]


def test_a_backup_holds_only_finished_changes(client, folder):
    register(client, "anna")
    with store.transaction() as data:
        data["users"][-1]["username"] = "unfinished"
        made = backup.create_backup(folder, keep=14)
    assert usernames(made) == ["admin", "anna"]
    assert list(folder.iterdir()) == [made]


def test_only_the_newest_backups_are_kept(client, folder, clock):
    folder.mkdir()
    (folder / "my-own-copy.db").write_text("not ours to delete")
    made = [backup.create_backup(folder, keep=2) for _ in range(4)]
    assert sorted(folder.iterdir()) == sorted([*made[2:], folder / "my-own-copy.db"])


def test_a_backup_is_due_after_a_day(client, folder, monkeypatch):
    assert backup.backup_is_due(folder)
    backup.create_backup(folder, keep=14)
    assert not backup.backup_is_due(folder)
    tomorrow = datetime.now(timezone.utc) + timedelta(days=1)
    monkeypatch.setattr(backup, "_now", lambda: tomorrow)
    assert backup.backup_is_due(folder)


def test_a_missing_database_is_an_error_and_is_not_created(data_file, folder):
    with pytest.raises(backup.BackupError, match="could not copy"):
        backup.create_backup(folder, keep=14)
    assert not store.database_file().exists()
    assert list(folder.iterdir()) == []


def test_restore_brings_old_data_back_and_keeps_the_replaced_database(client, folder):
    register(client, "anna")
    made = backup.create_backup(folder, keep=14)
    register(client, "bob")

    replaced = backup.restore_backup(made)

    assert usernames(store.database_file()) == ["admin", "anna"]
    assert usernames(replaced) == ["admin", "anna", "bob"]
    register(client, "carl")
    assert usernames(made) == ["admin", "anna"]


def test_restore_works_on_a_new_server(client, folder):
    made = backup.create_backup(folder, keep=14)
    store.database_file().unlink()
    assert backup.restore_backup(made) is None
    assert usernames(store.database_file()) == ["admin"]


@pytest.mark.parametrize("damage", ["not a database", "cut short", "empty", "another app"])
def test_a_bad_backup_is_refused_and_the_database_stays(client, folder, damage):
    register(client, "anna")
    made = backup.create_backup(folder, keep=14)
    if damage == "not a database":
        made.write_text("junk" * 500)
    elif damage == "cut short":
        made.write_bytes(made.read_bytes()[:20000])
    elif damage == "empty":
        made.write_bytes(b"")
    else:
        made.unlink()
        with closing(sqlite3.connect(made)) as conn:
            conn.execute("CREATE TABLE users (username TEXT)")

    with pytest.raises(backup.BackupError):
        backup.restore_backup(made)
    assert usernames(store.database_file()) == ["admin", "anna"]


def test_the_command_line_makes_and_restores_a_backup(client, folder, monkeypatch, capsys):
    monkeypatch.setenv("BACKUP_DIR", str(folder))
    monkeypatch.setattr("sys.argv", ["backup", "now"])
    backup.main()
    [made] = folder.iterdir()
    assert made.stat().st_mode & 0o077 == 0
    register(client, "anna")

    monkeypatch.setattr("sys.argv", ["backup", "restore", made.name])
    backup.main()
    assert usernames(store.database_file()) == ["admin"]

    monkeypatch.setattr("sys.argv", ["backup", "restore", "missing.db"])
    with pytest.raises(SystemExit, match="Error: .*missing.db"):
        backup.main()


def test_the_daily_job_waits_for_the_database_and_survives_a_failure(data_file, folder, monkeypatch, caplog):
    class Stop(Exception):
        pass

    waits = []

    def sleep(seconds):
        waits.append(seconds)
        if len(waits) == 1:
            data_file.with_name("event_planner.db").write_text("still being created")
        elif len(waits) == 3:
            data_file.with_name("event_planner.db").unlink()
            store.init_database()
        elif len(waits) == 5:
            raise Stop

    monkeypatch.setattr(backup.time, "sleep", sleep)
    with pytest.raises(Stop):
        backup.run_daily(folder, keep=14)

    # Waiting for the file, letting the app fill it, a failed backup, a good one, nothing to do.
    assert waits == [1, 60, 600, 60, 60]
    assert "Backup failed, trying again in 10 minutes" in caplog.text
    assert len(backup.list_backups(folder)) == 1
