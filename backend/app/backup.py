"""Backs up the SQLite database while the app keeps running, and restores a backup.

    python -m app.backup now           make a backup
    python -m app.backup daily         keep running and make a backup every day
    python -m app.backup restore FILE  replace the database with a backup (stop the backend first)

A backup holds everything in the database, including password hashes, so treat it as a secret.
"""
import argparse
import logging
import os
import shutil
import sqlite3
import sys
import time
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path

from .store import database_file

NAME_FORMAT = "event_planner-%Y%m%d-%H%M%S.db"
INTERVAL = timedelta(days=1)
CHECK_SECONDS = 60
RETRY_SECONDS = 10 * 60

logger = logging.getLogger("backup")


class BackupError(RuntimeError):
    pass


def create_backup(directory: Path, keep: int) -> Path:
    """Copies the database, checks the copy, then deletes all but the `keep` newest backups."""
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / _now().strftime(NAME_FORMAT)
    partial = target.with_suffix(".partial")
    try:
        # mode=rw fails if there is no database, where the default would create an empty one.
        with closing(sqlite3.connect(f"{database_file().as_uri()}?mode=rw", uri=True)) as live:
            with closing(sqlite3.connect(partial)) as copy:
                live.backup(copy)
        check_backup(partial)
        partial.replace(target)
    except sqlite3.Error as exc:
        raise BackupError(f"could not copy {database_file()}: {exc}") from exc
    finally:
        partial.unlink(missing_ok=True)

    for _, old in list_backups(directory)[keep:]:
        old.unlink()
    logger.info("Backed up %s to %s", database_file(), target)
    return target


def restore_backup(backup: Path) -> Path | None:
    """Puts a backup in place of the database. Returns where the replaced database went."""
    check_backup(backup)
    database = database_file()
    incoming = database.with_name(f"{database.name}.restoring")
    shutil.copyfile(backup, incoming)

    replaced = None
    if database.exists():
        replaced = database.with_name(_now().strftime("before-restore-%Y%m%d-%H%M%S.db"))
        # SQLite applies a leftover journal to whatever file has the matching name, so it has to
        # move along with its own database.
        journal = database.with_name(f"{database.name}-journal")
        if journal.exists():
            journal.rename(replaced.with_name(f"{replaced.name}-journal"))
        database.rename(replaced)
    incoming.replace(database)
    logger.info("Restored %s to %s", backup, database)
    if replaced:
        logger.info("The replaced database is now %s", replaced)
    return replaced


def check_backup(path: Path) -> None:
    try:
        with closing(sqlite3.connect(f"{path.resolve().as_uri()}?mode=ro", uri=True)) as conn:
            result = conn.execute("PRAGMA integrity_check").fetchone()[0]
            version = conn.execute("PRAGMA user_version").fetchone()[0]
    except sqlite3.Error as exc:
        raise BackupError(f"{path} is not a readable database: {exc}") from exc
    if result != "ok":
        raise BackupError(f"{path} is damaged: {result}")
    if version == 0:
        raise BackupError(f"{path} was not created by this app")


def list_backups(directory: Path) -> list[tuple[datetime, Path]]:
    """Returns the time and path of every backup, newest first. Other files are left out."""
    backups = []
    for path in directory.glob("*.db"):
        try:
            made_at = datetime.strptime(path.name, NAME_FORMAT).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
        backups.append((made_at, path))
    return sorted(backups, reverse=True)


def backup_is_due(directory: Path) -> bool:
    backups = list_backups(directory)
    return not backups or _now() - backups[0][0] >= INTERVAL


def run_daily(directory: Path, keep: int) -> None:
    if not database_file().exists():
        logger.info("Waiting for the backend to create %s", database_file())
        while not database_file().exists():
            time.sleep(1)
        time.sleep(CHECK_SECONDS)  # Leaves time to import data.json.

    while True:
        wait = CHECK_SECONDS
        if backup_is_due(directory):
            try:
                create_backup(directory, keep)
            except (BackupError, OSError) as exc:
                logger.error("Backup failed, trying again in %d minutes: %s", RETRY_SECONDS // 60, exc)
                wait = RETRY_SECONDS
        time.sleep(wait)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.backup")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("now", help="make a backup")
    commands.add_parser("daily", help="keep running and make a backup every day")
    restore = commands.add_parser("restore", help="replace the database with a backup")
    restore.add_argument("file", help="the name of a file in the backup folder, or a path")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", stream=sys.stdout)
    os.umask(0o077)  # Only the owner can read the files made here.
    directory = Path(os.getenv("BACKUP_DIR", "backups"))
    try:
        keep = int(os.getenv("BACKUP_KEEP") or 14)
        if keep < 1:
            raise BackupError("BACKUP_KEEP must be 1 or more")
        if args.command == "now":
            create_backup(directory, keep)
        elif args.command == "daily":
            run_daily(directory, keep)
        else:
            restore_backup(directory / args.file)
    except (BackupError, OSError, ValueError) as exc:
        sys.exit(f"Error: {exc}")


if __name__ == "__main__":
    main()
