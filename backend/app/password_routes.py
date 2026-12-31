from datetime import datetime, timedelta, timezone
import hashlib
import secrets

from fastapi import APIRouter, Depends, HTTPException

from .attempts import MAX_PER_NAME_AND_ADDRESS, limited_attempts
from .auth import create_access_token, get_current_user, hash_password, set_password, verify_password
from .helpers import find_user_by_id, require_admin
from .schemas import (
    PasswordChange, PasswordReset, PasswordResetLink, PasswordResetToken, PasswordResetUser, Token,
)
from .store import load_data, transaction

RESET_LINK_LIFETIME = timedelta(hours=24)

router = APIRouter()


@router.post("/users/me/password", response_model=Token)
def change_own_password(data: PasswordChange, current_user: dict = Depends(get_current_user)):
    """Logs out all other devices. The returned token keeps this one logged in."""
    with limited_attempts({("password change", current_user["id"]): MAX_PER_NAME_AND_ADDRESS}):
        if not verify_password(data.current_password, current_user["password_hash"]):
            raise HTTPException(status_code=400, detail="Obecne hasło jest nieprawidłowe.")
    password_hash = hash_password(data.new_password)
    with transaction() as store:
        user = find_user_by_id(store, current_user["id"])
        set_password(user, password_hash)
    return Token(access_token=create_access_token(user))


@router.post("/users/{user_id}/password-reset", response_model=PasswordResetLink)
def create_password_reset(user_id: int, current_user: dict = Depends(get_current_user)):
    """Makes a one-time token that an admin sends to someone who is locked out. It replaces the previous one."""
    require_admin(current_user)
    token = secrets.token_urlsafe(32)
    expires_at = datetime.now(timezone.utc) + RESET_LINK_LIFETIME
    with transaction() as store:
        find_user_by_id(store, user_id)["password_reset"] = {
            # Only a hash is kept, so a copy of the database cannot be used to log in.
            "token_hash": hash_reset_token(token),
            "expires_at": expires_at.isoformat(),
        }
    return PasswordResetLink(token=token, expires_at=expires_at)


@router.post("/auth/password-reset/check", response_model=PasswordResetUser)
def check_password_reset(data: PasswordResetToken):
    return PasswordResetUser(username=find_user_by_reset_token(load_data(), data.token)["username"])


@router.post("/auth/password-reset", response_model=Token)
def reset_password(data: PasswordReset):
    find_user_by_reset_token(load_data(), data.token)  # Refuses a wrong token before the slow hashing.
    password_hash = hash_password(data.new_password)
    with transaction() as store:
        user = find_user_by_reset_token(store, data.token)
        set_password(user, password_hash)
    return Token(access_token=create_access_token(user))


def hash_reset_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def find_user_by_reset_token(store: dict, token: str) -> dict:
    token_hash = hash_reset_token(token)
    for user in store["users"]:
        reset = user.get("password_reset")
        if reset and secrets.compare_digest(reset["token_hash"], token_hash):
            if datetime.fromisoformat(reset["expires_at"]) > datetime.now(timezone.utc):
                return user
    raise HTTPException(status_code=400, detail="Ten link wygasł albo został już użyty. Poproś administratora o nowy.")
