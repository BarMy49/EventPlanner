"""The words of a Google Calendar entry: its title and description."""
from zoneinfo import ZoneInfo

from .helpers import date_results, proposal_participants, voting_ends_at


def entry_title(proposal: dict, state: str) -> str:
    return f"Głosowanie: {proposal['title']}" if state == "pending" else proposal["title"]


def entry_description(
    proposal: dict, date: dict, state: str, users_by_id: dict[int, dict], app_url: str, time_zone: ZoneInfo,
) -> str:
    is_pending = state == "pending"
    lines = []
    if is_pending:
        voting_end = voting_ends_at(proposal).astimezone(time_zone)
        lines += [f"Termin nie jest jeszcze potwierdzony. Głosowanie trwa do {voting_end:%d.%m.%Y, %H:%M}.", ""]

    creator = users_by_id.get(proposal["creator_user_id"])
    if creator:
        lines.append(f"Autor: {_plain(creator['username'])}")
    participants = [_plain(user.username) for user in proposal_participants(proposal, users_by_id)]
    lines.append(f"Uczestnicy ({len(participants)}): {', '.join(participants)}")

    if is_pending:
        # The app hides the votes until voting ends, so they are left out here too.
        if len(proposal["dates"]) > 1:
            lines.append(f"Liczba proponowanych terminów: {len(proposal['dates'])}")
    else:
        results = date_results(proposal, date)
        if results["total_votes"]:
            lines.append(f"Głosy na ten termin: {results['yes_count']} za, {results['no_count']} przeciw")

    link_label = "Zagłosuj w Event Planner" if is_pending else "Szczegóły w Event Planner"
    return "\n".join([*lines, "", f"{link_label}: {app_url}/?wydarzenie={proposal['id']}"])


def _plain(name: str) -> str:
    """Google reads descriptions as HTML, so a name must not be able to add a tag or a line."""
    return " ".join(name.split()).replace("<", "‹").replace(">", "›")
