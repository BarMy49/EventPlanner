"""The words of a Google Calendar entry: its title and description, in the language of the calendar's owner."""
from zoneinfo import ZoneInfo

from .helpers import date_results, proposal_participants, voting_ends_at
from .i18n import t


def entry_title(proposal: dict, state: str, language: str) -> str:
    if state == "pending":
        return t("calendar_entry.voting_title", language, event=proposal["title"])
    return proposal["title"]


def entry_description(
    proposal: dict, date: dict, state: str, language: str, users_by_id: dict[int, dict], app_url: str, time_zone: ZoneInfo,
) -> str:
    is_pending = state == "pending"
    lines = []
    if is_pending:
        voting_end = voting_ends_at(proposal).astimezone(time_zone)
        day, time = (voting_end.strftime(t(key, language)) for key in ("formats.day", "formats.time"))
        lines += [t("calendar_entry.voting_until", language, date=f"{day}, {time}"), ""]

    creator = users_by_id.get(proposal["creator_user_id"])
    if creator:
        lines.append(t("calendar_entry.author", language, name=_plain(creator["username"])))
    participants = [_plain(user.username) for user in proposal_participants(proposal, users_by_id)]
    lines.append(t("calendar_entry.participants", language, count=len(participants), names=", ".join(participants)))

    if is_pending:
        # The app hides the votes until voting ends, so they are left out here too.
        if len(proposal["dates"]) > 1:
            lines.append(t("calendar_entry.date_count", language, count=len(proposal["dates"])))
    else:
        results = date_results(proposal, date)
        if results["total_votes"]:
            lines.append(t("calendar_entry.votes", language, yes=results["yes_count"], no=results["no_count"]))

    link = f"{app_url}/?wydarzenie={proposal['id']}"
    if is_pending:
        lines += ["", t("calendar_entry.vote_link", language, link=link)]
    else:
        lines += ["", t("calendar_entry.details_link", language, link=link)]
    return "\n".join(lines)


def _plain(name: str) -> str:
    """Google reads descriptions as HTML, so a name must not be able to add a tag or a line."""
    return " ".join(name.split()).replace("<", "‹").replace(">", "›")
