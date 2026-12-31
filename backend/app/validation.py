"""Explains in the user's language why the API refused the values in a request."""
from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from .i18n import DEFAULT_LANGUAGE, find_text, t


async def answer_validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    # The default answer of FastAPI also repeats the values, which can be passwords.
    detail = [{"type": error["type"], "loc": error["loc"], "msg": _describe(error)} for error in exc.errors()]
    return JSONResponse({"detail": detail}, status_code=422)


def _describe(error: dict) -> str:
    values = error.get("ctx", {})
    if error["type"] == "value_error":
        # From a check in schemas.py, which writes the whole message itself.
        return str(values["error"])
    # A value of several possible types has the name of a type after the name of its field.
    names = [part for part in reversed(error["loc"]) if isinstance(part, str)]
    field = next((name for name in names if find_text(f"fields.{name}", DEFAULT_LANGUAGE)), names[0] if names else "")
    label = f"fields.{field}"
    key = f"validation.{error['type']}"
    return t(
        key if find_text(key, DEFAULT_LANGUAGE) else "validation.other",
        **{**values, "field": t(label) if find_text(label, DEFAULT_LANGUAGE) else field},
    )
