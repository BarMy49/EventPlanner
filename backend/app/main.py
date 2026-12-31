from copy import deepcopy
from datetime import datetime, timedelta, timezone
from itertools import islice
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

from fastapi import BackgroundTasks, FastAPI, Depends, HTTPException, Query, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from fastapi.security import OAuth2PasswordRequestForm
from .schemas import (
    UserCreate,
    UserAdminCreate,
    UserAdminUpdate,
    Token,
    UserOut,
    CurrentUserOut,
    LanguageChoice,
    BusySlotCreate,
    BusySlotUpdate,
    BusySlotOut,
    CommonBusyOut,
    ConflictOut,
    ConflictQuery,
    PlannerDateTime,
    SuggestionQuery,
    SuggestionsOut,
    ProposalClose,
    ProposalInput,
    ProposalVoteCreate,
    ProposalOut,
    GoogleCalendarConnectOut,
    GoogleCalendarStatus,
)
from .auth import hash_password, verify_password, create_access_token, get_current_user, set_password
from .store import init_database, load_data, parse_time, transaction, find_user_by_username
from .attempts import limited_attempts, login_limits
from .availability import find_conflicts, free_days, free_hours, occurrences
from .config import check_secret_key, cors_origins, event_time_zone
from .dates import event_zone, plain_dates, to_time
from .group_routes import router as group_router
from .groups import add_member, find_group, find_group_by_invite, remove_from_all_groups, visible_user_ids
from .password_routes import router as password_router
from .helpers import (
    ensure_admin_user, user_public, is_admin, require_admin,
    ensure_unique_username, find_user_by_id, admin_count,
    saved_period, slot_fields, slot_public, resolve_target_user_id, proposal_visible_to_user, proposal_public,
    resolve_participant_user_ids, now_iso, find_proposal, close_proposal_if_all_voted,
    close_proposal_record, proposal_outcome, require_proposal_manager,
    require_proposal_date, require_time_to_vote, chosen_date, drop_stale_votes,
    set_proposal_dates, voting_has_ended,
)
from . import notifications, push
from .i18n import LanguageMiddleware, t, user_language
from .validation import answer_validation_error
from .background import BackgroundJob, close_ended_votes
from .calendar_sync import (
    calendar_lock,
    mark_entries_outdated,
    remove_proposal_events,
    rewrite_outdated_entries,
    sync_calendar,
    sync_proposal,
    user_calendar,
)
from .google_calendar import (
    CalendarConfigurationError,
    CalendarIntegrationError,
    GoogleCalendarService,
)

app = FastAPI(title="Event Planner API")
google_calendar = GoogleCalendarService()

# Enough for the year view, which also shows the days around the year.
MAX_PERIOD_DAYS = 400
MAX_SUGGESTIONS = 30

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(LanguageMiddleware)
app.add_exception_handler(RequestValidationError, answer_validation_error)
app.include_router(password_router)
app.include_router(group_router)
app.include_router(notifications.router)
app.include_router(push.router)


def end_votes_after_deadline() -> None:
    close_ended_votes(google_calendar)


def update_calendar_entries() -> None:
    rewrite_outdated_entries(google_calendar)


@app.on_event("startup")
def startup() -> None:
    check_secret_key()
    init_database()
    ensure_admin_user()
    push.ensure_push_key()
    app.state.background_job = BackgroundJob(end_votes_after_deadline, push.send_pending_pushes, update_calendar_entries)
    app.state.background_job.start()


@app.on_event("shutdown")
def shutdown() -> None:
    app.state.background_job.stop()


@app.get("/")
def root():
    return {"status": "ok", "message": "Event Planner API"}


@app.post("/auth/register", response_model=UserOut)
def register(data: UserCreate):
    """Needs the code of a group's invite link. It does not add the person to that group: they confirm that later."""
    if not data.invite_code:
        raise HTTPException(status_code=403, detail=t("errors.invite_required"))
    find_group_by_invite(load_data(), data.invite_code)  # Refuses a wrong code before the slow hashing.
    password_hash = hash_password(data.password)
    with transaction() as store:
        find_group_by_invite(store, data.invite_code)
        ensure_unique_username(store, data.username)
        user = {
            "id": store["next_user_id"],
            "username": data.username,
            "password_hash": password_hash,
            "is_admin": False,
        }
        store["next_user_id"] += 1
        store["users"].append(user)
    return user_public(user)


