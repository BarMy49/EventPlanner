from fastapi import APIRouter, Depends, HTTPException

from .auth import get_current_user
from .groups import (
    add_member, can_manage_group, find_group, find_group_by_invite, find_managed_group, new_invite_code,
    remove_member, visible_groups,
)
from .helpers import find_user_by_id, is_admin, now_iso, require_admin, user_public
from .i18n import t
from .schemas import GroupInvite, GroupInviteOut, GroupMemberAdd, GroupName, GroupOut
from .store import load_data, transaction

router = APIRouter(prefix="/groups")


def group_public(group: dict, store: dict, current_user: dict) -> GroupOut:
    members = [user for user in store["users"] if user["id"] in group["member_user_ids"]]
    if not is_admin(current_user):
        # The list of people hides admins from everyone else, so this one does too.
        members = [user for user in members if not is_admin(user) or user["id"] == current_user["id"]]
    can_manage = can_manage_group(group, current_user)
    return GroupOut(
        id=group["id"],
        name=group["name"],
        owner_user_id=group["owner_user_id"],
        members=[user_public(user) for user in sorted(members, key=lambda user: user["username"].lower())],
        is_member=current_user["id"] in group["member_user_ids"],
        can_manage=can_manage,
        invite_code=group["invite_code"] if can_manage else None,
    )


@router.get("", response_model=list[GroupOut])
def list_groups(current_user: dict = Depends(get_current_user)):
    store = load_data()
    return [group_public(group, store, current_user) for group in visible_groups(store, current_user)]


@router.post("", response_model=GroupOut)
def create_group(data: GroupName, current_user: dict = Depends(get_current_user)):
    with transaction() as store:
        group = {
            "id": store["next_group_id"],
            "name": data.name,
            "owner_user_id": current_user["id"],
            "invite_code": new_invite_code(),
            "created_at": now_iso(),
            "member_user_ids": [current_user["id"]],
        }
        store["next_group_id"] += 1
        store["groups"].append(group)
    return group_public(group, store, current_user)


@router.post("/invite", response_model=GroupInviteOut)
def read_invite(data: GroupInvite):
    """Shows what an invite link leads to. It works without an account, for people who still have to register."""
    return GroupInviteOut(name=find_group_by_invite(load_data(), data.code)["name"])


@router.post("/join", response_model=GroupOut)
def join_group(data: GroupInvite, current_user: dict = Depends(get_current_user)):
    with transaction() as store:
        group = find_group_by_invite(store, data.code)
        add_member(group, current_user["id"])
    return group_public(group, store, current_user)


@router.put("/{group_id}", response_model=GroupOut)
def rename_group(group_id: int, data: GroupName, current_user: dict = Depends(get_current_user)):
    with transaction() as store:
        group = find_managed_group(store, group_id, current_user)
        group["name"] = data.name
    return group_public(group, store, current_user)


@router.post("/{group_id}/invite", response_model=GroupOut)
def replace_invite(group_id: int, current_user: dict = Depends(get_current_user)):
    """Makes a new invite link. The old one stops working."""
    with transaction() as store:
        group = find_managed_group(store, group_id, current_user)
        group["invite_code"] = new_invite_code()
    return group_public(group, store, current_user)


@router.delete("/{group_id}")
def delete_group(group_id: int, current_user: dict = Depends(get_current_user)):
    with transaction() as store:
        find_managed_group(store, group_id, current_user)
        store["groups"] = [group for group in store["groups"] if group["id"] != group_id]
    return {"deleted": True}


@router.post("/{group_id}/members", response_model=GroupOut)
def add_group_member(group_id: int, data: GroupMemberAdd, current_user: dict = Depends(get_current_user)):
    # Everyone else uses the invite link, so that nobody's busy dates are shown without their consent.
    require_admin(current_user)
    with transaction() as store:
        group = find_group(store, group_id, current_user)
        add_member(group, find_user_by_id(store, data.user_id)["id"])
    return group_public(group, store, current_user)


@router.delete("/{group_id}/members/{user_id}")
def remove_group_member(group_id: int, user_id: int, current_user: dict = Depends(get_current_user)):
    with transaction() as store:
        group = find_group(store, group_id, current_user)
        if user_id != current_user["id"]:
            find_managed_group(store, group_id, current_user)
        if user_id not in group["member_user_ids"]:
            raise HTTPException(status_code=404, detail=t("errors.member_not_found"))
        remove_member(store, group, user_id)
    return {"deleted": True}
