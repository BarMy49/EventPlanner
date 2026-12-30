from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field, field_validator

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

class UserAdminCreate(BaseModel):
    username: str = Field(min_length=3, max_length=80)
    password: str = Field(min_length=6, max_length=128)
    is_admin: bool = False
    group_id: int | None = None

class UserAdminUpdate(BaseModel):
    username: str | None = Field(default=None, min_length=3, max_length=80)
    password: str | None = Field(default=None, min_length=6, max_length=128)
    is_admin: bool | None = None

class BusySlotCreate(BaseModel):
    start_time: datetime
    end_time: datetime
    user_id: int | None = None

class BusySlotUpdate(BaseModel):
    start_time: datetime
    end_time: datetime
    user_id: int | None = None

class BusySlotOut(BaseModel):
    id: int
    user_id: int
    username: str
    start_time: datetime
    end_time: datetime

class CommonBusyOut(BaseModel):
    start_time: datetime
    end_time: datetime
    users: list[str]

class ProposalCreate(BaseModel):
    title: str = Field(min_length=3, max_length=120)
    start_time: datetime
    end_time: datetime
    is_all_day: bool = True
    participant_user_ids: list[int] = Field(default_factory=list)

ProposalOutcome = Literal["created", "cancelled"]

class ProposalClose(BaseModel):
    outcome: ProposalOutcome

class ProposalVoteCreate(BaseModel):
    vote: Literal["yes", "no"]

class ProposalResults(BaseModel):
    yes_count: int
    no_count: int
    total_votes: int
    yes_percent: float
    no_percent: float

class ProposalOut(BaseModel):
    id: int
    creator_user_id: int
    creator_username: str
    title: str
    start_time: datetime
    end_time: datetime
    is_all_day: bool = True
    status: Literal["open", "closed"]
    outcome: ProposalOutcome | None = None
    created_at: datetime
    closed_at: datetime | None = None
    participants: list[UserOut] = Field(default_factory=list)
    my_vote: Literal["yes", "no"] | None = None
    can_manage: bool = False
    can_close: bool = False
    results: ProposalResults | None = None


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
            raise ValueError("Podaj nazwę grupy.")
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