@app.post("/auth/login", response_model=Token)
def login(request: Request, form: OAuth2PasswordRequestForm = Depends()):
    with limited_attempts(login_limits(form.username, request)):
        user = find_user_by_username(load_data(), form.username)
        if not verify_password(form.password, user["password_hash"] if user else None):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=t("errors.wrong_login"))
    return Token(access_token=create_access_token(user))


def current_user_public(user: dict) -> CurrentUserOut:
    return CurrentUserOut(**user_public(user).model_dump(), language=user.get("language"))


@app.get("/users/me", response_model=CurrentUserOut)
def me(user: dict = Depends(get_current_user)):
    return current_user_public(user)


@app.put("/users/me/language", response_model=CurrentUserOut)
def choose_language(
    data: LanguageChoice, background_tasks: BackgroundTasks, current_user: dict = Depends(get_current_user),
):
    """
    Zapisuje język, w którym ta osoba dostaje powiadomienia i w którym aplikacja otwiera się na jej nowych urządzeniach.
    Wpisy w jej Kalendarzu Google zmieniają język już po odpowiedzi, bo to może potrwać.
    """
    with transaction() as store:
        user = find_user_by_id(store, current_user["id"])
        user["language"] = data.language
    if user_language(user) != user_language(current_user):
        background_tasks.add_task(sync_calendar, google_calendar, user["id"])
    return current_user_public(user)


def calendar_error_as_http(exc: Exception) -> HTTPException:
    if isinstance(exc, CalendarConfigurationError):
        return HTTPException(status_code=503, detail=t(str(exc)))
    return HTTPException(status_code=502, detail=t(str(exc)))


def calendar_callback_redirect(result: str) -> RedirectResponse:
    try:
        base_url = google_calendar.config().app_public_url
    except CalendarConfigurationError:
        base_url = "http://localhost"
    return RedirectResponse(f"{base_url}/?{urlencode({'googleCalendar': result})}", status_code=303)


@app.get("/integrations/google-calendar/status", response_model=GoogleCalendarStatus)
def google_calendar_status(current_user: dict = Depends(get_current_user)):
    return google_calendar.status(current_user)


@app.post("/integrations/google-calendar/connect", response_model=GoogleCalendarConnectOut)
def connect_google_calendar(current_user: dict = Depends(get_current_user)):
    try:
        google_calendar.config()
    except CalendarConfigurationError as exc:
        raise calendar_error_as_http(exc)

    state_record = google_calendar.create_oauth_state()
    with transaction() as store:
        user = find_user_by_id(store, current_user["id"])
        user["google_calendar_oauth_state"] = state_record

    try:
        authorization_url = google_calendar.authorization_url(state_record["value"])
    except (CalendarConfigurationError, CalendarIntegrationError) as exc:
        raise calendar_error_as_http(exc)
    return GoogleCalendarConnectOut(authorization_url=authorization_url)


@app.get("/integrations/google-calendar/callback", include_in_schema=False)
def google_calendar_callback(
    code: str | None = Query(default=None),
    state_value: str | None = Query(default=None, alias="state"),
    error: str | None = Query(default=None),
):
    with transaction() as store:
        user = next(
            (
                item
                for item in store["users"]
                if google_calendar.oauth_state_is_valid(item.get("google_calendar_oauth_state"), state_value or "")
            ),
            None,
        )
        if user:
            user.pop("google_calendar_oauth_state")
    if not user:
        return calendar_callback_redirect("error")
    if error or not code:
        return calendar_callback_redirect("cancelled")

    try:
        refresh_token = google_calendar.encrypt_refresh_token(google_calendar.exchange_code(code))
        with user_calendar(user["id"]) as (user, _):
            calendar = user.setdefault("google_calendar", {})
            calendar["refresh_token"] = refresh_token
            calendar.setdefault("event_links", {})
            calendar["connected_at"] = now_iso()
            calendar["last_error"] = None
            calendar["last_sync_at"] = None
        # Saved above already, so the account stays connected if this first sync is interrupted.
        with user_calendar(user["id"]) as (user, store):
            google_calendar.sync_user(user, store["proposals"], {u["id"]: u for u in store["users"]})
    except (CalendarConfigurationError, CalendarIntegrationError):
        return calendar_callback_redirect("error")

    return calendar_callback_redirect("sync-error" if google_calendar.status(user)["last_error"] else "connected")


