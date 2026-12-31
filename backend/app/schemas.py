from datetime import date, datetime, time, timezone
from typing import Annotated, Any, Literal
from zoneinfo import ZoneInfo
from pydantic import AfterValidator, AwareDatetime, BaseModel, Field, field_validator, model_validator
from .i18n import TEXTS, t

def check_time_zone(name: str) -> str:
    try:
        ZoneInfo(name)
    except (KeyError, ValueError, OSError):
        raise ValueError(t("errors.unknown_time_zone"))
    return name

# The limits catch typos such as the year 0026 and keep date calculations within Python's range.
PlannerDate = Annotated[date, Field(ge=date(2000, 1, 1), le=date(2100, 1, 1))]
PlannerDateTime = Annotated[AwareDatetime, Field(
    ge=datetime(2000, 1, 1, tzinfo=timezone.utc), le=datetime(2100, 1, 1, tzinfo=timezone.utc),
)]
# An IANA name such as Europe/Warsaw. Without one, the server uses EVENT_TIME_ZONE.
TimeZoneName = Annotated[str, AfterValidator(check_time_zone)]

class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=80)
    password: str = Field(min_length=6, max_length=128)

class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"

class UserOut(BaseModel):
    id: int
    username: str
    is_admin: bool = False

    class Config:
        from_attributes = True

class CurrentUserOut(UserOut):
    # Empty until the person chooses one.
    language: str | None = None

class LanguageChoice(BaseModel):
    language: str

    @field_validator("language")
    @classmethod
    def check_language(cls, value: str) -> str:
        if value not in TEXTS:
            raise ValueError(t("errors.unknown_language"))
        return value

class UserAdminCreate(BaseModel):
    username: str = Field(min_length=3, max_length=80)
    password: str = Field(min_length=6, max_length=128)
    is_admin: bool = False
    group_id: int | None = None

class UserAdminUpdate(BaseModel):
    username: str | None = Field(default=None, min_length=3, max_length=80)
    password: str | None = Field(default=None, min_length=6, max_length=128)
    is_admin: bool | None = None

BusyRepeat = Literal["weekdays", "weekly", "biweekly", "monthly"]

class BusySlotCreate(BaseModel):
    start_time: PlannerDateTime
    end_time: PlannerDateTime
    user_id: int | None = None
    is_all_day: bool = True
    repeat: BusyRepeat | None = None
    # The last day on which a repeat can start. Without it, the slot repeats forever.
    repeat_until: PlannerDate | None = None
    time_zone: TimeZoneName | None = None

class BusySlotUpdate(BusySlotCreate):
    pass

class BusySlotOut(BaseModel):
    id: int
    user_id: int
    username: str
    start_time: datetime
    end_time: datetime
    is_all_day: bool
    repeat: BusyRepeat | None = None
    repeat_until: date | None = None

class CommonBusyOut(BaseModel):
    start_time: datetime
    end_time: datetime
    users: list[str]

class ProposalDateIn(BaseModel):
    start_time: PlannerDateTime
    end_time: PlannerDateTime

class ProposalInput(BaseModel):
    title: str = Field(min_length=3, max_length=120)
    is_all_day: bool = True
    dates: list[ProposalDateIn] = Field(min_length=1, max_length=20)
    vote_deadline: PlannerDateTime | None = None
    participant_user_ids: list[int] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def accept_a_single_date(cls, data: Any) -> Any:
        """An event with one date can be sent with start_time and end_time instead of dates."""
        if isinstance(data, dict) and "dates" not in data and "start_time" in data:
            return {**data, "dates": [{key: data[key] for key in ("start_time", "end_time") if key in data}]}
        return data

class ConflictQuery(BaseModel):
    participant_user_ids: list[int]
    start_time: PlannerDateTime
    end_time: PlannerDateTime

class ConflictOut(BaseModel):
    user_id: int
    username: str
    start_time: datetime
    end_time: datetime
    is_all_day: bool
    # Set when the person has another event at that time and the current user can see it.
    event_title: str | None = None

