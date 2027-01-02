"""Shared real-PostgreSQL continuous match seeder for Stage 5.1 tests & benchmarks.

Assumes the target PostgreSQL database has already been upgraded through the real
Alembic migration chain (`alembic upgrade head`); never calls Base.metadata.create_all().
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import os
import uuid

from sqlalchemy.orm import Session

from app.common.enums.competition_format import CompetitionFormat
from app.common.enums.competition_type import CompetitionType
from app.common.enums.match_status import MatchStatus
from app.match_engine.schemas import MatchCompetitionContextInput, MatchSimulationRequest
from app.models.club_profile import ClubProfile
from app.models.competition import Competition
from app.models.competition_match import CompetitionMatch
from app.models.competition_participant import CompetitionParticipant
from app.models.competition_round import CompetitionRound
from app.models.competition_rule_set import CompetitionRuleSet
from app.models.user import User, UserRole
from app.realtime.match_stream_service import MatchStreamService
from app.services.canonical_live_execution_service import CanonicalLiveExecutionService
from scripts.benchmark_stage4_continuous_engine import _make_team


def seed_continuous_matches(
    session: Session,
    *,
    stream_service: MatchStreamService,
    prefix: str,
    match_count: int,
    base_seed: int,
    defer_stream_publish_until_commit: bool = True,
) -> tuple[list[str], str]:
    """Seed `match_count` canonical continuous matches with full FK graph in PostgreSQL."""
    os.environ["GTE_CONTINUOUS_MATCH_ENGINE_ENABLED"] = "true"
    run_id = uuid.uuid4().hex[:8]
    now = datetime.now(timezone.utc)
    comp = Competition(
        id=f"{prefix}-comp-{run_id}",
        host_user_id=f"{prefix}-host-{run_id}",
        name=f"Stage 5.1 {prefix} Cup {run_id}",
        format=CompetitionFormat.LEAGUE.value,
        visibility="private",
        status="in_progress",
        start_mode="scheduled",
        stage="league",
        currency="coin",
        entry_fee_minor=0,
        platform_fee_bps=0,
        host_creation_fee_minor=0,
        gross_pool_minor=0,
        net_prize_pool_minor=0,
        metadata_json={},
    )
    session.add(comp)
    session.add(
        CompetitionRuleSet(
            id=f"{prefix}-rules-{run_id}",
            competition_id=comp.id,
            format=comp.format,
            min_participants=2,
            max_participants=64,
            league_win_points=3,
            league_draw_points=1,
            league_loss_points=0,
        )
    )
    round_row = CompetitionRound(
        id=f"{prefix}-r1-{run_id}",
        competition_id=comp.id,
        round_number=1,
        stage="league",
        status="active",
    )
    session.add(round_row)
    session.flush()

    match_ids: list[str] = []
    requests_by_match: dict[str, MatchSimulationRequest] = {}

    for idx in range(1, match_count + 1):
        mid = f"{prefix}-m-{run_id}-{idx:02d}"
        match_ids.append(mid)
        uh = User(
            id=f"{prefix}-uh-{run_id}-{idx}",
            email=f"{prefix}h-{run_id}-{idx}@gtex.test",
            username=f"{prefix}h_{run_id}_{idx}",
            password_hash="hash",  # pragma: allowlist secret
            role=UserRole.USER,
        )
        ua = User(
            id=f"{prefix}-ua-{run_id}-{idx}",
            email=f"{prefix}a-{run_id}-{idx}@gtex.test",
            username=f"{prefix}a_{run_id}_{idx}",
            password_hash="hash",  # pragma: allowlist secret
            role=UserRole.USER,
        )
        session.add_all([uh, ua])
        session.flush()

        hc = ClubProfile(
            id=f"{prefix}-hc-{run_id}-{idx}",
            owner_user_id=uh.id,
            club_name=f"{prefix} Home {idx}",
            short_name=f"H{idx}",
            slug=f"{prefix}-h-{run_id}-{idx}",
            primary_color="#112233",
            secondary_color="#ffffff",
            accent_color="#00cc88",
            visibility="public",
        )
        ac = ClubProfile(
            id=f"{prefix}-ac-{run_id}-{idx}",
            owner_user_id=ua.id,
            club_name=f"{prefix} Away {idx}",
            short_name=f"A{idx}",
            slug=f"{prefix}-a-{run_id}-{idx}",
            primary_color="#332211",
            secondary_color="#ffffff",
            accent_color="#ffaa00",
            visibility="public",
        )
        session.add_all([hc, ac])
        session.flush()

        session.add_all(
            [
                CompetitionParticipant(
                    id=f"{prefix}-ph-{run_id}-{idx}",
                    competition_id=comp.id,
                    club_id=hc.id,
                    status="joined",
                    seed=idx * 2 - 1,
                ),
                CompetitionParticipant(
                    id=f"{prefix}-pa-{run_id}-{idx}",
                    competition_id=comp.id,
                    club_id=ac.id,
                    status="joined",
                    seed=idx * 2,
                ),
            ]
        )
        cm = CompetitionMatch(
            id=mid,
            competition_id=comp.id,
            round_id=round_row.id,
            round_number=1,
            stage="league",
            home_club_id=hc.id,
            away_club_id=ac.id,
            scheduled_at=now - timedelta(minutes=2),
            status=MatchStatus.SCHEDULED.value,
        )
        session.add(cm)
        session.flush()

        requests_by_match[mid] = MatchSimulationRequest(
            match_id=mid,
            seed=base_seed + idx,
            competition=MatchCompetitionContextInput(
                competition_type=CompetitionType.LEAGUE,
                stage="league",
                is_final=False,
                requires_winner=False,
            ),
            home_team=_make_team(hc.id, hc.club_name, 81 + (idx % 4)),
            away_team=_make_team(ac.id, ac.club_name, 80 + ((idx + 1) % 4)),
        )

    svc = CanonicalLiveExecutionService(
        session,
        match_stream_service=stream_service,
        continuous_engine_enabled=True,
        continuous_engine_allowlist=set(match_ids),
        defer_stream_publish_until_commit=defer_stream_publish_until_commit,
    )
    for mid in match_ids:
        svc.start_live_execution(
            mid,
            request=requests_by_match[mid],
            step_interval_seconds=1,
        )
    session.commit()
    return match_ids, run_id