@app.post("/integrations/google-calendar/sync", response_model=GoogleCalendarStatus)
def sync_google_calendar(current_user: dict = Depends(get_current_user)):
    try:
        google_calendar.config()
    except CalendarConfigurationError as exc:
        raise calendar_error_as_http(exc)

    with user_calendar(current_user["id"]) as (user, store):
        if not user.get("google_calendar", {}).get("refresh_token"):
            raise HTTPException(status_code=409, detail=t("google_calendar.not_connected"))
        google_calendar.sync_user(user, store["proposals"], {u["id"]: u for u in store["users"]})
    return google_calendar.status(user)


@app.delete("/integrations/google-calendar/connection", response_model=GoogleCalendarStatus)
def disconnect_google_calendar(current_user: dict = Depends(get_current_user)):
    try:
        google_calendar.config()
    except CalendarConfigurationError as exc:
        raise calendar_error_as_http(exc)

    with user_calendar(current_user["id"]) as (user, store):
        google_calendar.disconnect_user(user, store["proposals"])
    return google_calendar.status(user)


@app.get("/users", response_model=list[UserOut])
def list_users(current_user: dict = Depends(get_current_user)):
    store = load_data()
    visible_ids = visible_user_ids(store, current_user)
    visible_users = [
        user for user in store["users"]
        if user["id"] in visible_ids and (is_admin(current_user) or not is_admin(user))
    ]
    users = sorted(visible_users, key=lambda u: u["username"].lower())
    return [user_public(user) for user in users]


@app.post("/users", response_model=UserOut)
def create_user_by_admin(data: UserAdminCreate, current_user: dict = Depends(get_current_user)):
    require_admin(current_user)
    password_hash = hash_password(data.password)
    with transaction() as store:
        ensure_unique_username(store, data.username)
        user = {
            "id": store["next_user_id"],
            "username": data.username,
            "password_hash": password_hash,
            "is_admin": data.is_admin,
        }
        store["next_user_id"] += 1
        store["users"].append(user)
        if data.group_id is not None:
            add_member(find_group(store, data.group_id, current_user), user["id"])
    return user_public(user)


@app.put("/users/{user_id}", response_model=UserOut)
def update_user_by_admin(
    user_id: int,
    data: UserAdminUpdate,
    current_user: dict = Depends(get_current_user),
):
    require_admin(current_user)
    password_hash = hash_password(data.password) if data.password else None
    with transaction() as store:
        user = find_user_by_id(store, user_id)

        # The form always sends the name. An old name that is too close to another one may stay.
        if data.username is not None and data.username != user["username"].strip():
            if user_id == current_user["id"]:
                raise HTTPException(status_code=400, detail=t("errors.own_name"))
            ensure_unique_username(store, data.username, except_user_id=user_id)
            user["username"] = data.username
            mark_entries_outdated(store)

        if password_hash:
            set_password(user, password_hash)

        if data.is_admin is not None:
            if user_id == current_user["id"] and not data.is_admin:
                raise HTTPException(status_code=400, detail=t("errors.own_admin_role"))
            if user.get("is_admin") and not data.is_admin and admin_count(store) <= 1:
                raise HTTPException(status_code=400, detail=t("errors.last_admin_role"))
            user["is_admin"] = data.is_admin

    return user_public(user)


