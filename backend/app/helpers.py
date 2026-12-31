from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo
from fastapi import HTTPException
from .schemas import UserOut, BusySlotCreate, BusySlotOut, ProposalDateOut, ProposalOut
from .auth import hash_password, set_password, verify_password
from .dates import parse_date_or_time, to_time, whole_days
from .names import name_key
from .store import find_user_by_username, parse_time, transaction
from .config import PUBLIC_ADMIN_PASSWORDS, admin_credentials, event_time_zone, public_secrets_allowed
from .groups import visible_user_ids

def user_public(user: dict) -> UserOut:
    return UserOut(id=user["id"], username=user["username"], is_admin=bool(user.get("is_admin")))

def slot_public(slot: dict, users_by_id: dict[int, dict]) -> BusySlotOut:
    user = users_by_id.get(slot["user_id"])
    return BusySlotOut(
        id=slot["id"],
        user_id=slot["user_id"],
        username=user["username"] if user else "unknown",
        start_time=parse_date_or_time(slot["start_time"]),
        end_time=parse_date_or_time(slot["end_time"]),
        is_all_day=slot["is_all_day"],
        repeat=slot["repeat"],
        repeat_until=slot["repeat_until"],
    )

def saved_period(start: date | datetime, end: date | datetime, is_all_day: bool) -> tuple[str, str]:
    """The saved form of one date from a request: plain dates if it is all-day, otherwise times."""
    if to_time(end) <= to_time(start):
        raise HTTPException(status_code=400, detail="end_time must be after start_time")
    if is_all_day:
        start, end = whole_days(start, end)
    elif not (isinstance(start, datetime) and isinstance(end, datetime)):
        raise HTTPException(status_code=400, detail="start_time and end_time need hours, unless the date is all-day")
    return start.isoformat(), end.isoformat()

def slot_fields(data: BusySlotCreate) -> dict:
    """The saved form of the dates in a busy slot request."""
    start_time, end_time = saved_period(data.start_time, data.end_time, data.is_all_day)
    fields = {
        "start_time": start_time,
        "end_time": end_time,
        "is_all_day": data.is_all_day,
        "repeat": data.repeat,
        "repeat_until": None,
        "time_zone": None,
    }
    if data.repeat:
        first_day = parse_date_or_time(start_time)
        if not data.is_all_day:
            # Kept with the slot, so that repeats stay at the same local time all year.
            fields["time_zone"] = data.time_zone or event_time_zone()
            first_day = first_day.astimezone(ZoneInfo(fields["time_zone"])).date()
        if data.repeat_until:
            if data.repeat_until < first_day:
                raise HTTPException(status_code=400, detail="repeat_until must not be before start_time")
            fields["repeat_until"] = data.repeat_until.isoformat()
    return fields

def is_admin(user: dict) -> bool:
    return bool(user.get("is_admin"))

def require_admin(user: dict) -> None:
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Admin privileges required")

def find_user_by_id(store: dict, user_id: int) -> dict:
    user = next((item for item in store["users"] if item["id"] == user_id), None)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return user

def ensure_unique_username(store: dict, username: str, except_user_id: int | None = None) -> None:
    if any(name_key(user["username"]) == name_key(username) and user["id"] != except_user_id for user in store["users"]):
        raise HTTPException(status_code=409, detail="Username already exists")

def admin_count(store: dict) -> int:
    return sum(1 for user in store["users"] if user.get("is_admin"))

def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()

def resolve_target_user_id(user_id: int | None, current_user: dict, store: dict, default_user_id: int) -> int:
    target_user_id = user_id if user_id is not None else default_user_id
    if target_user_id != current_user["id"] and not is_admin(current_user):
        raise HTTPException(status_code=403, detail="Only admins can manage other users' busy slots")
    if not any(u["id"] == target_user_id for u in store["users"]):
        raise HTTPException(status_code=404, detail="Target user not found")
    return target_user_id

def date_results(proposal: dict, date: dict) -> dict:
    participant_ids = set(proposal["participant_user_ids"])
    votes = [
        vote["vote"]
        for vote in proposal["votes"]
        if vote["date_id"] == date["id"] and vote["user_id"] in participant_ids
    ]
    yes_count = votes.count("yes")
    no_count = votes.count("no")
    total_votes = yes_count + no_count

    return {
        "yes_count": yes_count,
        "no_count": no_count,
        "total_votes": total_votes,
        "yes_percent": round((yes_count / total_votes) * 100, 1) if total_votes else 0,
        "no_percent": round((no_count / total_votes) * 100, 1) if total_votes else 0,
    }

def best_date(proposal: dict, dates: list[dict]) -> dict | None:
    """The date with the most votes for it, then the fewest against, then the earliest."""
    def rank(date: dict) -> tuple:
        results = date_results(proposal, date)
        return -results["yes_count"], results["no_count"], parse_time(date["start_time"])
    return min(dates, key=rank, default=None)

