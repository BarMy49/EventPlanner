"""When two usernames count as the same name."""
import logging
import unicodedata
from collections import Counter

logger = logging.getLogger("uvicorn.error")


def name_key(username: str) -> str:
    """Two names with the same key count as one name, for example "Anna" and "anna "."""
    return unicodedata.normalize("NFKC", username).strip().casefold()


def trim_usernames(users: list[dict]) -> None:
    """Removes spaces around names that older versions let through.

    People who already share a name keep it exactly as it is, because it is how they log in.
    """
    keys = Counter(name_key(user["username"]) for user in users)
    for user in users:
        if user["username"].strip() and keys[name_key(user["username"])] == 1:
            user["username"] = user["username"].strip()
    shared = sorted(user["username"] for user in users if keys[name_key(user["username"])] > 1)
    if shared:
        logger.warning(
            "These accounts have nearly the same name: %s. They keep working, but an admin should rename them.",
            ", ".join(repr(name) for name in shared),
        )
