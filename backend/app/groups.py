"""Groups decide who sees whom.

Two people see each other, and each other's busy dates, only if they share a group. Admins see
everyone. Events do not belong to a group: only their creator, participants and admins see them.
"""
import secrets

from fastapi import HTTPException


def visible_user_ids(store: dict, user: dict) -> set[int]:
    """The people whose name and busy dates this user may see, always including the user."""
    if user.get("is_admin"):
        # Old data can hold busy dates of deleted people. Admins see those too.
        return {item["id"] for item in store["users"]} | {slot["user_id"] for slot in store["busy_slots"]}
    visible = {user["id"]}
    for group in store["groups"]:
        if user["id"] in group["member_user_ids"]:
            visible.update(group["member_user_ids"])
    return visible


def visible_groups(store: dict, user: dict) -> list[dict]:
    return [group for group in store["groups"] if user.get("is_admin") or user["id"] in group["member_user_ids"]]


def can_manage_group(group: dict, user: dict) -> bool:
    return bool(user.get("is_admin")) or group["owner_user_id"] == user["id"]


def find_group(store: dict, group_id: int, user: dict) -> dict:
    group = next((item for item in visible_groups(store, user) if item["id"] == group_id), None)
    if not group:
        raise HTTPException(status_code=404, detail="Nie ma takiej grupy.")
    return group


def find_managed_group(store: dict, group_id: int, user: dict) -> dict:
    group = find_group(store, group_id, user)
    if not can_manage_group(group, user):
        raise HTTPException(status_code=403, detail="Grupą zarządza jej założyciel albo administrator.")
    return group


def find_group_by_invite(store: dict, code: str) -> dict:
    group = next(
        (item for item in store["groups"] if secrets.compare_digest(item["invite_code"].encode(), code.encode())), None,
    )
    if not group:
        raise HTTPException(status_code=404, detail="To zaproszenie jest nieaktualne. Poproś o nowy link.")
    return group


def new_invite_code() -> str:
    return secrets.token_hex(16)


def add_member(group: dict, user_id: int) -> None:
    if user_id not in group["member_user_ids"]:
        group["member_user_ids"].append(user_id)


def remove_member(store: dict, group: dict, user_id: int) -> None:
    """Removes a person. If they owned the group, the longest-standing member takes over."""
    group["member_user_ids"] = [member_id for member_id in group["member_user_ids"] if member_id != user_id]
    if group["owner_user_id"] == user_id:
        group["owner_user_id"] = next(iter(group["member_user_ids"]), None)
        if group["owner_user_id"] is None:
            store["groups"] = [item for item in store["groups"] if item["id"] != group["id"]]


def remove_from_all_groups(store: dict, user_id: int) -> None:
    for group in list(store["groups"]):
        remove_member(store, group, user_id)