class SuggestionQuery(BaseModel):
    participant_user_ids: list[int]
    first_day: PlannerDate
    last_day: PlannerDate
    is_all_day: bool = True
    # The length of an all-day event.
    days: int = Field(default=1, ge=1, le=60)
    # The length of an event with set hours, and the hours it has to fit in.
    minutes: int = Field(default=60, ge=15, le=24 * 60)
    day_start: time = time(8)
    day_end: time = time(22)
    time_zone: TimeZoneName | None = None

class SuggestionOut(BaseModel):
    start_time: datetime
    end_time: datetime
    # For events with set hours: the end of the free period, so the event can also start later.
    free_until: datetime | None = None

class SuggestionsOut(BaseModel):
    suggestions: list[SuggestionOut]
    has_more: bool

ProposalOutcome = Literal["created", "cancelled"]

class ProposalClose(BaseModel):
    outcome: ProposalOutcome
    # The date of a created event. Without it, the date with the best votes.
    date_id: int | None = None

class ProposalVoteCreate(BaseModel):
    vote: Literal["yes", "no"]
    # Can be left out if the event has only one date.
    date_id: int | None = None

class ProposalResults(BaseModel):
    yes_count: int
    no_count: int
    total_votes: int
    yes_percent: float
    no_percent: float

class ProposalDateOut(BaseModel):
    id: int
    start_time: datetime
    end_time: datetime
    my_vote: Literal["yes", "no"] | None = None
    results: ProposalResults | None = None

class ProposalOut(BaseModel):
    id: int
    creator_user_id: int
    creator_username: str
    title: str
    # The chosen date of a created event, otherwise its first date.
    start_time: datetime
    end_time: datetime
    is_all_day: bool = True
    dates: list[ProposalDateOut]
    chosen_date_id: int | None = None
    vote_deadline: datetime | None = None
    voting_ends_at: datetime
    status: Literal["open", "closed"]
    outcome: ProposalOutcome | None = None
    created_at: datetime
    closed_at: datetime | None = None
    participants: list[UserOut] = Field(default_factory=list)
    pending_voters: list[UserOut] = Field(default_factory=list)
    can_manage: bool = False
    can_close: bool = False


class NotificationOut(BaseModel):
    id: int
    proposal_id: int | None = None
    title: str
    body: str
    created_at: datetime
    is_read: bool

class PushKeyOut(BaseModel):
    public_key: str

class PushSubscriptionKeys(BaseModel):
    p256dh: str = Field(max_length=200)
    auth: str = Field(max_length=100)

class PushSubscriptionIn(BaseModel):
    endpoint: str = Field(max_length=2000)
    keys: PushSubscriptionKeys


class GoogleCalendarConnectOut(BaseModel):
    authorization_url: str


class GoogleCalendarStatus(BaseModel):
    available: bool
    connected: bool
    last_sync_at: datetime | None = None
    last_error: str | None = None


class PasswordChange(BaseModel):
    current_password: str = Field(max_length=128)
    new_password: str = Field(min_length=6, max_length=128)


class PasswordResetToken(BaseModel):
    token: str = Field(max_length=200)


class PasswordReset(PasswordResetToken):
    new_password: str = Field(min_length=6, max_length=128)


class PasswordResetLink(BaseModel):
    token: str
    expires_at: datetime


class PasswordResetUser(BaseModel):
    username: str


class GroupName(BaseModel):
    name: str = Field(max_length=80)

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError(t("errors.group_name_required"))
        return value


class GroupInvite(BaseModel):
    code: str = Field(max_length=200)


class GroupInviteOut(BaseModel):
    name: str


class GroupMemberAdd(BaseModel):
    user_id: int


class GroupOut(BaseModel):
    id: int
    name: str
    owner_user_id: int | None
    members: list[UserOut]
    is_member: bool
    can_manage: bool
    invite_code: str | None = None
