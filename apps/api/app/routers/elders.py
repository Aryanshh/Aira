import uuid
from typing import List
from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ForbiddenError
from app.core.db import get_db
from app.core.events import publish_sync_event
from app.core.presence import get_device_status as compute_device_status, record_heartbeat
from app.core.time import utc_now
from app.models.elder import ElderSession
from app.models.user import User
from sqlalchemy import select
from app.routers.deps import CurrentActor, get_current_actor, get_current_user
from app.schemas.elder import (
    CareTeamMemberResponse,
    DeviceHeartbeatRequest,
    DeviceStatusResponse,
    ElderCreateRequest,
    ElderCredentialsResponse,
    ElderPreferencesUpdateRequest,
    ElderResponse,
    ElderSessionResponse,
    ElderUpdateRequest,
    InviteCreateRequest,
    InviteResponse,
    UpdateTeamMemberRequest,
)
from app.services.elder_service import ElderService

router = APIRouter(prefix="/api/v1", tags=["Elders & Care Team"])


@router.get("/elders/me/profile", response_model=ElderResponse)
async def get_current_elder_profile(
    actor: CurrentActor = Depends(get_current_actor),
    db: AsyncSession = Depends(get_db),
) -> ElderResponse:
    """Fetch profile for the currently signed-in elder (ELD-V1)."""
    if not actor.is_elder or not actor.elder_id:
        raise ForbiddenError(detail="Only authenticated elders can access this endpoint.")
    service = ElderService(db)
    elder = await service.get_elder_by_id(actor.elder_id)
    return ElderResponse(
        id=elder.id,
        full_name=elder.full_name,
        preferred_name=elder.preferred_name,
        date_of_birth=elder.date_of_birth,
        language=elder.language,
        timezone=elder.timezone,
        day_close_time=elder.day_close_time,
        text_size=elder.text_size,
        is_owner=False,
        can_manage_medicines=False,
        role=None,
        archived_at=elder.archived_at,
        created_at=elder.created_at,
    )


@router.patch("/elders/me/preferences", response_model=ElderResponse)
async def update_current_elder_preferences(
    payload: ElderPreferencesUpdateRequest,
    actor: CurrentActor = Depends(get_current_actor),
    db: AsyncSession = Depends(get_db),
) -> ElderResponse:
    """Update language and text size preferences for the signed-in elder (Section 2.2)."""
    if not actor.is_elder or not actor.elder_id:
        raise ForbiddenError(detail="Only authenticated elders can access this endpoint.")
    service = ElderService(db)
    elder = await service.get_elder_by_id(actor.elder_id)
    if payload.language is not None:
        elder.language = payload.language
    if payload.text_size is not None:
        elder.text_size = payload.text_size
    if payload.preferred_name is not None:
        elder.preferred_name = payload.preferred_name.strip()
    await db.flush()
    await db.commit()
    publish_sync_event("profile_updated", elder.id)
    return ElderResponse(
        id=elder.id,
        full_name=elder.full_name,
        preferred_name=elder.preferred_name,
        date_of_birth=elder.date_of_birth,
        language=elder.language,
        timezone=elder.timezone,
        day_close_time=elder.day_close_time,
        text_size=elder.text_size,
        is_owner=False,
        can_manage_medicines=False,
        role=None,
        archived_at=elder.archived_at,
        created_at=elder.created_at,
    )



@router.post("/elders/me/heartbeat", response_model=DeviceStatusResponse)
async def record_current_elder_heartbeat(
    payload: DeviceHeartbeatRequest | None = None,
    actor: CurrentActor = Depends(get_current_actor),
    db: AsyncSession = Depends(get_db),
) -> DeviceStatusResponse:
    """Records live presence heartbeat from an AIRA hardware node (Raspberry Pi)."""
    if not actor.is_elder or not actor.elder_id:
        raise ForbiddenError(detail="Only authenticated elders can send heartbeats.")

    req = payload or DeviceHeartbeatRequest()
    transitioned_online, seen_at = record_heartbeat(
        actor.elder_id,
        device_label=req.device_label,
        source=req.source,
    )

    # Persist last_seen_at to latest active ElderSession every ~30s so status survives restarts
    try:
        sess_stmt = (
            select(ElderSession)
            .where(ElderSession.elder_id == actor.elder_id, ElderSession.revoked_at.is_(None))
            .order_by(ElderSession.created_at.desc())
        )
        session = (await db.execute(sess_stmt)).scalars().first()
        if session is not None:
            now = utc_now()
            should_flush = session.last_seen_at is None or (now - session.last_seen_at).total_seconds() >= 25
            if should_flush:
                session.last_seen_at = seen_at
                await db.commit()
    except Exception:
        pass

    if transitioned_online:
        publish_sync_event("device_status", actor.elder_id, {"is_live": True})

    status_data = compute_device_status(actor.elder_id, db_last_seen_at=seen_at, db_label=req.device_label)
    return DeviceStatusResponse(**status_data)


