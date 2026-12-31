"""Works out when people are busy: repeating busy dates, conflicts with an event, and free dates.

A person is busy during their busy slots and during events that were created and that they take
part in. All times here are in UTC, because Python compares two times in the same local zone by
the clock, which is wrong on days when the clocks change.
"""
from bisect import bisect_right
from calendar import monthrange
from collections.abc import Iterable, Iterator
from datetime import date, datetime, time, timedelta, timezone
from itertools import count
from zoneinfo import ZoneInfo

from .dates import event_zone
from .helpers import chosen_date, vote_for
from .store import parse_time

ROUND_TO_SECONDS = 15 * 60

Period = tuple[datetime, datetime]


def occurrences(record: dict, start: datetime, end: datetime) -> Iterator[Period]:
    """The dates of a busy slot or an event that overlap the given period, in order.

    A repeating slot keeps its local clock time when the clocks change. All-day slots have no zone.
    """
    first_start, first_end = parse_time(record["start_time"]), parse_time(record["end_time"])
    if not record.get("repeat"):
        if first_start < end and first_end > start:
            yield first_start, first_end
        return

    zone = ZoneInfo(record["time_zone"]) if record["time_zone"] else event_zone()
    local_start = first_start.astimezone(zone).replace(tzinfo=None)
    length = first_end.astimezone(zone).replace(tzinfo=None) - local_start
    last_day = date.fromisoformat(record["repeat_until"]) if record["repeat_until"] else date.max
    search_from = (start.astimezone(zone).replace(tzinfo=None) - length).date()
    for day in _repeat_days(record["repeat"], local_start.date(), search_from):
        occurrence = datetime.combine(day, local_start.time())
        occurrence_start = occurrence.replace(tzinfo=zone).astimezone(timezone.utc)
        occurrence_end = (occurrence + length).replace(tzinfo=zone).astimezone(timezone.utc)
        if day > last_day or occurrence_start >= end:
            return
        if occurrence_end > start:
            yield occurrence_start, occurrence_end


def _repeat_days(repeat: str, first_day: date, search_from: date) -> Iterator[date]:
    """Endless. Skips most days before search_from, so that old slots stay cheap."""
    if repeat == "monthly":
        months_passed = (search_from.year - first_day.year) * 12 + search_from.month - first_day.month
        for months in count(max(0, months_passed)):
            years, month_index = divmod(first_day.month - 1 + months, 12)
            year, month = first_day.year + years, month_index + 1
            # A month without a 31st, for example, is left out.
            if first_day.day <= monthrange(year, month)[1]:
                yield date(year, month, first_day.day)
        return

    step = {"weekdays": 1, "weekly": 7, "biweekly": 14}[repeat]
    for steps in count(max(0, (search_from - first_day).days // step)):
        day = first_day + timedelta(days=steps * step)
        if repeat != "weekdays" or day.weekday() < 5:
            yield day


def busy_records(store: dict, user_ids: set[int]) -> Iterator[tuple[int, dict]]:
    """Pairs of a person and a busy slot or created event that takes up their time."""
    for slot in store["busy_slots"]:
        if slot["user_id"] in user_ids:
            yield slot["user_id"], slot
    for proposal in store["proposals"]:
        chosen = chosen_date(proposal)
        if chosen is None:
            continue
        event = {**proposal, "start_time": chosen["start_time"], "end_time": chosen["end_time"]}
        for user_id in {proposal["creator_user_id"], *proposal["participant_user_ids"]} & user_ids:
            if vote_for(proposal, user_id, chosen["id"]) != "no":
                yield user_id, event


def find_conflicts(store: dict, user_ids: Iterable[int], start: datetime, end: datetime) -> list[tuple[int, dict, Period]]:
    """Who is busy in the given period, and why. A repeating slot is listed once, with its first date."""
    conflicts = []
    for user_id, record in busy_records(store, set(user_ids)):
        period = next(occurrences(record, start, end), None)
        if period:
            conflicts.append((user_id, record, period))
    return sorted(conflicts, key=lambda conflict: conflict[2])


class BusyTimes:
    """When at least one of the given people is busy, as periods that do not overlap."""

    def __init__(self, store: dict, user_ids: Iterable[int], start: datetime, end: datetime):
        self.starts: list[datetime] = []
        self.ends: list[datetime] = []
        periods = (period for _, record in busy_records(store, set(user_ids)) for period in occurrences(record, start, end))
        for period_start, period_end in sorted(periods):
            if self.ends and period_start <= self.ends[-1]:
                self.ends[-1] = max(self.ends[-1], period_end)
            else:
                self.starts.append(period_start)
                self.ends.append(period_end)

    def gaps(self, start: datetime, end: datetime) -> Iterator[Period]:
        """The free parts of the given period."""
        for index in range(bisect_right(self.ends, start), len(self.starts)):
            if self.starts[index] >= end:
                break
            if self.starts[index] > start:
                yield start, self.starts[index]
            start = self.ends[index]
        if start < end:
            yield start, end


def free_days(
    store: dict, user_ids: Iterable[int], first_day: date, last_day: date, days: int, zone: ZoneInfo,
) -> Iterator[Period]:
    """Every run of whole days within the given dates in which all the people are free."""
    busy = BusyTimes(store, user_ids, _utc(first_day, time(), zone), _utc(last_day + timedelta(days=1), time(), zone))
    for offset in range((last_day - first_day).days - days + 2):
        day = first_day + timedelta(days=offset)
        period = _utc(day, time(), zone), _utc(day + timedelta(days=days), time(), zone)
        if next(busy.gaps(*period), None) == period:
            yield period


def free_hours(
    store: dict, user_ids: Iterable[int], first_day: date, last_day: date, length: timedelta,
    day_start: time, day_end: time, zone: ZoneInfo, now: datetime,
) -> Iterator[tuple[datetime, datetime, datetime]]:
    """For each free part of a day that is long enough: the earliest start, the end, and when the free part ends.

    The day can end after midnight: from 18:00 to 02:00 covers the evening and the night after it.
    """
    next_day = timedelta(days=1 if day_end <= day_start else 0)
    busy = BusyTimes(store, user_ids, _utc(first_day, day_start, zone), _utc(last_day + next_day, day_end, zone))
    for offset in range((last_day - first_day).days + 1):
        day = first_day + timedelta(days=offset)
        for start, free_until in busy.gaps(max(now, _utc(day, day_start, zone)), _utc(day + next_day, day_end, zone)):
            start = _round_up(start)
            if start + length <= free_until:
                yield start, start + length, free_until


def _utc(day: date, clock: time, zone: ZoneInfo) -> datetime:
    return datetime.combine(day, clock, zone).astimezone(timezone.utc)


def _round_up(value: datetime) -> datetime:
    seconds = -(-value.timestamp() // ROUND_TO_SECONDS) * ROUND_TO_SECONDS
    return datetime.fromtimestamp(seconds, timezone.utc)
