"""Work that no request triggers: ending votes at their deadline and sending notifications.

It runs in a thread of the server, every few seconds.
"""
import logging
from collections.abc import Callable
from datetime import datetime, timezone
from threading import Event, Thread

from .calendar_sync import sync_proposal
from .google_calendar import GoogleCalendarService
from .helpers import close_proposal_record, voting_has_ended
from .notifications import notify_about_result
from .store import load_data, parse_time, transaction

INTERVAL_SECONDS = 10

logger = logging.getLogger("uvicorn.error")


class BackgroundJob:
    def __init__(self, *tasks: Callable[[], None]):
        self._tasks = tasks
        self._stopping = Event()
        self._thread = Thread(target=self._run, name="background-job", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stopping.set()
        self._thread.join()

    def _run(self) -> None:
        while not self._stopping.wait(INTERVAL_SECONDS):
            for task in self._tasks:
                try:
                    task()
                except Exception:
                    # One failure must not end the job, or no vote would close until a restart.
                    logger.exception("Background task %s failed", task.__name__)


def close_ended_votes(service: GoogleCalendarService) -> None:
    if not any(voting_has_ended(proposal) for proposal in load_data()["proposals"]):
        return

    with transaction() as store:
        ended = [proposal for proposal in store["proposals"] if voting_has_ended(proposal)]
        for proposal in ended:
            close_proposal_record(proposal)
            if _has_time_left(proposal):
                notify_about_result(store, proposal)
    for proposal in ended:
        sync_proposal(service, proposal["id"])


def _has_time_left(proposal: dict) -> bool:
    """False for old events, whose votes stayed open after their dates in earlier versions."""
    now = datetime.now(timezone.utc)
    return any(parse_time(date["end_time"]) > now for date in proposal["dates"])
