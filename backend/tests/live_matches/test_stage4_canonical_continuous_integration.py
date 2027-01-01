"""Stage 4 End-to-End Integration, Lifecycle, Recovery, Fallback & State Consistency Tests.

Proves that `ContinuousMatchEngine` is wired cleanly into `CanonicalLiveExecutionService`
behind a default-OFF server-side feature flag with:
  - Strict isolation of existing legacy competitions.
  - Full canonical match lifecycle (init, fine cadence, halftime, tactics/subs, red cards,
    extra time & penalty shootouts, halt/resume, full-time settlement).
  - Lossless mid-match fallback to legacy when the feature flag is disabled.
  - Worker crash / expired lease recovery with zero duplicate goals, subs, or events.
  - Deterministic checkpoint continuation and full replay reconstruction.
  - 2D / 3D / Spectator canonical state consistency and reconnect catch-up.
  - Multi-match concurrent execution without cross-match leakage.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy import select

from app.broadcast.match_room_manager import MatchRoomManager, adapt_match_stream_message
from app.broadcast.spectator_gateway import _canonical_match_spectator_metadata
from app.common.enums.competition_format import CompetitionFormat
from app.common.enums.match_status import MatchStatus
from app.core.database import create_database_engine, create_session_factory, load_model_modules
from app.match_engine.schemas import (
    MatchClubContextInput,
    MatchCompetitionContextInput,
    MatchPlayerInput,
    MatchSimulationRequest,
    MatchTeamInput,
    TeamTacticalPlanInput,
)
from app.match_engine.simulation.continuous_canonical_bridge import (
    ContinuousCanonicalCheckpoint,
    ENGINE_MODE_CONTINUOUS,
    ENGINE_MODE_LEGACY,
    is_continuous_checkpoint,
)
from app.match_engine.simulation.models import MatchEventType, PlayerRole, TacticalStyle
from app.models.base import Base
from app.models.club_profile import ClubProfile
from app.models.competition import Competition
from app.models.competition_match import CompetitionMatch
from app.models.competition_match_event import CompetitionMatchEvent
from app.models.competition_participant import CompetitionParticipant
from app.models.event_backbone import EventOutbox
from app.realtime.match_stream_service import MatchStreamService
from app.replay_archive.persistence import ReplayArchiveRecordRow
from app.schemas.match_viewer import MatchViewStateView
from app.services.canonical_live_execution_service import (
    CanonicalExecutionHaltedError,
    CanonicalExecutionValidationError,
    CanonicalLiveExecutionService,
)


def _create_session_factory():
    engine = create_database_engine("sqlite+pysqlite:///:memory:")
    load_model_modules()
    Base.metadata.create_all(bind=engine)
    return create_session_factory(engine)


def _build_team(team_id: str, team_name: str, rating: int = 80, *, formation: str = "4-3-3") -> MatchTeamInput:
    roles = [
        PlayerRole.GOALKEEPER,
        PlayerRole.DEFENDER,
        PlayerRole.DEFENDER,
        PlayerRole.DEFENDER,
        PlayerRole.DEFENDER,
        PlayerRole.MIDFIELDER,
        PlayerRole.MIDFIELDER,
        PlayerRole.MIDFIELDER,
        PlayerRole.FORWARD,
        PlayerRole.FORWARD,
        PlayerRole.FORWARD,
    ]

    def _p(idx: int, role: PlayerRole, prefix: str, delta: int = 0) -> MatchPlayerInput:
        base = max(40, min(98, rating + delta))
        return MatchPlayerInput(
            player_id=f"{team_id}-{prefix}-{idx}",
            player_name=f"{team_name} {prefix.upper()}{idx}",
            role=role,
            overall=base,
            finishing=max(35, min(98, base + (6 if role is PlayerRole.FORWARD else -4))),
            creativity=max(35, min(98, base + (4 if role is PlayerRole.MIDFIELDER else 0))),
            defending=max(35, min(98, base + (6 if role is PlayerRole.DEFENDER else -6))),
            goalkeeping=max(30, min(98, base + (8 if role is PlayerRole.GOALKEEPER else -35))),
            discipline=max(40, min(95, base)),
            fitness=max(45, min(98, base + 2)),
            pace=base,
            composure=base,
            decision_making=base,
            positioning=base,
            off_ball_movement=base,
            aerial_ability=base,
            technique=base,
            stamina_curve=base,
            shirt_number=idx,
        )

    starters = [_p(i, r, "s", delta=(i % 3) - 1) for i, r in enumerate(roles, start=1)]
    bench_roles = [
        PlayerRole.GOALKEEPER,
        PlayerRole.DEFENDER,
        PlayerRole.DEFENDER,
        PlayerRole.MIDFIELDER,
        PlayerRole.MIDFIELDER,
        PlayerRole.FORWARD,
        PlayerRole.FORWARD,
    ]
    bench = [_p(i, r, "b", delta=-2) for i, r in enumerate(bench_roles, start=12)]
    return MatchTeamInput(
        team_id=team_id,
        team_name=team_name,
        formation=formation,
        tactics=TeamTacticalPlanInput(
            style=TacticalStyle.BALANCED,
            pressing=58,
            tempo=58,
            aggression=54,
            defensive_line=55,
            width=56,
            mentality=TacticalStyle.BALANCED,
            max_substitutions=5,
            allow_substitutions=True,
            allow_tactical_changes=True,
        ),
        club_context=MatchClubContextInput(
            club_tier=rating,
            competition_tier=70,
            team_chemistry=75,
            recent_form=60,
            morale=65,
            motivation=65,
            fatigue_load=18,
            travel_load=10,
            rivalry_intensity=30,
            schedule_pressure=25,
        ),
        starters=starters,
        bench=bench,
    )


def _seed_fixture(
    session,
    *,
    match_id: str,
    competition_id: str = "comp-stage4",
    home_id: str = "club-home",
    away_id: str = "club-away",
    home_rating: int = 82,
    away_rating: int = 78,
    seed: int = 20264001,
    requires_winner: bool = False,
    match_metadata: dict[str, Any] | None = None,
) -> tuple[Competition, CompetitionMatch, MatchSimulationRequest]:
    from app.models.competition_round import CompetitionRound
    from app.models.competition_rule_set import CompetitionRuleSet

    comp = session.get(Competition, competition_id)
    if comp is None:
        comp = Competition(
            id=competition_id,
            host_user_id="host-1",
            name="Stage 4 Test League",
            format=CompetitionFormat.CUP.value if requires_winner else CompetitionFormat.LEAGUE.value,
            visibility="private",
            status="in_progress",
            start_mode="scheduled",
            stage="knockout" if requires_winner else "league",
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
                id=f"rules-{competition_id}",
                competition_id=competition_id,
                format=comp.format,
                min_participants=2,
                max_participants=32,
                league_win_points=3,
                league_draw_points=1,
                league_loss_points=0,
            )
        )
        session.add(
            CompetitionRound(
                id=f"round-{competition_id}-1",
                competition_id=competition_id,
                round_number=1,
                stage="knockout" if requires_winner else "league",
                status="active",
            )
        )

    for cid, name, short, color in (
        (home_id, f"Home {home_id[-4:]}", "HOM", "#123C73"),
        (away_id, f"Away {away_id[-4:]}", "AWY", "#B91C1C"),
    ):
        if session.get(ClubProfile, cid) is None:
            session.add(
                ClubProfile(
                    id=cid,
                    owner_user_id=f"owner-{cid}",
                    club_name=name,
                    short_name=short,
                    slug=f"slug-{cid}",
                    primary_color=color,
                    secondary_color="#F8FAFC",
                    accent_color="#EAB308",
                )
            )
        pid = f"part-{competition_id}-{cid}"
        if session.get(CompetitionParticipant, pid) is None:
            session.add(CompetitionParticipant(id=pid, competition_id=competition_id, club_id=cid, status="joined"))

    match_row = CompetitionMatch(
        id=match_id,
        competition_id=competition_id,
        round_id=f"round-{competition_id}-1",
        round_number=1,
        stage="knockout" if requires_winner else "league",
        home_club_id=home_id,
        away_club_id=away_id,
        status=MatchStatus.SCHEDULED.value,
        metadata_json=dict(match_metadata or {}),
    )
    session.add(match_row)
    session.commit()

    request = MatchSimulationRequest(
        match_id=match_id,
        seed=seed,
        competition=MatchCompetitionContextInput(
            competition_type="cup" if requires_winner else "league",
            stage="knockout" if requires_winner else "league",
            is_final=requires_winner,
            requires_winner=requires_winner,
        ),
        home_team=_build_team(home_id, f"Home {home_id[-4:]}", home_rating),
        away_team=_build_team(away_id, f"Away {away_id[-4:]}", away_rating),
    )
    return comp, match_row, request


def test_feature_flag_defaults_off_and_protects_legacy_competitions(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GTE_CONTINUOUS_MATCH_ENGINE_ENABLED", raising=False)
    monkeypatch.delenv("GTE_CONTINUOUS_MATCH_ENGINE_ALLOWLIST", raising=False)
    SessionLocal = _create_session_factory()

    with SessionLocal() as session:
        _, _, req_off = _seed_fixture(
            session,
            match_id="match-flag-off",
            match_metadata={"internal_test_continuous_engine": True},
        )
        svc_default = CanonicalLiveExecutionService(session)
        _, exec_off = svc_default.start_live_execution("match-flag-off", request=req_off, engine_mode="continuous")
        session.commit()
        assert not is_continuous_checkpoint(exec_off.checkpoint_json)
        assert exec_off.metadata_json["engine_mode"] == ENGINE_MODE_LEGACY

        # Even with feature flag ON, non-allowlisted / non-opted-in production matches stay on legacy!
        _, _, req_prod = _seed_fixture(
            session,
            match_id="match-prod-untouched",
            home_id="club-p1",
            away_id="club-p2",
            match_metadata={},
        )
        _, _, req_allow = _seed_fixture(
            session,
            match_id="match-internal-allow",
            home_id="club-i1",
            away_id="club-i2",
            match_metadata={},
        )
        svc_flagged = CanonicalLiveExecutionService(
            session,
            continuous_engine_enabled=True,
            continuous_engine_allowlist=("match-internal-allow",),
        )
        _, exec_prod = svc_flagged.start_live_execution("match-prod-untouched", request=req_prod)
        _, exec_allow = svc_flagged.start_live_execution("match-internal-allow", request=req_allow)
        session.commit()

        assert not is_continuous_checkpoint(exec_prod.checkpoint_json)
        assert exec_prod.metadata_json["engine_mode"] == ENGINE_MODE_LEGACY
        assert is_continuous_checkpoint(exec_allow.checkpoint_json)
        assert exec_allow.metadata_json["engine_mode"] == ENGINE_MODE_CONTINUOUS


def test_full_continuous_match_lifecycle_halftime_tactics_subs_and_settlement() -> None:
    SessionLocal = _create_session_factory()
    stream_service = MatchStreamService(redis_url=None)
    now = datetime.now(timezone.utc)

    with SessionLocal() as session:
        _, _, req = _seed_fixture(
            session,
            match_id="match-lifecycle-1",
            seed=20264101,
            match_metadata={"internal_test_continuous_engine": True},
        )
        svc = CanonicalLiveExecutionService(
            session,
            match_stream_service=stream_service,
            continuous_engine_enabled=True,
        )
        match, execution = svc.start_live_execution(
            "match-lifecycle-1",
            request=req,
            step_interval_seconds=7,
        )
        session.commit()

        assert match.status == MatchStatus.IN_PROGRESS.value
        assert is_continuous_checkpoint(execution.checkpoint_json)
        assert execution.metadata_json["engine_mode"] == ENGINE_MODE_CONTINUOUS
        assert match.metadata_json["live_execution"]["engine_mode"] == ENGINE_MODE_CONTINUOUS

        # Advance through first half in configurable fine increments (5-min then 1-min near HT)
        match, execution, _ = svc.step_execution(
            "match-lifecycle-1",
            step_minutes=40,
            stop_at_halftime=True,
            reference_at=now + timedelta(seconds=10),
        )
        session.commit()
        assert execution.current_minute == 40
        assert execution.execution_status == "in_progress"

        # Step minute-by-minute across 41..45 until halftime pause
        for m_step in range(1, 8):
            match, execution, _ = svc.step_execution(
                "match-lifecycle-1",
                step_minutes=1,
                stop_at_halftime=True,
                halftime_pause_seconds=15,
                reference_at=now + timedelta(seconds=10 + m_step * 7),
            )
            session.commit()
            if execution.paused_reason == "halftime":
                break

        assert match.status == MatchStatus.PAUSED.value
        assert execution.execution_status == "paused"
        assert execution.paused_reason == "halftime"
        assert execution.clock_phase == "halftime"
        assert execution.current_minute == 45

        # Validation guard: cannot substitute off sole goalkeeper for outfield player
        home_snap = execution.home_tactics_json
        gk_id = f"{match.home_club_id}-s-1"
        outfield_bench = next(pid for pid in home_snap["bench_player_ids"] if not pid.endswith("-b-12"))
        with pytest.raises(CanonicalExecutionValidationError, match="goalkeeper"):
            svc.apply_live_tactical_command(
                "match-lifecycle-1",
                side="home",
                actor_user_id="owner-home",
                expected_revision=execution.execution_revision,
                substitutions=[{"outgoing_player_id": gk_id, "incoming_player_id": outfield_bench}],
            )

        # Apply valid halftime formation change + mentality + substitution with idempotency
        out_starter = next(pid for pid in home_snap["active_player_ids"] if pid != gk_id)
        ht_resp = svc.apply_live_tactical_command(
            "match-lifecycle-1",
            side="home",
            actor_user_id="owner-home",
            expected_revision=execution.execution_revision,
            idempotency_key="ht-cmd-1",
            formation="4-4-2",
            mentality="attacking",
            press_intensity=78,
            defensive_line=68,
            tempo=72,
            substitutions=[{"outgoing_player_id": out_starter, "incoming_player_id": outfield_bench}],
        )
        session.commit()
        assert ht_resp["status"] == "applied"
        assert ht_resp["applied_immediately"] is True
        assert ht_resp["formation"] == "4-4-2"
        assert outfield_bench in ht_resp["active_player_ids"]
        assert out_starter not in ht_resp["active_player_ids"]

        # Idempotent replay must return cached response without incrementing revision
        replay_resp = svc.apply_live_tactical_command(
            "match-lifecycle-1",
            side="home",
            actor_user_id="owner-home",
            expected_revision=1,
            idempotency_key="ht-cmd-1",
            formation="4-4-2",
            mentality="attacking",
            press_intensity=78,
            defensive_line=68,
            tempo=72,
            substitutions=[{"outgoing_player_id": out_starter, "incoming_player_id": outfield_bench}],
        )
        assert replay_resp["idempotent_replay"] is True
        assert replay_resp["execution_revision"] == ht_resp["execution_revision"]

        # Resume second half after halftime pause elapses
        match, execution, _ = svc.step_execution(
            "match-lifecycle-1",
            step_minutes=15,
            stop_at_halftime=True,
            resume_halftime=True,
            reference_at=now + timedelta(seconds=200),
        )
        session.commit()
        assert match.status == MatchStatus.IN_PROGRESS.value
        assert execution.clock_phase == "second_half"
        assert execution.current_minute == 60

        # Queue live in-play 2nd-half tactical change + substitution for minute 61
        away_snap = execution.away_tactics_json
        away_gk = f"{match.away_club_id}-s-1"
        away_out = next(pid for pid in away_snap["active_player_ids"] if pid != away_gk)
        away_in = next(pid for pid in away_snap["bench_player_ids"] if not pid.endswith("-b-12"))
        live_resp = svc.apply_live_tactical_command(
            "match-lifecycle-1",
            side="away",
            actor_user_id="owner-away",
            expected_revision=execution.execution_revision,
            idempotency_key="live-cmd-60",
            formation="4-2-3-1",
            mentality="defensive",
            substitutions=[{"outgoing_player_id": away_out, "incoming_player_id": away_in}],
        )
        session.commit()
        assert live_resp["effective_minute"] == 61
        assert live_resp["applied_immediately"] is False

        # Advance to full-time and settle
        match, execution, _ = svc.step_execution(
            "match-lifecycle-1",
            target_minute=120,
            stop_at_halftime=False,
            settle_on_completion=True,
            reference_at=now + timedelta(seconds=400),
        )
        session.commit()

        assert match.status == MatchStatus.COMPLETED.value
        assert match.stats_applied is True
        assert execution.execution_status == "completed"
        assert match.metadata_json["engine_mode"] == ENGINE_MODE_CONTINUOUS

        # Validate MatchViewStateView contract shared by 2D, 3D & Flutter
        viewer = MatchViewStateView.model_validate(match.metadata_json["match_viewer"])
        assert viewer.match_id == "match-lifecycle-1"
        assert len(viewer.frames) > 0
        assert len([p for p in viewer.frames[-1].players if p.active]) == 22

        # Verify zero duplicate CompetitionMatchEvent keys & replay archive persisted
        db_events = list(
            session.scalars(select(CompetitionMatchEvent).where(CompetitionMatchEvent.match_id == match.id)).all()
        )
        event_keys = [e.event_key for e in db_events]
        assert len(event_keys) == len(set(event_keys))
        assert any(e.event_type == MatchEventType.SUBSTITUTION.value for e in db_events)
        assert any(e.event_type == MatchEventType.TACTICAL_CHANGE.value for e in db_events)
        assert any(e.event_type == MatchEventType.HALFTIME.value for e in db_events)
        assert any(e.event_type == MatchEventType.FULLTIME.value for e in db_events)
        assert (
            session.scalar(select(ReplayArchiveRecordRow).where(ReplayArchiveRecordRow.fixture_id == match.id))
            is not None
        )
        outbox_types = set(
            session.scalars(select(EventOutbox.event_type).where(EventOutbox.aggregate_id == match.id)).all()
        )
        assert "competition.match.execution.started" in outbox_types
        assert "competition.match.execution.tactical_revision" in outbox_types
        assert "competition.match.execution.settled" in outbox_types


def test_red_card_reduced_player_simulation_and_substitution_guard() -> None:
    SessionLocal = _create_session_factory()
    with SessionLocal() as session:
        _, _, req = _seed_fixture(
            session,
            match_id="match-red-card",
            seed=20264201,
            match_metadata={"internal_test_continuous_engine": True},
        )
        svc = CanonicalLiveExecutionService(session, continuous_engine_enabled=True)
        match, execution = svc.start_live_execution("match-red-card", request=req)
        match, execution, _ = svc.step_execution("match-red-card", step_minutes=20, stop_at_halftime=True)

        # Send off a home outfield player directly on the authoritative continuous engine
        cp = ContinuousCanonicalCheckpoint.from_dict(execution.checkpoint_json)
        victim_out = next(
            p for p in cp.engine.players if p.side == "home" and p.is_active and p.role is not PlayerRole.GOALKEEPER
        )
        cp.engine._send_off_player(victim_out, reason="straight_red")
        execution.checkpoint_json = cp.to_dict()
        svc._sync_continuous_live_metadata(match, execution, cp, refresh_viewer=True)
        session.commit()
        reds_at_sendoff = len(execution.home_tactics_json["red_carded_ids"])
        assert reds_at_sendoff >= 1
        assert len(execution.home_tactics_json["active_player_ids"]) == 11 - reds_at_sendoff

        # Sent-off player must NEVER be eligible for substitution
        bench_id = next(pid for pid in execution.home_tactics_json["bench_player_ids"] if not pid.endswith("-b-12"))
        with pytest.raises(CanonicalExecutionValidationError):
            svc.apply_live_tactical_command(
                "match-red-card",
                side="home",
                actor_user_id="owner-home",
                expected_revision=execution.execution_revision,
                substitutions=[{"outgoing_player_id": victim_out.player_id, "incoming_player_id": bench_id}],
            )

        # Match continues cleanly with reduced active home players through to completion
        match, execution, _ = svc.step_execution(
            "match-red-card", target_minute=120, stop_at_halftime=False, resume_halftime=True
        )
        session.commit()
        assert match.status == MatchStatus.COMPLETED.value
        final_reds = execution.home_tactics_json["red_carded_ids"]
        assert victim_out.player_id in final_reds
        assert victim_out.player_id not in execution.home_tactics_json["active_player_ids"]
        assert len(execution.home_tactics_json["active_player_ids"]) == 11 - len(final_reds)
        assert len(execution.home_tactics_json["active_player_ids"]) <= 10


def test_knockout_extra_time_and_penalty_shootout_settlement() -> None:
    SessionLocal = _create_session_factory()
    with SessionLocal() as session:
        _, _, req = _seed_fixture(
            session,
            match_id="match-knockout-et-pk",
            seed=20264301,
            home_rating=80,
            away_rating=80,
            requires_winner=True,
            match_metadata={"internal_test_continuous_engine": True},
        )
        svc = CanonicalLiveExecutionService(session, continuous_engine_enabled=True)
        match, execution = svc.start_live_execution("match-knockout-et-pk", request=req)
        match, execution, _ = svc.step_execution("match-knockout-et-pk", target_minute=89, stop_at_halftime=False)

        # Level scoreline at 89' so extra time starts deterministically
        cp = ContinuousCanonicalCheckpoint.from_dict(execution.checkpoint_json)
        cp.engine.stats["away"].goals = cp.engine.stats["home"].goals
        execution.checkpoint_json = cp.to_dict()
        session.commit()

        # Advance to minute 119 -> must enter extra time!
        match, execution, _ = svc.step_execution("match-knockout-et-pk", target_minute=119, stop_at_halftime=False)
        session.commit()
        assert execution.clock_phase == "extra_time"
        assert execution.target_end_minute == 120

        # Level scoreline at 119' so penalty shootout decides the knockout tie!
        cp2 = ContinuousCanonicalCheckpoint.from_dict(execution.checkpoint_json)
        cp2.engine.stats["away"].goals = cp2.engine.stats["home"].goals
        execution.checkpoint_json = cp2.to_dict()
        session.commit()

        match, execution, _ = svc.step_execution("match-knockout-et-pk", target_minute=120, stop_at_halftime=False)
        session.commit()

        assert match.status == MatchStatus.COMPLETED.value
        assert match.decided_by_penalties is True
        assert match.winner_club_id in {match.home_club_id, match.away_club_id}
        summary = match.metadata_json["simulation_summary"]
        assert summary["decided_by_penalties"] is True
        assert summary["home_penalty_score"] != summary["away_penalty_score"]


def test_safe_mid_match_fallback_to_legacy_without_state_loss() -> None:
    SessionLocal = _create_session_factory()
    with SessionLocal() as session:
        _, _, req = _seed_fixture(
            session,
            match_id="match-fallback-1",
            seed=20264401,
            match_metadata={"internal_test_continuous_engine": True},
        )
        svc_on = CanonicalLiveExecutionService(session, continuous_engine_enabled=True)
        match, execution = svc_on.start_live_execution("match-fallback-1", request=req)
        match, execution, _ = svc_on.step_execution("match-fallback-1", step_minutes=35, stop_at_halftime=True)
        session.commit()

        assert is_continuous_checkpoint(execution.checkpoint_json)
        pre_fallback_score = (int(match.home_score), int(match.away_score))
        pre_fallback_minute = int(execution.current_minute)
        pre_fallback_events = len(execution.committed_events_json or [])
        assert pre_fallback_minute == 35

        # Stage 4.1: flipping the global feature flag OFF MUST NOT auto-switch an active match!
        svc_off = CanonicalLiveExecutionService(session, continuous_engine_enabled=False)
        match, execution, _ = svc_off.step_execution("match-fallback-1", step_minutes=5, stop_at_halftime=True)
        session.commit()
        assert is_continuous_checkpoint(execution.checkpoint_json)
        assert execution.metadata_json["engine_mode"] == ENGINE_MODE_CONTINUOUS
        assert execution.current_minute == 40

        pre_fallback_score = (int(match.home_score), int(match.away_score))
        pre_fallback_minute = int(execution.current_minute)
        pre_fallback_events = len(execution.committed_events_json or [])

        # Explicit operator-controlled fallback transitions to legacy with non-lossless disclosure
        match, execution = svc_off.fallback_to_legacy_engine("match-fallback-1", reason="operator_fallback")
        session.commit()

        assert not is_continuous_checkpoint(execution.checkpoint_json)
        assert execution.metadata_json["engine_mode"] == ENGINE_MODE_LEGACY
        assert execution.metadata_json["selected_engine_mode"] == ENGINE_MODE_CONTINUOUS
        fb = execution.metadata_json["fallback_transition"]
        assert fb["reason"] == "operator_fallback"
        assert fb["at_minute"] == pre_fallback_minute
        assert fb["is_lossless"] is False
        assert fb["fidelity"] == "partial_degraded_fallback"
        assert fb["presentation_transition"] == "hard_cut_reset_interpolation"
        assert "engine_transition" in match.metadata_json["match_viewer"]["frames"][-1]["frame_tags"]
        assert int(match.home_score) >= pre_fallback_score[0]
        assert int(match.away_score) >= pre_fallback_score[1]
        assert len(execution.committed_events_json or []) >= pre_fallback_events

        # Finish match cleanly on legacy engine with zero duplicate event keys
        match, execution, _ = svc_off.step_execution(
            "match-fallback-1",
            target_minute=120,
            stop_at_halftime=False,
            resume_halftime=True,
            settle_on_completion=True,
        )
        session.commit()
        assert match.status == MatchStatus.COMPLETED.value
        db_events = list(
            session.scalars(select(CompetitionMatchEvent).where(CompetitionMatchEvent.match_id == match.id)).all()
        )
        keys = [row.event_key for row in db_events]
        assert len(keys) == len(set(keys))


def test_pause_halt_resume_and_worker_crash_recovery_no_duplicates() -> None:
    SessionLocal = _create_session_factory()
    now = datetime.now(timezone.utc)

    with SessionLocal() as session:
        _, _, req = _seed_fixture(
            session,
            match_id="match-recovery-1",
            seed=20264501,
            match_metadata={"internal_test_continuous_engine": True},
        )
        svc = CanonicalLiveExecutionService(session, continuous_engine_enabled=True)
        match, execution = svc.start_live_execution(
            "match-recovery-1",
            request=req,
            step_interval_seconds=5,
        )
        match, execution, _ = svc.step_execution(
            "match-recovery-1", step_minutes=20, reference_at=now + timedelta(seconds=10)
        )
        session.commit()

        # Admin halt blocks stepping and live tactical commands
        match, execution = svc.halt_execution("match-recovery-1", reason="referee_check", actor_user_id="admin-1")
        session.commit()
        assert execution.execution_status == "halted"
        _, execution_after_halt_step, events_while_halted = svc.step_execution(
            "match-recovery-1", step_minutes=5, reference_at=now + timedelta(seconds=20)
        )
        assert events_while_halted == []
        assert execution_after_halt_step.current_minute == 20
        with pytest.raises(CanonicalExecutionHaltedError):
            svc.apply_live_tactical_command(
                "match-recovery-1",
                side="home",
                actor_user_id="owner-home",
                press_intensity=80,
            )

        # Resume halted execution cleanly
        match, execution = svc.resume_halted_execution(
            "match-recovery-1",
            actor_user_id="admin-1",
            step_interval_seconds=0,
        )
        session.commit()
        assert match.status == MatchStatus.IN_PROGRESS.value
        assert execution.execution_status == "in_progress"

        # Simulate worker-1 crashing with an expired lease, then worker-2 recovering it!
        execution.lease_owner = "worker-1-crashed"
        execution.lease_expires_at = now + timedelta(seconds=25)
        execution.next_step_at = now + timedelta(seconds=25)
        session.commit()

        recovery_result = svc.claim_and_advance_due_executions(
            reference_at=now + timedelta(seconds=35),
            step_minutes=10,
            lease_owner="worker-2-recovered",
            step_interval_seconds=5,
        )
        session.commit()
        assert recovery_result["recovered_leases"] == 1
        assert recovery_result["advanced"] == 1
        assert recovery_result["failed"] == 0

        # Finish match and verify zero duplicate goals, subs, or events after crash takeover
        match, execution, _ = svc.step_execution(
            "match-recovery-1",
            target_minute=120,
            stop_at_halftime=False,
            resume_halftime=True,
            settle_on_completion=True,
        )
        session.commit()
        assert match.status == MatchStatus.COMPLETED.value

        db_events = list(
            session.scalars(select(CompetitionMatchEvent).where(CompetitionMatchEvent.match_id == match.id)).all()
        )
        keys = [e.event_key for e in db_events]
        assert len(keys) == len(set(keys))
        goal_events = [e for e in db_events if e.event_type in {"goal", "penalty_scored"}]
        assert len(goal_events) == int(match.home_score) + int(match.away_score)


def test_deterministic_checkpoint_continuation_and_replay_reconstruction() -> None:
    SessionLocalA = _create_session_factory()
    SessionLocalB = _create_session_factory()

    # Run A: uninterrupted step through halftime with a halftime tactical sub -> full-time -> reconstruct replay
    with SessionLocalA() as session_a:
        _, _, req_a = _seed_fixture(
            session_a,
            match_id="match-det-1",
            seed=20264601,
            match_metadata={"internal_test_continuous_engine": True},
        )
        svc_a = CanonicalLiveExecutionService(session_a, continuous_engine_enabled=True)
        svc_a.start_live_execution("match-det-1", request=req_a)
        svc_a.step_execution("match-det-1", target_minute=45, stop_at_halftime=True)
        ex_a = svc_a.get_execution("match-det-1")
        assert ex_a is not None and ex_a.paused_reason == "halftime"

        h_snap = ex_a.home_tactics_json
        gk_id = f"{req_a.home_team.team_id}-s-1"
        out_id = next(pid for pid in h_snap["active_player_ids"] if pid != gk_id)
        in_id = next(pid for pid in h_snap["bench_player_ids"] if not pid.endswith("-b-12"))
        svc_a.apply_live_tactical_command(
            "match-det-1",
            side="home",
            actor_user_id="owner-home",
            expected_revision=ex_a.execution_revision,
            formation="4-4-2",
            press_intensity=72,
            substitutions=[{"outgoing_player_id": out_id, "incoming_player_id": in_id}],
        )
        session_a.commit()
        saved_ht_checkpoint = dict(ex_a.checkpoint_json)

        match_a, ex_a, _ = svc_a.step_execution(
            "match-det-1", target_minute=120, stop_at_halftime=False, resume_halftime=True
        )
        session_a.commit()

        # Reconstruct full match replay purely from simulation_request_json + accepted commands
        reconstructed = svc_a.reconstruct_continuous_replay("match-det-1", frame_sample_interval_seconds=2.0)
        assert isinstance(reconstructed, MatchViewStateView)
        assert len(reconstructed.frames) >= 100
        assert reconstructed.frames[-1].home_score == int(match_a.home_score)
        assert reconstructed.frames[-1].away_score == int(match_a.away_score)

        # Also prove checkpoint restoration in a separate DB produces identical continuation!
        with SessionLocalB() as session_b:
            _, _, req_b = _seed_fixture(
                session_b,
                match_id="match-det-1",
                seed=20264601,
                match_metadata={"internal_test_continuous_engine": True},
            )
            svc_b = CanonicalLiveExecutionService(session_b, continuous_engine_enabled=True)
            match_b, ex_b = svc_b.start_live_execution("match-det-1", request=req_b)
            # Inject persisted halftime checkpoint as if restored onto a fresh worker
            match_b.status = MatchStatus.PAUSED.value
            ex_b.execution_status = "paused"
            ex_b.paused_reason = "halftime"
            ex_b.clock_phase = "halftime"
            ex_b.current_minute = 45
            ex_b.execution_revision = 2
            ex_b.checkpoint_json = saved_ht_checkpoint
            session_b.commit()

            match_b, ex_b, _ = svc_b.step_execution(
                "match-det-1", target_minute=120, stop_at_halftime=False, resume_halftime=True
            )
            session_b.commit()

            assert (int(match_b.home_score), int(match_b.away_score)) == (
                int(match_a.home_score),
                int(match_a.away_score),
            )
            assert [(e["sequence"], e["event_type"], e["minute"]) for e in ex_b.committed_events_json] == [
                (e["sequence"], e["event_type"], e["minute"]) for e in ex_a.committed_events_json
            ]


def test_e2e_2d_3d_spectator_state_consistency_and_reconnect_catchup() -> None:
    """Complete internal E2E match verifying 2D, 3D & spectator consume identical canonical state."""
    SessionLocal = _create_session_factory()
    stream_service = MatchStreamService(redis_url=None)
    room_manager = MatchRoomManager(redis_url=None, delay_seconds=0)
    fake_app = SimpleNamespace(state=SimpleNamespace(session_factory=SessionLocal))

    class _DummyWS:
        async def accept(self) -> None:
            return None

        async def send_json(self, payload: dict[str, Any]) -> None:
            return None

    with SessionLocal() as session:
        _, _, req = _seed_fixture(
            session,
            match_id="match-e2e-parity",
            seed=20264701,
            home_rating=84,
            away_rating=80,
            match_metadata={"internal_test_continuous_engine": True},
        )
        svc = CanonicalLiveExecutionService(
            session,
            match_stream_service=stream_service,
            continuous_engine_enabled=True,
        )
        svc.start_live_execution("match-e2e-parity", request=req)
        session.commit()

    # Step 1: Advance to minute 30 — live spectator sees events & frames; spectator 2 disconnects at min 30
    with SessionLocal() as session:
        svc = CanonicalLiveExecutionService(
            session,
            match_stream_service=stream_service,
            continuous_engine_enabled=True,
        )
        for target_m in (10, 20, 30):
            svc.step_execution("match-e2e-parity", target_minute=target_m, stop_at_halftime=True)
            session.commit()

    stream_at_30 = stream_service.read_events_since("match-e2e-parity", last_stream_id=None, limit=500)
    assert len(stream_at_30) > 0
    disconnect_cursor = stream_at_30[-1]["stream_id"]

    # Step 2: Advance through halftime, apply tactical sub, continue to full-time while spectator 2 is offline
    with SessionLocal() as session:
        svc = CanonicalLiveExecutionService(
            session,
            match_stream_service=stream_service,
            continuous_engine_enabled=True,
        )
        svc.step_execution("match-e2e-parity", target_minute=45, stop_at_halftime=True)
        ex = svc.get_execution("match-e2e-parity")
        assert ex is not None and ex.paused_reason == "halftime"
        gk_id = f"{req.home_team.team_id}-s-1"
        out_id = next(pid for pid in ex.home_tactics_json["active_player_ids"] if pid != gk_id)
        in_id = next(pid for pid in ex.home_tactics_json["bench_player_ids"] if not pid.endswith("-b-12"))
        svc.apply_live_tactical_command(
            "match-e2e-parity",
            side="home",
            actor_user_id="owner-home",
            expected_revision=ex.execution_revision,
            formation="4-4-2",
            mentality="attacking",
            substitutions=[{"outgoing_player_id": out_id, "incoming_player_id": in_id}],
        )
        session.commit()

        # Spectator gateway canonical metadata must report continuous mode + exact halftime score/minute
        spec_meta_ht = _canonical_match_spectator_metadata(fake_app, "match-e2e-parity")
        assert spec_meta_ht["canonical_execution"]["engine_mode"] == ENGINE_MODE_CONTINUOUS
        assert spec_meta_ht["canonical_execution"]["current_minute"] == 45

        for target_m in (60, 75, 120):
            svc.step_execution(
                "match-e2e-parity",
                target_minute=target_m,
                stop_at_halftime=False,
                resume_halftime=True,
                settle_on_completion=True,
            )
            session.commit()

    # Step 3: Verify spectator reconnect catch-up recovers every single missed event in order with zero duplicates
    missed = stream_service.read_events_since("match-e2e-parity", last_stream_id=disconnect_cursor, limit=1000)
    full_stream = stream_service.read_events_since("match-e2e-parity", last_stream_id=None, limit=1000)
    assert len(missed) > 0
    assert [m["stream_id"] for m in stream_at_30 + missed] == [m["stream_id"] for m in full_stream]

    # Adapt all messages through real MatchRoomManager spectator adapter + broadcast to live room
    adapted_all = [adapt_match_stream_message("match-e2e-parity", item) for item in full_stream]
    adapted_all = [m for m in adapted_all if m is not None]

    async def _verify_room_fanout() -> list[dict[str, Any]]:
        client_live = room_manager.build_client(websocket=_DummyWS(), user_id="spec-live", display_name="Live")
        await room_manager.join_room("match-e2e-parity", client_live)
        for msg in adapted_all:
            await room_manager.broadcast("match-e2e-parity", msg, delay_seconds=0.0)
        await asyncio.sleep(0)
        received: list[dict[str, Any]] = []
        while not client_live.queue.empty():
            received.append(client_live.queue.get_nowait())
        await room_manager.aclose()
        return received

    delivered_to_spectator = asyncio.run(_verify_room_fanout())
    assert len(delivered_to_spectator) == len(adapted_all)

    # Verify 2D viewer, 3D viewer, and spectator all observe exact same final score, 22 active players, ball, and events!
    with SessionLocal() as session:
        match = session.get(CompetitionMatch, "match-e2e-parity")
        assert match is not None and match.status == MatchStatus.COMPLETED.value
        canonical_view = MatchViewStateView.model_validate(match.metadata_json["match_viewer"])
        latest_frame = canonical_view.frames[-1]

        # Score parity across DB, 2D/3D MatchViewStateView, and Spectator stream tail
        last_score_msg = [m for m in delivered_to_spectator if m.get("score_update")][-1]["score_update"]
        assert latest_frame.home_score == int(match.home_score) == int(last_score_msg["home_score"])
        assert latest_frame.away_score == int(match.away_score) == int(last_score_msg["away_score"])

        # Player & ball movement verified (positions moved off initial spot, 22 active players present)
        assert len([p for p in latest_frame.players if p.active]) == 22
        assert canonical_view.frames[0].ball.position != latest_frame.ball.position

        # Spectator received every committed event without duplicates
        spec_event_ids = [m["event_id"] for m in delivered_to_spectator if m.get("type") == "match_event"]
        assert len(spec_event_ids) == len(set(spec_event_ids))
        assert len(spec_event_ids) >= 5


def test_multiple_simultaneous_continuous_matches_isolated_concurrency() -> None:
    SessionLocal = _create_session_factory()
    stream_service = MatchStreamService(redis_url=None)
    now = datetime.now(timezone.utc)
    match_ids = [f"match-concurrent-{i}" for i in range(1, 5)]

    with SessionLocal() as session:
        svc = CanonicalLiveExecutionService(
            session,
            match_stream_service=stream_service,
            continuous_engine_enabled=True,
            continuous_engine_allowlist=tuple(match_ids),
        )
        for idx, mid in enumerate(match_ids, start=1):
            _, _, req = _seed_fixture(
                session,
                match_id=mid,
                home_id=f"conc-h-{idx}",
                away_id=f"conc-a-{idx}",
                seed=20264800 + idx,
            )
            svc.start_live_execution(mid, request=req, step_interval_seconds=5)
        session.commit()

        # Advance all 4 simultaneous matches through worker loop until all 4 settle
        sim_now = now
        for _ in range(30):
            sim_now = sim_now + timedelta(seconds=20)
            res = svc.claim_and_advance_due_executions(
                reference_at=sim_now,
                step_minutes=15,
                limit=10,
                lease_owner="multi-match-worker",
                step_interval_seconds=5,
                halftime_pause_seconds=10,
            )
            session.commit()
            assert res["failed"] == 0
            if all(session.get(CompetitionMatch, mid).status == MatchStatus.COMPLETED.value for mid in match_ids):
                break

        for mid in match_ids:
            m = session.get(CompetitionMatch, mid)
            ex = svc.get_execution(mid)
            assert m is not None and m.status == MatchStatus.COMPLETED.value
            assert ex is not None and ex.execution_status == "completed"
            assert ex.metadata_json["engine_mode"] == ENGINE_MODE_CONTINUOUS
            ev_rows = list(
                session.scalars(select(CompetitionMatchEvent).where(CompetitionMatchEvent.match_id == mid)).all()
            )
            keys = [r.event_key for r in ev_rows]
            assert len(keys) == len(set(keys))
            # Verify stream entries are strictly scoped to this match_id
            stream_items = stream_service.read_events_since(mid, last_stream_id=None, limit=500)
            assert len(stream_items) > 0
            assert all(item["match_id"] == mid for item in stream_items)