@app.delete("/users/{user_id}")
def delete_user_by_admin(user_id: int, current_user: dict = Depends(get_current_user)):
    require_admin(current_user)
    if user_id == current_user["id"]:
        raise HTTPException(status_code=400, detail=t("errors.own_account"))

    # The lock makes a sync of this user finish first, so that its events are removed below.
    with calendar_lock(user_id):
        with transaction() as store:
            user = find_user_by_id(store, user_id)
            if user.get("is_admin") and admin_count(store) <= 1:
                raise HTTPException(status_code=400, detail=t("errors.last_admin"))
            proposals_before = store["proposals"]

            store["users"] = [item for item in store["users"] if item["id"] != user_id]
            remove_from_all_groups(store, user_id)
            store["busy_slots"] = [slot for slot in store["busy_slots"] if slot["user_id"] != user_id]
            store["proposals"] = [
                proposal
                for proposal in store["proposals"]
                if proposal["creator_user_id"] != user_id
            ]
            notifications.drop_notifications_of_deleted_proposals(store)
            mark_entries_outdated(store)
            closed = []
            for proposal in store["proposals"]:
                if user_id not in proposal["participant_user_ids"]:
                    continue
                proposal["participant_user_ids"].remove(user_id)
                drop_stale_votes(proposal)
                if close_proposal_if_all_voted(proposal):
                    notifications.notify_about_result(store, proposal, closed_by=current_user["id"])
                    closed.append(proposal)
        google_calendar.disconnect_user(user, proposals_before)

    for proposal in closed:
        sync_proposal(google_calendar, proposal["id"])
    return {"deleted": True}


@app.get("/busy", response_model=list[BusySlotOut])
def list_busy(current_user: dict = Depends(get_current_user)):
    store = load_data()
    users_by_id = {u["id"]: u for u in store["users"]}
    visible_ids = visible_user_ids(store, current_user)
    slots = sorted((s for s in store["busy_slots"] if s["user_id"] in visible_ids), key=lambda s: parse_time(s["start_time"]))
    return [slot_public(s, users_by_id) for s in slots]


@app.post("/busy", response_model=BusySlotOut)
def create_busy(data: BusySlotCreate, current_user: dict = Depends(get_current_user)):
    fields = slot_fields(data)
    with transaction() as store:
        target_user_id = resolve_target_user_id(data.user_id, current_user, store, current_user["id"])
        slot = {
            "id": store["next_slot_id"],
            "user_id": target_user_id,
            **fields,
        }
        store["next_slot_id"] += 1
        store["busy_slots"].append(slot)

    users_by_id = {u["id"]: u for u in store["users"]}
    return slot_public(slot, users_by_id)


@app.put("/busy/{slot_id}", response_model=BusySlotOut)
def update_busy(slot_id: int, data: BusySlotUpdate, current_user: dict = Depends(get_current_user)):
    fields = slot_fields(data)
    with transaction() as store:
        slot = next((s for s in store["busy_slots"] if s["id"] == slot_id), None)
        if not slot:
            raise HTTPException(status_code=404, detail=t("errors.slot_not_found"))
        if slot["user_id"] != current_user["id"] and not is_admin(current_user):
            raise HTTPException(status_code=403, detail=t("errors.slot_of_someone_else"))

        slot["user_id"] = resolve_target_user_id(data.user_id, current_user, store, slot["user_id"])
        slot.update(fields)

    users_by_id = {u["id"]: u for u in store["users"]}
    return slot_public(slot, users_by_id)


@app.delete("/busy/{slot_id}")
def delete_busy(slot_id: int, current_user: dict = Depends(get_current_user)):
    with transaction() as store:
        slot = next((s for s in store["busy_slots"] if s["id"] == slot_id), None)
        if not slot:
            raise HTTPException(status_code=404, detail=t("errors.slot_not_found"))
        if slot["user_id"] != current_user["id"] and not is_admin(current_user):
            raise HTTPException(status_code=403, detail=t("errors.slot_of_someone_else"))

        store["busy_slots"] = [s for s in store["busy_slots"] if s["id"] != slot_id]
    return {"deleted": True}


def public_period(period: tuple[datetime, datetime], is_all_day: bool) -> dict:
    return dict(zip(("start_time", "end_time"), plain_dates(*period) if is_all_day else period))


