import hashlib
import hmac
from datetime import datetime, timedelta, timezone
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from passlib.exc import PasswordValueError
from .config import secret_key
from .i18n import t
from .store import load_data

SECRET_KEY = secret_key()
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 * 7
# bcrypt uses only this much of a password. Older versions of it ignored the rest, newer ones refuse it.
MAX_PASSWORD_BYTES = 72

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login")


def verify_password(plain_password: str, password_hash: str | None) -> bool:
    if not password_hash:
        # As slow as a real check, so that the time does not show which names exist.
        return pwd_context.dummy_verify()
    try:
        return pwd_context.verify(_password_bytes(plain_password), password_hash)
    except PasswordValueError:
        return False


def hash_password(password: str) -> str:
    return pwd_context.hash(_password_bytes(password))


def _password_bytes(password: str) -> bytes:
    return password.encode()[:MAX_PASSWORD_BYTES]


def set_password(user: dict, password_hash: str) -> None:
    """Changes a password. This also ends the user's logins and cancels an unused reset link."""
    user["password_hash"] = password_hash
    user.pop("password_reset", None)


def password_fingerprint(user: dict) -> str:
    """Part of every login token, so that a token stops working when the password changes."""
    return hmac.new(SECRET_KEY.encode(), (user.get("password_hash") or "").encode(), hashlib.sha256).hexdigest()[:32]


def create_access_token(user: dict) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {"sub": str(user["id"]), "pwd": password_fingerprint(user), "exp": expire}
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def get_current_user(token: str = Depends(oauth2_scheme)) -> dict:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=t("errors.login_required"),
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError:
        raise credentials_exception

    # Tokens from before this check have no "pwd", so everyone logs in once more after the update.
    fingerprint = str(payload.get("pwd", ""))
    user = next((item for item in load_data()["users"] if str(item["id"]) == payload.get("sub")), None)
    if user is None or not hmac.compare_digest(fingerprint, password_fingerprint(user)):
        raise credentials_exception
    return user