def winning_date(proposal: dict) -> dict | None:
    """The best of the dates that have more votes for them than against, if there is one."""
    results = [(date, date_results(proposal, date)) for date in proposal["dates"]]
    return best_date(proposal, [date for date, result in results if result["yes_count"] > result["no_count"]])

def proposal_outcome(proposal: dict) -> str | None:
    """How a closed proposal ended. Ones closed by older versions may lack an outcome, so their votes decide."""
    if proposal.get("status") != "closed":
        return None
    return proposal.get("outcome") or ("created" if winning_date(proposal) else "cancelled")

def chosen_date(proposal: dict) -> dict | None:
    """The date of an event that ended as created. Older versions did not save it, but had only one date."""
    if proposal_outcome(proposal) != "created":
        return None
    chosen_id = proposal.get("chosen_date_id")
    return next((date for date in proposal["dates"] if date["id"] == chosen_id), proposal["dates"][0])

def vote_for(proposal: dict, user_id: int, date_id: int) -> str | None:
    return next(
        (vote["vote"] for vote in proposal["votes"] if vote["user_id"] == user_id and vote["date_id"] == date_id),
        None,
    )

def pending_voter_ids(proposal: dict) -> list[int]:
    """Participants who have not voted on every date yet."""
    return [
        user_id
        for user_id in proposal["participant_user_ids"]
        if any(vote_for(proposal, user_id, date["id"]) is None for date in proposal["dates"])
    ]

def voting_ends_at(proposal: dict) -> datetime:
    """The deadline, or else the start of the first date. An event added after that start gets until its end."""
    if proposal.get("vote_deadline"):
        return parse_time(proposal["vote_deadline"])
    first_start = min(parse_time(date["start_time"]) for date in proposal["dates"])
    if parse_time(proposal["created_at"]) < first_start:
        return first_start
    return first_end(proposal)

def first_end(proposal: dict) -> datetime:
    return min(parse_time(date["end_time"]) for date in proposal["dates"])

def voting_has_ended(proposal: dict) -> bool:
    return proposal.get("status") != "closed" and voting_ends_at(proposal) <= datetime.now(timezone.utc)

def proposal_participants(proposal: dict, users_by_id: dict[int, dict]) -> list[UserOut]:
    participants = []
    for user_id in proposal.get("participant_user_ids", []):
        user = users_by_id.get(user_id)
        if user:
            participants.append(user_public(user))
    return participants

def proposal_visible_to_user(proposal: dict, current_user: dict) -> bool:
    return (
        is_admin(current_user)
        or proposal["creator_user_id"] == current_user["id"]
        or current_user["id"] in proposal.get("participant_user_ids", [])
    )

def close_proposal_record(proposal: dict, outcome: str | None = None, date_id: int | None = None) -> None:
    """Ends the voting. Whatever is not chosen here, the outcome or the date, is decided by the votes."""
    winner = winning_date(proposal)
    if outcome is None:
        outcome = "created" if winner else "cancelled"
    if outcome == "created" and date_id is None:
        date_id = (winner or best_date(proposal, proposal["dates"]))["id"]
    proposal["status"] = "closed"
    proposal["outcome"] = outcome
    proposal["chosen_date_id"] = date_id if outcome == "created" else None
    proposal["closed_at"] = now_iso()

def close_proposal_if_all_voted(proposal: dict) -> bool:
    """Returns whether the proposal was closed now."""
    if proposal.get("status") == "closed" or pending_voter_ids(proposal):
        return False
    close_proposal_record(proposal)
    return True

def set_proposal_dates(store: dict, proposal: dict, dates: list[tuple[str, str]]) -> list[dict]:
    """Replaces the proposed dates and returns the removed ones. Unchanged dates keep their ID and votes."""
    before = {(parse_time(date["start_time"]), parse_time(date["end_time"])): date for date in proposal["dates"]}
    after = []
    for period, (start_time, end_time) in sorted({tuple(map(parse_time, date)): date for date in dates}.items()):
        date = before.pop(period, None)
        if not date:
            date = {"id": store["next_date_id"]}
            store["next_date_id"] += 1
        # A date can stay the same but change its form, when an event becomes all-day or stops being that.
        date.update(start_time=start_time, end_time=end_time)
        after.append(date)
    proposal["dates"] = after
    return list(before.values())

def drop_stale_votes(proposal: dict) -> None:
    """Drops votes on removed dates and votes of people who are no longer participants."""
    date_ids = {date["id"] for date in proposal["dates"]}
    participant_ids = set(proposal["participant_user_ids"])
    proposal["votes"] = [
        vote
        for vote in proposal["votes"]
        if vote["date_id"] in date_ids and vote["user_id"] in participant_ids
    ]

def require_time_to_vote(proposal: dict) -> None:
    deadline = proposal.get("vote_deadline")
    if deadline and parse_time(deadline) > first_end(proposal):
        raise HTTPException(status_code=400, detail="The voting deadline must be before the end of the first date")
    if voting_has_ended(proposal):
        raise HTTPException(status_code=400, detail="Voting would already be over. Choose a later date or deadline")