@app.get("/busy/occurrences", response_model=list[BusySlotOut])
def list_busy_occurrences(start: PlannerDateTime, end: PlannerDateTime, current_user: dict = Depends(get_current_user)):
    """
    Zwraca zajęte terminy z podanego okresu. Termin powtarzany pojawia się raz dla każdej daty,
    zawsze z tym samym id.
    """
    if end - start > timedelta(days=MAX_PERIOD_DAYS):
        raise HTTPException(status_code=400, detail=t("errors.period_too_long", days=MAX_PERIOD_DAYS))
    store = load_data()
    users_by_id = {u["id"]: u for u in store["users"]}
    visible_ids = visible_user_ids(store, current_user)
    periods = sorted(
        ((period, slot) for slot in store["busy_slots"] if slot["user_id"] in visible_ids for period in occurrences(slot, start, end)),
        key=lambda item: (item[0][0], item[1]["id"]),
    )
    return [
        slot_public(slot, users_by_id).model_copy(update=public_period(period, slot["is_all_day"]))
        for period, slot in periods
    ]


@app.post("/availability/conflicts", response_model=list[ConflictOut])
def list_conflicts(data: ConflictQuery, current_user: dict = Depends(get_current_user)):
    """
    Sprawdza, kto z uczestników i autor wydarzenia jest zajęty w podanym terminie.
    """
    start, end = to_time(data.start_time), to_time(data.end_time)
    if end <= start:
        raise HTTPException(status_code=400, detail=t("errors.end_before_start"))
    store = load_data()
    users_by_id = {u["id"]: u for u in store["users"]}
    user_ids = [current_user["id"], *resolve_participant_user_ids(store, data.participant_user_ids, current_user)]
    return [
        ConflictOut(
            user_id=user_id,
            username=users_by_id[user_id]["username"],
            is_all_day=record["is_all_day"],
            event_title=record["title"] if "title" in record and proposal_visible_to_user(record, current_user) else None,
            **public_period(period, record["is_all_day"]),
        )
        for user_id, record, period in find_conflicts(store, user_ids, start, end)
    ]


@app.post("/availability/suggestions", response_model=SuggestionsOut)
def suggest_dates(data: SuggestionQuery, current_user: dict = Depends(get_current_user)):
    """
    Podaje terminy, w których wszyscy uczestnicy i autor wydarzenia są wolni.
    """
    if data.last_day < data.first_day:
        raise HTTPException(status_code=400, detail=t("errors.last_day_before_first"))
    if (data.last_day - data.first_day).days >= MAX_PERIOD_DAYS:
        raise HTTPException(status_code=400, detail=t("errors.period_too_long", days=MAX_PERIOD_DAYS))
    store = load_data()
    user_ids = [current_user["id"], *resolve_participant_user_ids(store, data.participant_user_ids, current_user)]
    if data.is_all_day:
        periods = free_days(store, user_ids, data.first_day, data.last_day, data.days, event_zone())
        found = (plain_dates(*period) for period in periods)
    else:
        zone = ZoneInfo(data.time_zone or event_time_zone())
        found = free_hours(
            store, user_ids, data.first_day, data.last_day, timedelta(minutes=data.minutes),
            data.day_start, data.day_end, zone, datetime.now(timezone.utc),
        )
    dates = [dict(zip(("start_time", "end_time", "free_until"), item)) for item in islice(found, MAX_SUGGESTIONS + 1)]
    return {"suggestions": dates[:MAX_SUGGESTIONS], "has_more": len(dates) > MAX_SUGGESTIONS}


@app.get("/proposals", response_model=list[ProposalOut])
def list_proposals(current_user: dict = Depends(get_current_user)):
    store = load_data()
    users_by_id = {u["id"]: u for u in store["users"]}
    proposals = [
        proposal_public(proposal, users_by_id, current_user)
        for proposal in store["proposals"]
        if proposal_visible_to_user(proposal, current_user)
    ]
    return sorted(proposals, key=lambda proposal: (proposal.status == "closed", to_time(proposal.start_time), proposal.id))


def apply_proposal_input(store: dict, proposal: dict, data: ProposalInput) -> list[dict]:
    """Sets everything that the form of an event covers, except its participants. Returns the removed dates."""
    title = data.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail=t("errors.title_required"))
    dates = [saved_period(date.start_time, date.end_time, data.is_all_day) for date in data.dates]

    proposal["title"] = title
    proposal["is_all_day"] = data.is_all_day
    proposal["vote_deadline"] = data.vote_deadline.isoformat() if data.vote_deadline else None
    removed_dates = set_proposal_dates(store, proposal, dates)
    require_time_to_vote(proposal)
    return removed_dates


