import os
from dataclasses import dataclass
from urllib.parse import urlsplit

DEFAULT_ADMIN_USERNAME = "admin"
DEFAULT_ADMIN_PASSWORD = "admin123"
DEFAULT_CORS_ORIGINS = ["http://localhost", "http://127.0.0.1"]
DEFAULT_APP_PUBLIC_URL = "http://localhost"
DEFAULT_EVENT_TIME_ZONE = "Europe/Warsaw"

# Values that anyone can read in the public repository: the defaults of this and older versions,
# .env.example and docker-compose.local.yml.
DEFAULT_SECRET_KEY = "CHANGE_ME_IN_PRODUCTION"
PUBLIC_SECRET_KEYS = {"", DEFAULT_SECRET_KEY, "replace-with-a-long-random-secret", "local-only-not-a-secret"}
PUBLIC_ADMIN_PASSWORDS = {DEFAULT_ADMIN_PASSWORD, "replace-with-a-strong-password"}


@dataclass(frozen=True)
class GoogleCalendarConfig:
    client_id: str
    client_secret: str
    redirect_uri: str
    token_encryption_key: str
    app_public_url: str
    event_time_zone: str

def admin_credentials() -> tuple[str, str]:
    username = os.getenv("ADMIN_USERNAME", DEFAULT_ADMIN_USERNAME).strip() or DEFAULT_ADMIN_USERNAME
    password = os.getenv("ADMIN_PASSWORD") or DEFAULT_ADMIN_PASSWORD
    return username, password

def secret_key() -> str:
    return os.getenv("SECRET_KEY") or DEFAULT_SECRET_KEY


def public_secrets_allowed() -> bool:
    """Only for your own computer: docker-compose.local.yml, development and tests."""
    return os.getenv("ALLOW_PUBLIC_SECRETS", "").strip().lower() == "true"


def check_secret_key() -> None:
    """Refuses to start with a key that anyone could use to make a login for any account."""
    if secret_key().strip() in PUBLIC_SECRET_KEYS and not public_secrets_allowed():
        raise RuntimeError(
            "SECRET_KEY is not set, or it is an example value that anyone can read in the public repository "
            "and use to log in as an admin. Set SECRET_KEY in .env to a long random value, for example the output "
            "of: openssl rand -hex 32. Then start the app again. No data is lost, but everyone has to log in again. "
            "If you run the app only on your own computer, you can set ALLOW_PUBLIC_SECRETS=true instead."
        )


def cors_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS")
    if not raw:
        return DEFAULT_CORS_ORIGINS
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


def event_time_zone() -> str:
    return os.getenv("EVENT_TIME_ZONE", DEFAULT_EVENT_TIME_ZONE).strip() or DEFAULT_EVENT_TIME_ZONE


def push_contact() -> str:
    """Push services want an address of the sender. This is the address of the app."""
    for address in (os.getenv("APP_PUBLIC_URL", ""), *cors_origins()):
        url = urlsplit(address.strip())
        if url.scheme == "https" and url.hostname:
            return f"https://{url.hostname}"
    return "https://localhost"


def google_calendar_config() -> GoogleCalendarConfig | None:
    client_id = os.getenv("GOOGLE_OAUTH_CLIENT_ID", "").strip()
    client_secret = os.getenv("GOOGLE_OAUTH_CLIENT_SECRET", "").strip()
    redirect_uri = os.getenv("GOOGLE_OAUTH_REDIRECT_URI", "").strip()
    token_encryption_key = os.getenv("GOOGLE_TOKEN_ENCRYPTION_KEY", "").strip()

    if not any((client_id, client_secret, redirect_uri, token_encryption_key)):
        return None

    missing = [
        name
        for name, value in (
            ("GOOGLE_OAUTH_CLIENT_ID", client_id),
            ("GOOGLE_OAUTH_CLIENT_SECRET", client_secret),
            ("GOOGLE_OAUTH_REDIRECT_URI", redirect_uri),
            ("GOOGLE_TOKEN_ENCRYPTION_KEY", token_encryption_key),
        )
        if not value
    ]
    if missing:
        raise ValueError(f"Missing Google Calendar configuration: {', '.join(missing)}")

    return GoogleCalendarConfig(
        client_id=client_id,
        client_secret=client_secret,
        redirect_uri=redirect_uri,
        token_encryption_key=token_encryption_key,
        app_public_url=(os.getenv("APP_PUBLIC_URL", DEFAULT_APP_PUBLIC_URL).strip() or DEFAULT_APP_PUBLIC_URL).rstrip("/"),
        event_time_zone=event_time_zone(),
    )