def resolve_participant_user_ids(
    store: dict, participant_user_ids: list[int], current_user: dict, creator_user_id: int | None = None,
) -> list[int]:
    """Checks whom current_user invites. The creator can be someone else when an admin edits an event."""
    participant_ids = []
    for user_id in participant_user_ids:
        if user_id not in participant_ids:
            participant_ids.append(user_id)

    if not participant_ids:
        raise HTTPException(status_code=400, detail="Choose at least one event participant")
    if (creator_user_id or current_user["id"]) in participant_ids:
        raise HTTPException(status_code=400, detail="Event creator cannot be a participant")

    # Someone outside the creator's groups gets the same answer as someone who does not exist.
    allowed_user_ids = {user["id"] for user in store["users"]} & visible_user_ids(store, current_user)
    if not allowed_user_ids.issuperset(participant_ids):
        raise HTTPException(status_code=404, detail="Participant user not found")

    return participant_ids

def proposal_public(proposal: dict, users_by_id: dict[int, dict], current_user: dict) -> ProposalOut:
    creator = users_by_id.get(proposal["creator_user_id"])
    is_participant = current_user["id"] in proposal["participant_user_ids"]
    is_open = proposal["status"] == "open"
    can_manage = proposal["creator_user_id"] == current_user["id"] or is_admin(current_user)
    chosen = chosen_date(proposal)
    main_date = chosen or proposal["dates"][0]

    return ProposalOut(
        id=proposal["id"],
        creator_user_id=proposal["creator_user_id"],
        creator_username=creator["username"] if creator else "unknown",
        title=proposal["title"],
        start_time=parse_date_or_time(main_date["start_time"]),
        end_time=parse_date_or_time(main_date["end_time"]),
        is_all_day=proposal["is_all_day"],
        dates=[
            ProposalDateOut(
                id=date["id"],
                start_time=parse_date_or_time(date["start_time"]),
                end_time=parse_date_or_time(date["end_time"]),
                my_vote=vote_for(proposal, current_user["id"], date["id"]) if is_participant else None,
                results=None if is_open else date_results(proposal, date),
            )
            for date in proposal["dates"]
        ],
        chosen_date_id=chosen["id"] if chosen else None,
        vote_deadline=parse_time(proposal["vote_deadline"]) if proposal.get("vote_deadline") else None,
        voting_ends_at=voting_ends_at(proposal),
        status=proposal["status"],
        outcome=proposal_outcome(proposal),
        created_at=parse_time(proposal["created_at"]),
        closed_at=parse_time(proposal["closed_at"]) if proposal.get("closed_at") else None,
        participants=proposal_participants(proposal, users_by_id),
        pending_voters=[
            user_public(users_by_id[user_id]) for user_id in pending_voter_ids(proposal) if user_id in users_by_id
        ],
        can_manage=can_manage,
        can_close=can_manage and is_open,
    )

def find_proposal(store: dict, proposal_id: int) -> dict:
    proposal = next((item for item in store["proposals"] if item["id"] == proposal_id), None)
    if not proposal:
        raise HTTPException(status_code=404, detail="Event proposal not found")
    return proposal

def require_proposal_manager(proposal: dict, current_user: dict) -> None:
    if proposal["creator_user_id"] != current_user["id"] and not is_admin(current_user):
        raise HTTPException(status_code=403, detail="Only the creator or admin can manage this event")

def require_proposal_date(proposal: dict, date_id: int) -> None:
    if all(date["id"] != date_id for date in proposal["dates"]):
        raise HTTPException(status_code=404, detail="This event has no such date")

def ensure_admin_user() -> None:
    username, password = admin_credentials()
    with transaction() as store:
        admin = find_user_by_username(store, username)

        if not admin:
            admin = {"id": store["next_user_id"], "username": username}
            store["next_user_id"] += 1
            store["users"].append(admin)

        admin["is_admin"] = True
        # ADMIN_PASSWORD counts only when it is new. Otherwise a restart would undo a password that
        # was changed in the app.
        applied_hash = admin.get("env_password_hash")
        if not applied_hash or not verify_password(password, applied_hash):
            admin["env_password_hash"] = hash_password(password)
            set_password(admin, admin["env_password_hash"])

        # An example password that was replaced in the app since then does no harm.
        is_public = password in PUBLIC_ADMIN_PASSWORDS and not public_secrets_allowed()
        if is_public and verify_password(password, admin["password_hash"]):
            raise RuntimeError(
                f"The admin account {admin['username']} has an example password that anyone can read in the public "
                "repository. Set ADMIN_PASSWORD in .env to a password of your own, then start the app again. "
                "No data is lost. If you run the app only on your own computer, you can set "
                "ALLOW_PUBLIC_SECRETS=true instead."
            )