@app.post("/proposals", response_model=ProposalOut)
def create_proposal(data: ProposalInput, current_user: dict = Depends(get_current_user)):
    with transaction() as store:
        proposal = {
            "id": store["next_proposal_id"],
            "creator_user_id": current_user["id"],
            "dates": [],
            "participant_user_ids": resolve_participant_user_ids(store, data.participant_user_ids, current_user),
            "votes": [],
            "status": "open",
            "outcome": None,
            "chosen_date_id": None,
            "created_at": now_iso(),
            "closed_at": None,
        }
        apply_proposal_input(store, proposal, data)
        store["next_proposal_id"] += 1
        store["proposals"].append(proposal)
        notifications.notify_about_vote(store, proposal, set(proposal["participant_user_ids"]), current_user)
    sync_proposal(google_calendar, proposal["id"])

    users_by_id = {u["id"]: u for u in store["users"]}
    return proposal_public(proposal, users_by_id, current_user)


@app.put("/proposals/{proposal_id}", response_model=ProposalOut)
def update_proposal(proposal_id: int, data: ProposalInput, current_user: dict = Depends(get_current_user)):
    """
    Zmienia wydarzenie, dopóki trwa głosowanie. Głosy na terminy, które się nie zmieniły, zostają.
    """
    with transaction() as store:
        proposal = find_proposal(store, proposal_id)
        require_proposal_manager(proposal, current_user)
        if proposal["status"] == "closed":
            raise HTTPException(status_code=409, detail=t("errors.edit_closed_event"))
        before = deepcopy(proposal)
        date_ids_before = {date["id"] for date in before["dates"]}

        # People who are already in the event stay even if they could not be invited now.
        requested_ids = list(dict.fromkeys(data.participant_user_ids))
        added_ids = [user_id for user_id in requested_ids if user_id not in before["participant_user_ids"]]
        if added_ids or not requested_ids:
            resolve_participant_user_ids(store, added_ids, current_user, proposal["creator_user_id"])
        proposal["participant_user_ids"] = requested_ids

        removed_dates = apply_proposal_input(store, proposal, data)
        drop_stale_votes(proposal)

        # Removing someone or a date can leave an event in which everyone has voted.
        if close_proposal_if_all_voted(proposal):
            notifications.notify_about_result(store, proposal, closed_by=current_user["id"])
        else:
            invited = set(added_ids) - {current_user["id"]}
            notifications.notify_about_vote(store, proposal, invited, current_user)
            if any(date["id"] not in date_ids_before for date in proposal["dates"]):
                others = set(requested_ids) - set(added_ids) - {current_user["id"]}
                notifications.notify_about_new_dates(store, proposal, others)
    if removed_dates:
        remove_proposal_events(google_calendar, {**before, "dates": removed_dates})
    sync_proposal(google_calendar, proposal_id)

    users_by_id = {u["id"]: u for u in store["users"]}
    return proposal_public(proposal, users_by_id, current_user)


@app.post("/proposals/{proposal_id}/vote", response_model=ProposalOut)
def vote_proposal(
    proposal_id: int,
    data: ProposalVoteCreate,
    current_user: dict = Depends(get_current_user),
):
    with transaction() as store:
        proposal = find_proposal(store, proposal_id)

        if proposal.get("status") == "closed":
            raise HTTPException(status_code=400, detail=t("errors.voting_closed"))
        if proposal["creator_user_id"] == current_user["id"]:
            raise HTTPException(status_code=403, detail=t("errors.vote_on_own_event"))
        if current_user["id"] not in proposal.get("participant_user_ids", []):
            raise HTTPException(status_code=403, detail=t("errors.vote_only_participants"))
        if voting_has_ended(proposal):
            raise HTTPException(status_code=400, detail=t("errors.voting_deadline_passed"))

        if data.date_id is None and len(proposal["dates"]) > 1:
            raise HTTPException(status_code=400, detail=t("errors.vote_date_required"))
        date_id = proposal["dates"][0]["id"] if data.date_id is None else data.date_id
        require_proposal_date(proposal, date_id)

        vote = next(
            (item for item in proposal["votes"] if item["user_id"] == current_user["id"] and item["date_id"] == date_id),
            None,
        )
        if vote:
            vote["vote"] = data.vote
        else:
            proposal["votes"].append({"user_id": current_user["id"], "date_id": date_id, "vote": data.vote})
        closed_now = close_proposal_if_all_voted(proposal)
        if closed_now:
            notifications.notify_about_result(store, proposal, closed_by=current_user["id"])
    if closed_now:
        sync_proposal(google_calendar, proposal_id)

    users_by_id = {u["id"]: u for u in store["users"]}
    return proposal_public(proposal, users_by_id, current_user)


