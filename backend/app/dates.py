"""How the app stores dates.

An all-day date is two plain dates, such as 2026-06-10 and 2026-06-11: the first day and the day after
the last one. So it is the same day for everyone, in every time zone. A date with hours is two times
with a time zone.

To compare them, an all-day date counts as lasting from midnight to midnight in EVENT_TIME_ZONE.
"""
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from .config import DEFAULT_EVENT_TIME_ZONE, event_time_zone

ONE_DAY = timedelta(days=1)


def event_zone() -> ZoneInfo:
    try:
        return ZoneInfo(event_time_zone())
    except (KeyError, ValueError, OSError):
        return ZoneInfo(DEFAULT_EVENT_TIME_ZONE)


def to_time(value: date | datetime) -> datetime:
    """The moment when a date starts. In UTC, because two times in one local zone are compared by the clock."""
    if isinstance(value, datetime):
        return value
    return datetime.combine(value, time(), event_zone()).astimezone(timezone.utc)


def parse_date_or_time(value: str) -> date | datetime:
    """Times saved by old versions or sent straight to the API can lack a time zone. They count as UTC."""
    if len(value) == len("2026-06-10"):
        return date.fromisoformat(value)
    parsed = datetime.fromisoformat(value)
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def parse_time(value: str) -> datetime:
    return to_time(parse_date_or_time(value))


def whole_days(start: date | datetime, end: date | datetime, zone: ZoneInfo | None = None) -> tuple[date, date]:
    """The days of an all-day date that was given as times, as older versions did.

    They sent midnight in the time zone of the browser. The nearest midnight in EVENT_TIME_ZONE finds the
    right day for every zone that is less than 12 hours away from it.
    """
    first_day = _nearest_day(start, zone or event_zone())
    return first_day, max(_nearest_day(end, zone or event_zone()), first_day + ONE_DAY)


def plain_dates(start: datetime, end: datetime) -> tuple[date, date]:
    """The opposite of to_time(), for the start and end of an all-day date."""
    return start.astimezone(event_zone()).date(), end.astimezone(event_zone()).date()


def _nearest_day(value: date | datetime, zone: ZoneInfo) -> date:
    if not isinstance(value, datetime):
        return value
    return (value.astimezone(zone).replace(tzinfo=None) + timedelta(hours=12)).date()
