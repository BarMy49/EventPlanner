from __future__ import annotations

import secrets
from datetime import date, datetime, timezone
from typing import Any
from zoneinfo import ZoneInfo

from cryptography.fernet import Fernet, InvalidToken

from .calendar_entry import entry_description, entry_title
from .config import GoogleCalendarConfig, google_calendar_config
from .helpers import chosen_date
from .i18n import t, user_language
from .store import parse_time


CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events"
OAUTH_STATE_TTL_SECONDS = 10 * 60


class CalendarConfigurationError(RuntimeError):
    """The message is a key for t(), because it can be saved and shown later in another language."""


class CalendarIntegrationError(RuntimeError):
    """The message is a key for t(), because it can be saved and shown later in another language."""


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class GoogleCalendarService:
    def is_available(self) -> bool:
        try:
            return google_calendar_config() is not None
        except ValueError:
            return False

    def config(self) -> GoogleCalendarConfig:
        try:
            config = google_calendar_config()
        except ValueError as exc:
            raise CalendarConfigurationError(str(exc)) from exc
        if not config:
            raise CalendarConfigurationError("google_calendar.not_configured")
        return config

    def create_oauth_state(self) -> dict[str, str]:
        expires_at = datetime.now(timezone.utc).timestamp() + OAUTH_STATE_TTL_SECONDS
        return {"value": secrets.token_urlsafe(32), "expires_at": str(int(expires_at))}

    def oauth_state_is_valid(self, state_record: Any, state: str) -> bool:
        if not isinstance(state_record, dict) or not state or state_record.get("value") != state:
            return False
        try:
            return int(state_record.get("expires_at", "0")) > datetime.now(timezone.utc).timestamp()
        except (TypeError, ValueError):
            return False

    def authorization_url(self, state: str) -> str:
        config = self.config()
        try:
            from google_auth_oauthlib.flow import Flow
        except ImportError as exc:
            raise CalendarConfigurationError("google_calendar.missing_packages") from exc

        flow = Flow.from_client_config(
            {
                "web": {
                    "client_id": config.client_id,
                    "client_secret": config.client_secret,
                    "auth_uri": "https://accounts.google.com/o/oauth2/auth",
                    "token_uri": "https://oauth2.googleapis.com/token",
                }
            },
            scopes=[CALENDAR_SCOPE],
            redirect_uri=config.redirect_uri,
        )
        authorization_url, _ = flow.authorization_url(
            access_type="offline",
            include_granted_scopes="true",
            prompt="consent",
            state=state,
        )
        return authorization_url

    def exchange_code(self, code: str) -> str:
        config = self.config()
        try:
            from google_auth_oauthlib.flow import Flow
        except ImportError as exc:
            raise CalendarConfigurationError("google_calendar.missing_packages") from exc

        flow = Flow.from_client_config(
            {
                "web": {
                    "client_id": config.client_id,
                    "client_secret": config.client_secret,
                    "auth_uri": "https://accounts.google.com/o/oauth2/auth",
                    "token_uri": "https://oauth2.googleapis.com/token",
                }
            },
            scopes=[CALENDAR_SCOPE],
            redirect_uri=config.redirect_uri,
        )
        try:
            flow.fetch_token(code=code)
        except Exception as exc:
            raise CalendarIntegrationError("google_calendar.authorization_failed") from exc
        refresh_token = flow.credentials.refresh_token
        if not refresh_token:
            raise CalendarIntegrationError("google_calendar.no_offline_token")
        return refresh_token

    def encrypt_refresh_token(self, refresh_token: str) -> str:
        try:
            return Fernet(self.config().token_encryption_key.encode("utf-8")).encrypt(refresh_token.encode("utf-8")).decode("utf-8")
        except (ValueError, TypeError) as exc:
            raise CalendarConfigurationError("google_calendar.invalid_encryption_key") from exc

    def _decrypt_refresh_token(self, user: dict) -> str:
        encrypted_token = user.get("google_calendar", {}).get("refresh_token")
        if not encrypted_token:
            raise CalendarIntegrationError("google_calendar.not_connected")
        try:
            return Fernet(self.config().token_encryption_key.encode("utf-8")).decrypt(encrypted_token.encode("utf-8")).decode("utf-8")
        except (InvalidToken, ValueError, TypeError) as exc:
            raise CalendarIntegrationError("google_calendar.reconnect") from exc

    def _calendar_api(self, user: dict):
        config = self.config()
        refresh_token = self._decrypt_refresh_token(user)
        try:
            from google.auth.transport.requests import Request
            from google.oauth2.credentials import Credentials
            from googleapiclient.discovery import build
        except ImportError as exc:
            raise CalendarConfigurationError("google_calendar.missing_packages") from exc

        credentials = Credentials(
            token=None,
            refresh_token=refresh_token,
            token_uri="https://oauth2.googleapis.com/token",
            client_id=config.client_id,
            client_secret=config.client_secret,
            scopes=[CALENDAR_SCOPE],
        )
        try:
            credentials.refresh(Request())
            return build("calendar", "v3", credentials=credentials, cache_discovery=False)
        except Exception as exc:
            raise CalendarIntegrationError("google_calendar.reconnect") from exc

    def _timezone(self) -> ZoneInfo:
        try:
            return ZoneInfo(self.config().event_time_zone)
        except Exception as exc:
            raise CalendarConfigurationError("google_calendar.invalid_time_zone") from exc

    def _local_times(self, date: dict) -> tuple[datetime, datetime]:
        timezone_value = self._timezone()
        return (
            parse_time(date["start_time"]).astimezone(timezone_value),
            parse_time(date["end_time"]).astimezone(timezone_value),
        )

    def _date_state(self, proposal: dict, date: dict) -> str | None:
        if proposal.get("status") == "open":
            return "pending"
        chosen = chosen_date(proposal)
        return "confirmed" if chosen and chosen["id"] == date["id"] else None

    def _is_eligible(self, proposal: dict, user: dict) -> bool:
        return user["id"] == proposal.get("creator_user_id") or user["id"] in proposal.get("participant_user_ids", [])

    def _is_current_or_future(self, date: dict) -> bool:
        return parse_time(date["end_time"]) > datetime.now(timezone.utc)

    def _event_body(
        self, user: dict, proposal: dict, date: dict, state: str, users_by_id: dict[int, dict],
    ) -> dict:
        start, end = self._local_times(date)
        is_all_day = proposal.get("is_all_day", True)
        language = user_language(user)

        body = {
            "summary": entry_title(proposal, state, language),
            "description": entry_description(
                proposal, date, state, language, users_by_id, self.config().app_public_url, self._timezone(),
            ),
            "status": "tentative" if state == "pending" else "confirmed",
            "extendedProperties": {
                "private": {
                    "event_planner_proposal_id": str(proposal["id"]),
                    "event_planner_state": state,
                }
            },
        }
        
        if is_all_day:
            body["start"] = {"date": start.date().isoformat()}
            body["end"] = {"date": end.date().isoformat()}
        else:
            timezone_str = str(self._timezone())
            body["start"] = {"dateTime": start.isoformat(), "timeZone": timezone_str}
            body["end"] = {"dateTime": end.isoformat(), "timeZone": timezone_str}
            
        return body

    def _is_gone(self, exc: Exception) -> bool:
        """Whether Google says that the person already deleted the event."""
        return getattr(exc, "status_code", None) in (404, 410)

    def _delete_event(self, api, event_id: str) -> None:
        try:
            api.events().delete(calendarId="primary", eventId=event_id, sendUpdates="none").execute()
        except Exception as exc:
            if not self._is_gone(exc):
                raise CalendarIntegrationError("google_calendar.event_not_removed") from exc

    def _upsert_event(
        self, api, user: dict, link: dict | None, proposal: dict, date: dict, state: str, users_by_id: dict[int, dict],
    ) -> dict:
        body = self._event_body(user, proposal, date, state, users_by_id)
        event_id = link.get("event_id") if link else None
        if event_id:
            try:
                event = api.events().patch(
                    calendarId="primary",
                    eventId=event_id,
                    body=body,
                    sendUpdates="none",
                ).execute()
                return {"event_id": event["id"], "state": state}
            except Exception as exc:
                if not self._is_gone(exc):
                    raise CalendarIntegrationError("google_calendar.event_not_updated") from exc
        try:
            event = api.events().insert(calendarId="primary", body=body, sendUpdates="none").execute()
        except Exception as exc:
            raise CalendarIntegrationError("google_calendar.event_not_created") from exc
        return {"event_id": event["id"], "state": state}

    def _calendar_record(self, user: dict) -> dict:
        calendar = user.setdefault("google_calendar", {})
        calendar.setdefault("event_links", {})
        calendar.setdefault("last_sync_at", None)
        calendar.setdefault("last_error", None)
        return calendar

    def _dates_by_id(self, proposals: list[dict]) -> dict[str, dict]:
        return {str(date["id"]): date for proposal in proposals for date in proposal["dates"]}

    def _sync_proposal(self, user: dict, proposal: dict, users_by_id: dict[int, dict], api) -> None:
        links = self._calendar_record(user)["event_links"]
        for date in proposal["dates"]:
            link_key = str(date["id"])
            link = links.get(link_key)
            state = self._date_state(proposal, date) if self._is_eligible(proposal, user) else None

            if not state:
                if link:
                    self._delete_event(api, link["event_id"])
                    links.pop(link_key)
            elif not self._is_current_or_future(date):
                links.pop(link_key, None)
            else:
                links[link_key] = self._upsert_event(api, user, link, proposal, date, state, users_by_id)

    def sync_user(self, user: dict, proposals: list[dict], users_by_id: dict[int, dict]) -> None:
        calendar = self._calendar_record(user)
        if not calendar.get("refresh_token"):
            raise CalendarIntegrationError("google_calendar.not_connected")

        try:
            api = self._calendar_api(user)
            dates = self._dates_by_id(proposals)
            for date_id, link in list(calendar["event_links"].items()):
                if date_id not in dates:
                    self._delete_event(api, link["event_id"])
                    calendar["event_links"].pop(date_id)
            for proposal in proposals:
                self._sync_proposal(user, proposal, users_by_id, api)
            calendar["last_sync_at"] = now_iso()
            calendar["last_error"] = None
        except (CalendarIntegrationError, CalendarConfigurationError) as exc:
            calendar["last_error"] = str(exc)

    def sync_connected_users_for_proposal(self, store: dict, proposal: dict, users_by_id: dict[int, dict]) -> None:
        for user in store["users"]:
            calendar = user.get("google_calendar")
            if not isinstance(calendar, dict) or not calendar.get("refresh_token"):
                continue
            # Someone removed from the event still needs a sync to remove it from their calendar.
            has_link = any(str(date["id"]) in calendar.get("event_links", {}) for date in proposal["dates"])
            if not self._is_eligible(proposal, user) and not has_link:
                continue
            try:
                api = self._calendar_api(user)
                self._sync_proposal(user, proposal, users_by_id, api)
                calendar["last_sync_at"] = now_iso()
                calendar["last_error"] = None
            except (CalendarIntegrationError, CalendarConfigurationError) as exc:
                calendar["last_error"] = str(exc)

    def delete_proposal_events(self, store: dict, proposal: dict) -> None:
        link_keys = [str(date["id"]) for date in proposal["dates"]]
        for user in store["users"]:
            calendar = user.get("google_calendar")
            if not isinstance(calendar, dict) or not calendar.get("refresh_token"):
                continue
            links = calendar.get("event_links", {})
            if not any(key in links for key in link_keys):
                continue
            try:
                api = self._calendar_api(user)
                for key in link_keys:
                    if key in links:
                        self._delete_event(api, links[key]["event_id"])
                        links.pop(key)
                calendar["last_error"] = None
            except (CalendarIntegrationError, CalendarConfigurationError) as exc:
                calendar["last_error"] = str(exc)

    def disconnect_user(self, user: dict, proposals: list[dict]) -> None:
        calendar = user.get("google_calendar")
        if not isinstance(calendar, dict) or not calendar.get("refresh_token"):
            user.pop("google_calendar", None)
            return

        try:
            api = self._calendar_api(user)
            dates = self._dates_by_id(proposals)
            for date_id, link in calendar.get("event_links", {}).items():
                if date_id not in dates or self._is_current_or_future(dates[date_id]):
                    self._delete_event(api, link["event_id"])
        except (CalendarIntegrationError, CalendarConfigurationError):
            pass
        finally:
            user.pop("google_calendar", None)

    def status(self, user: dict) -> dict:
        calendar = user.get("google_calendar") if isinstance(user.get("google_calendar"), dict) else {}
        return {
            "available": self.is_available(),
            "connected": bool(calendar.get("refresh_token")),
            "last_sync_at": calendar.get("last_sync_at"),
            # Older versions saved a finished text instead of a key. It is shown as it is.
            "last_error": t(calendar["last_error"]) if calendar.get("last_error") else None,
        }