@app.post("/proposals/{proposal_id}/close", response_model=ProposalOut)
def close_proposal(
    proposal_id: int,
    data: ProposalClose | None = None,
    current_user: dict = Depends(get_current_user),
):
    """
    Kończy głosowanie. Autor albo administrator może wybrać zakończenie (created albo cancelled)
    i termin utworzonego wydarzenia. O tym, czego nie wybierze, decydują oddane głosy.
    """
    with transaction() as store:
        proposal = find_proposal(store, proposal_id)
        require_proposal_manager(proposal, current_user)
        outcome = data.outcome if data else None
        date_id = data.date_id if data and outcome == "created" else None
        if date_id is not None:
            require_proposal_date(proposal, date_id)

        was_open = proposal.get("status") != "closed"
        if was_open:
            close_proposal_record(proposal, outcome, date_id)
            notifications.notify_about_result(store, proposal, closed_by=current_user["id"])
        else:
            chosen = chosen_date(proposal)
            other_date = date_id is not None and chosen and chosen["id"] != date_id
            if other_date or (outcome and proposal_outcome(proposal) != outcome):
                raise HTTPException(status_code=409, detail=t("errors.event_ended_differently"))
    if was_open:
        sync_proposal(google_calendar, proposal_id)

    users_by_id = {u["id"]: u for u in store["users"]}
    return proposal_public(proposal, users_by_id, current_user)


@app.delete("/proposals/{proposal_id}")
def delete_proposal(proposal_id: int, current_user: dict = Depends(get_current_user)):
    with transaction() as store:
        proposal = find_proposal(store, proposal_id)
        require_proposal_manager(proposal, current_user)
        store["proposals"] = [item for item in store["proposals"] if item["id"] != proposal_id]
        notifications.drop_notifications_of_deleted_proposals(store)
    remove_proposal_events(google_calendar, proposal)
    return {"deleted": True}


@app.get("/busy/common", response_model=list[CommonBusyOut])
def common_busy(current_user: dict = Depends(get_current_user)):
    """
    Zwraca przedziały, w których przynajmniej jedna z widocznych osób jest zajęta.
    Łączy zachodzące na siebie sloty i dopisuje osoby, które w tym zakresie mają konflikt.
    Terminy powtarzane uwzględnia do roku naprzód.
    """
    store = load_data()
    users_by_id = {u["id"]: u for u in store["users"]}
    visible_ids = visible_user_ids(store, current_user)
    repeats_end = datetime.now(timezone.utc) + timedelta(days=365)
    periods = []
    for slot in store["busy_slots"]:
        if slot["user_id"] not in visible_ids:
            continue
        slot_start = parse_time(slot["start_time"])
        slot_end = repeats_end if slot["repeat"] else parse_time(slot["end_time"])
        username = slot_public(slot, users_by_id).username
        periods += [(start, end, username) for start, end in occurrences(slot, slot_start, slot_end)]

    merged = []
    for start, end, username in sorted(periods):
        if not merged or start > merged[-1]["end_time"]:
            merged.append({"start_time": start, "end_time": end, "users": {username}})
        else:
            merged[-1]["end_time"] = max(merged[-1]["end_time"], end)
            merged[-1]["users"].add(username)

    return [
        CommonBusyOut(start_time=m["start_time"], end_time=m["end_time"], users=sorted(m["users"]))
        for m in merged
    ]
