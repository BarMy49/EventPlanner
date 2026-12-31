"""Slows down password guessing by limiting failed attempts.

The counts are kept in memory, which is enough for the single server process that the app needs. A
restart forgets them.
"""
import ipaddress
from collections.abc import Iterator
from contextlib import contextmanager
from math import ceil
from threading import Lock
from time import monotonic

from fastapi import HTTPException, Request, status

from .i18n import t
from .names import name_key

WINDOW_SECONDS = 15 * 60
# Failed attempts within that time. A person who mistypes meets only the first limit. The other two
# are for someone who tries many names from one address, or one name from many addresses.
MAX_PER_NAME_AND_ADDRESS = 10
MAX_PER_ADDRESS = 100
MAX_PER_NAME = 100
CLEAN_UP_ABOVE = 10_000

_attempts: dict[tuple, list[float]] = {}
_lock = Lock()


@contextmanager
def limited_attempts(limits: dict[tuple, int]) -> Iterator[None]:
    """Answers 429 if one of the limits is reached. The block has to raise when the attempt fails.

    The attempt counts from the start, so that many attempts at the same moment do not get through.
    """
    started = monotonic()
    with _lock:
        _drop_old_attempts(started, limits)
        full = [_attempts[key][-limit] for key, limit in limits.items() if len(_attempts.get(key, ())) >= limit]
        if full:
            wait = ceil(max(full) + WINDOW_SECONDS - started)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=t("errors.too_many_attempts", minutes=ceil(wait / 60)),
                headers={"Retry-After": str(wait)},
            )
        for key in limits:
            _attempts.setdefault(key, []).append(started)
    yield
    with _lock:
        for key in limits:
            if started in _attempts.get(key, ()):
                _attempts[key].remove(started)


def login_limits(username: str, request: Request) -> dict[tuple, int]:
    name, address = name_key(username)[:80], _client_address(request)
    limits = {("name and address", name, address): MAX_PER_NAME_AND_ADDRESS, ("name", name): MAX_PER_NAME}
    if not _is_private(address):
        limits["address", address] = MAX_PER_ADDRESS
    return limits


def _drop_old_attempts(now: float, keys: dict[tuple, int]) -> None:
    for key in list(_attempts) if len(_attempts) > CLEAN_UP_ABOVE else keys:
        recent = [attempt for attempt in _attempts.get(key, ()) if attempt > now - WINDOW_SECONDS]
        if recent:
            _attempts[key] = recent
        else:
            _attempts.pop(key, None)


def _client_address(request: Request) -> str:
    """nginx puts the visitor's address in X-Real-IP and replaces whatever the visitor sent there."""
    address = request.headers.get("x-real-ip") or (request.client.host if request.client else "")
    try:
        parsed = ipaddress.ip_address(address)
    except ValueError:
        return ""
    if parsed.version == 6:
        # One home connection has at least a whole /64 network to pick addresses from.
        return str(ipaddress.ip_network((parsed, 64), strict=False))
    return address


def _is_private(address: str) -> bool:
    """Docker can hide visitors who use IPv6 behind one internal address, so they must not share a limit."""
    return not address or ipaddress.ip_network(address).is_private