@router.get("/elders/{elder_id}/device-status", response_model=DeviceStatusResponse)
async def get_elder_device_status(
    elder_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DeviceStatusResponse:
    """Returns whether the elder's AIRA hardware device is currently live online."""
    service = ElderService(db)
    await service.require_care_link(elder_id, current_user.id)

    sess_stmt = (
        select(ElderSession)
        .where(ElderSession.elder_id == elder_id, ElderSession.revoked_at.is_(None))
        .order_by(ElderSession.last_seen_at.desc(), ElderSession.created_at.desc())
    )
    session = (await db.execute(sess_stmt)).scalars().first()
    db_seen = session.last_seen_at if session else None
    db_label = session.device_label if session else None
    status_data = compute_device_status(elder_id, db_last_seen_at=db_seen, db_label=db_label)
    return DeviceStatusResponse(**status_data)


@router.get("/elders", response_model=List[ElderResponse])
async def list_user_elders(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> List[ElderResponse]:
    """List all elders accessible to the authenticated user (ELD-2)."""
    service = ElderService(db)
    return await service.list_elders(current_user)


@router.post("/elders", response_model=ElderCredentialsResponse, status_code=status.HTTP_201_CREATED)
async def create_elder_profile(
    payload: ElderCreateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ElderCredentialsResponse:
    """Create an elder profile and generate initial credentials shown ONCE (ELD-1, AUTH-4)."""
    service = ElderService(db)
    elder, access_code, pin, qr_url = await service.create_elder(current_user, payload)
    await db.commit()
    publish_sync_event("profile_updated", elder.id)
    return ElderCredentialsResponse(
        elder_id=elder.id,
        access_code=access_code,
        pin=pin,
        qr_token=qr_url.split("token=")[-1],
        qr_url=qr_url,
    )


@router.get("/elders/{elder_id}", response_model=ElderResponse)
async def get_elder_profile(
    elder_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ElderResponse:
    """Get single elder profile."""
    service = ElderService(db)
    return await service.get_elder(elder_id, current_user)


@router.patch("/elders/{elder_id}", response_model=ElderResponse)
async def update_elder_profile(
    elder_id: uuid.UUID,
    payload: ElderUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ElderResponse:
    """Update elder profile settings (ELD-1). Caregiver or Owner only."""
    service = ElderService(db)
    res = await service.update_elder(elder_id, current_user, payload)
    await db.commit()
    publish_sync_event("profile_updated", elder_id)
    return res


@router.post("/elders/{elder_id}/archive", status_code=status.HTTP_200_OK)
async def archive_elder_profile(
    elder_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Archive an elder profile (ELD-4). Owner only."""
    service = ElderService(db)
    await service.archive_elder(elder_id, current_user)
    await db.commit()
    publish_sync_event("profile_updated", elder_id)
    return {"message": "Elder profile archived successfully."}


@router.post("/elders/{elder_id}/access/regenerate", response_model=ElderCredentialsResponse)
async def regenerate_credentials(
    elder_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ElderCredentialsResponse:
    """Regenerate access code, PIN, and QR. Revokes all active sessions (AUTH-4). Owner only."""
    service = ElderService(db)
    access_code, pin, qr_url = await service.regenerate_credentials(elder_id, current_user)
    return ElderCredentialsResponse(
        elder_id=elder_id,
        access_code=access_code,
        pin=pin,
        qr_token=qr_url.split("token=")[-1],
        qr_url=qr_url,
    )


@router.get("/elders/{elder_id}/sessions", response_model=List[ElderSessionResponse])
async def list_elder_sessions(
    elder_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> List[ElderSessionResponse]:
    """List active elder sign-in sessions."""
    service = ElderService(db)
    sessions = await service.list_sessions(elder_id, current_user)
    return [
        ElderSessionResponse(
            id=s.id,
            device_label=s.device_label,
            created_at=s.created_at,
            last_seen_at=s.last_seen_at,
        )
        for s in sessions
    ]


@router.delete("/elders/{elder_id}/sessions/{session_id}", status_code=status.HTTP_200_OK)
async def revoke_elder_session(
    elder_id: uuid.UUID,
    session_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Revoke an active elder sign-in session."""
    service = ElderService(db)
    await service.revoke_session(elder_id, session_id, current_user)
    return {"message": "Session revoked successfully."}


@router.get("/elders/{elder_id}/team", response_model=List[CareTeamMemberResponse])
async def list_care_team(
    elder_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> List[CareTeamMemberResponse]:
    """List care team members (ELD-3)."""
    service = ElderService(db)
    return await service.list_team(elder_id, current_user)


@router.post("/elders/{elder_id}/invites", response_model=InviteResponse, status_code=status.HTTP_201_CREATED)
async def invite_team_member(
    elder_id: uuid.UUID,
    payload: InviteCreateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> InviteResponse:
    """Invite someone to the care team (AUTH-5). Owner only."""
    service = ElderService(db)
    invite, invite_url = await service.invite_member(elder_id, current_user, payload)
    return InviteResponse(
        id=invite.id,
        email=invite.email,
        role=invite.role,
        can_manage_medicines=invite.can_manage_medicines,
        expires_at=invite.expires_at,
        invite_url=invite_url,
    )


@router.post("/invites/{token}/accept", status_code=status.HTTP_200_OK)
async def accept_team_invite(
    token: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Accept an invite to join a care team."""
    service = ElderService(db)
    await service.accept_invite(token, current_user)
    return {"message": "Invite accepted. You have joined the care team."}


@router.patch("/elders/{elder_id}/team/{user_id}", status_code=status.HTTP_200_OK)
async def update_team_member(
    elder_id: uuid.UUID,
    user_id: uuid.UUID,
    payload: UpdateTeamMemberRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Update care team member roles or permissions (ELD-3). Owner only."""
    service = ElderService(db)
    await service.update_team_member(elder_id, user_id, current_user, payload)
    await db.commit()
    publish_sync_event("team_updated", elder_id)
    return {"message": "Team member updated successfully."}


@router.delete("/elders/{elder_id}/team/{user_id}", status_code=status.HTTP_200_OK)
async def remove_team_member(
    elder_id: uuid.UUID,
    user_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Remove a member from the care team. The last owner cannot be removed (ELD-3). Owner only."""
    service = ElderService(db)
    await service.remove_team_member(elder_id, user_id, current_user)
    await db.commit()
    publish_sync_event("team_updated", elder_id)
    return {"message": "Team member removed."}
