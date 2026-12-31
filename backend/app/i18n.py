"""The texts that the backend writes, such as errors and notifications.

Each file in locales/ is one language, and README.md explains how to add a text or a language.
"""
import json
from contextvars import ContextVar
from pathlib import Path

from starlette.datastructures import Headers
from starlette.types import ASGIApp, Receive, Scope, Send

DEFAULT_LANGUAGE = "pl"
TEXTS = {
    path.stem: json.loads(path.read_text(encoding="utf-8"))
    for path in sorted((Path(__file__).parent / "locales").glob("*.json"))
}

_request_language: ContextVar[str] = ContextVar("request_language", default=DEFAULT_LANGUAGE)


class LanguageMiddleware:
    """Makes t() use the language that the browser asks for."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            _request_language.set(_preferred_language(Headers(scope=scope).get("accept-language", "")))
        await self.app(scope, receive, send)


def t(key: str, language: str | None = None, **values: object) -> str:
    """A text with `values` in place of its {placeholders}.

    Without `language`, it is in the language of the person who sent the current request. For
    anything that is stored or meant for someone else, pass user_language(user).
    """
    text = find_text(key, language or _request_language.get()) or key
    return text.format(**values) if values else text


def find_text(key: str, language: str) -> str | None:
    """A text that is missing from a language comes from the default one."""
    for code in (language, DEFAULT_LANGUAGE):
        text = TEXTS.get(code)
        for part in key.split("."):
            text = text.get(part) if isinstance(text, dict) else None
        if isinstance(text, str):
            return text
    return None


def user_language(user: dict) -> str:
    return user.get("language") or DEFAULT_LANGUAGE


def _preferred_language(header: str) -> str:
    """Reads an Accept-Language header such as "en-GB,en;q=0.9,pl;q=0.8", where the favourite comes first."""
    codes = (item.split(";")[0].strip().split("-")[0].lower() for item in header.split(","))
    return next((code for code in codes if code in TEXTS), DEFAULT_LANGUAGE)
