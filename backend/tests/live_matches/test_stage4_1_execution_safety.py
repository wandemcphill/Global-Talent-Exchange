"""Stage 4.1 — Execution Safety, Immutable Engine Persistence & Fallback Hardening Tests.

Proves:
  1. Turning the global feature flag OFF prevents *new* continuous matches.
  2. Existing continuous matches continue and complete using their persisted engine & version.
  3. Worker restart restores the exact persisted engine & version without corruption.
  4. Match scores, events, lineups, tactical instructions, cards, injuries & subs stay consistent.
  5. Zero duplicate event keys across restarts, emergency pause/resume, and explicit fallback.
  6. Emergency pause & recovery clear leases, halt stepping, and preserve exact state.
  7. Public routes & request schemas cannot opt ordinary production fixtures into continuous mode.
  8. Explicit fallback documents non-lossless fidelity (`is_lossless=False`) and tags frames.
"""

from __future__ import annotations

from copy import deepcopy
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.broadcast.match_room_manager import adapt_match_stream_message
from app.broadcast.spectator_gateway import _canonical_match_spectator_metadata
from app.realtime.match_stream_service import MatchStreamService
from app.common.enums.competition_format import CompetitionFormat
from app.common.enums.match_status import MatchStatus
from app.core.database import create_database_engine, create_session_factory, load_model_modules
from app.match_engine.schemas import MatchCompetitionContextInput, MatchSimulationRequest
from app.match_engine.simulation.continuous_canonical_bridge import (
    ENGINE_MODE_CONTINUOUS,
    ENGINE_MODE_LEGACY,
    FALLBACK_FIDELITY_PARTIAL,
    FALLBACK_NOT_PRESERVED_FIELDS,
    FALLBACK_PRESERVED_FIELDS,
    LEGACY_ENGINE_VERSION,
    ContinuousCanonicalCheckpoint,
    is_continuous_checkpoint,
)
from app.common.enums.competition_type import CompetitionType
from app.match_engine.simulation.continuous_engine import (
    CONTINUOUS_ENGINE_VERSION,
    ContinuousEngineCheckpointVersionError,
)
from app.models.base import Base
from app.models.club_profile import ClubProfile
from app.models.competition import Competition
from app.models.competition_match import CompetitionMatch
from app.models.competition_match_event import CompetitionMatchEvent
from app.models.competition_participant import CompetitionParticipant
from app.models.competition_round import CompetitionRound
from app.models.competition_rule_set import CompetitionRuleSet
from app.services.canonical_live_execution_service import (
    CanonicalExecutionConflictError,
    CanonicalLiveExecutionService,
)
from tests.live_matches.test_stage4_canonical_continuous_integration import _build_team


def _create_sf():
    load_model_modules()
    engine = create_database_engine("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    return create_session_factory(engine)


class _RecordingMatchStreamService:
    """Capture normalized match stream envelopes without opening a Redis connection."""

    def __init__(self) -> None:
        self.builder = MatchStreamService(redis_url=None)
        self.messages: list[dict] = []

    def publish_event(self, match_id: str, event: dict) -> dict:
        envelope = self.builder.build_stream_message(match_id, event)
        self.messages.append(envelope)
        return envelope


def _seed(
    session,
    *,
    match_id: str,
    seed: int = 20264101,
    metadata: dict | None = None,
) -> tuple[CompetitionMatch, MatchSimulationRequest]:
    comp = Competition(
        id=f"comp-{match_id}",
        host_user_id="host-41",
        name=f"Stage 4.1 {match_id}",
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
            id=f"rules-{match_id}",
            competition_id=comp.id,
            format=comp.format,
            min_participants=2,
            max_participants=16,
            league_win_points=3,
            league_draw_points=1,
            league_loss_points=0,
        )
    )
    session.add(
        CompetitionRound(
            id=f"r-{match_id}",
            competition_id=comp.id,
            round_number=1,
            stage="league",
            status="active",
        )
    )
    h_club = ClubProfile(
        id=f"h-{match_id}",
        owner_user_id=f"owner-h-{match_id}",
        club_name="Harbor City",
        short_name="HBC",
        slug=f"h-{match_id}",
        primary_color="#0F172A",
        secondary_color="#F8FAFC",
        accent_color="#38BDF8",
    )
    a_club = ClubProfile(
        id=f"a-{match_id}",
        owner_user_id=f"owner-a-{match_id}",
        club_name="Ridge Athletic",
        short_name="RGA",
        slug=f"a-{match_id}",
        primary_color="#991B1B",
        secondary_color="#FFFFFF",
        accent_color="#FBBF24",
    )
    session.add_all([h_club, a_club])
    session.add_all(
        [
            CompetitionParticipant(id=f"ph-{match_id}", competition_id=comp.id, club_id=h_club.id, status="joined"),
            CompetitionParticipant(id=f"pa-{match_id}", competition_id=comp.id, club_id=a_club.id, status="joined"),
        ]
    )
    match = CompetitionMatch(
        id=match_id,
        competition_id=comp.id,
        round_id=f"r-{match_id}",
        round_number=1,
        stage="league",
        home_club_id=h_club.id,
        away_club_id=a_club.id,
        status=MatchStatus.SCHEDULED.value,
        metadata_json=dict(metadata or {}),
    )
    session.add(match)
    session.commit()
    req = MatchSimulationRequest(
        match_id=match_id,
        seed=seed,
        competition=MatchCompetitionContextInput(
            competition_type=CompetitionType.LEAGUE,
            stage="league",
            is_final=False,
            requires_winner=False,
        ),
        home_team=_build_team(h_club.id, h_club.club_name, 81),
        away_team=_build_team(a_club.id, a_club.club_name, 79),
    )
    return match, req


def test_flag_off_blocks_new_continuous_matches_even_with_opt_in_metadata() -> None:
    sf = _create_sf()
    with sf() as session:
        _, req = _seed(
            session,
            match_id="s41-new-blocked",
            metadata={"internal_test_continuous_engine": True, "engine_mode": ENGINE_MODE_CONTINUOUS},
        )
        svc_off = CanonicalLiveExecutionService(session, continuous_engine_enabled=False)
        _, execution = svc_off.start_live_execution(
            "s41-new-blocked",
            request=req,
            engine_mode=ENGINE_MODE_CONTINUOUS,
        )
        session.commit()

        assert not is_continuous_checkpoint(execution.checkpoint_json)
        meta = execution.metadata_json
        assert meta["engine_mode"] == ENGINE_MODE_LEGACY
        assert meta["engine_version"] == LEGACY_ENGINE_VERSION
        assert meta["selected_engine_mode"] == ENGINE_MODE_LEGACY
        assert meta["selected_engine_version"] == LEGACY_ENGINE_VERSION
        assert meta["engine_selection_locked"] is True


def test_active_continuous_match_persists_engine_after_flag_turns_off_and_worker_restart() -> None:
    sf = _create_sf()
    with sf() as session:
        _, req_active = _seed(
            session,
            match_id="s41-active-cont",
            seed=20264111,
            metadata={"internal_test_continuous_engine": True},
        )
        _, req_new = _seed(
            session,
            match_id="s41-subsequent-new",
            seed=20264112,
            metadata={"internal_test_continuous_engine": True},
        )

        # Start first match while flag is ON
        svc_on = CanonicalLiveExecutionService(session, continuous_engine_enabled=True)
        match, ex = svc_on.start_live_execution("s41-active-cont", request=req_active)
        assert is_continuous_checkpoint(ex.checkpoint_json)
        assert ex.metadata_json["selected_engine_mode"] == ENGINE_MODE_CONTINUOUS
        assert ex.metadata_json["selected_engine_version"] == CONTINUOUS_ENGINE_VERSION
        assert ex.metadata_json["engine_selection_locked"] is True
        match, ex, _ = svc_on.step_execution("s41-active-cont", step_minutes=20, stop_at_halftime=True)
        session.commit()

    # Simulate complete worker restart with global feature flag switched OFF
    with sf() as restarted_session:
        svc_off = CanonicalLiveExecutionService(restarted_session, continuous_engine_enabled=False)

        # 1. A NEW match started now MUST land on legacy
        _, new_ex = svc_off.start_live_execution("s41-subsequent-new", request=req_new)
        assert not is_continuous_checkpoint(new_ex.checkpoint_json)
        assert new_ex.metadata_json["selected_engine_mode"] == ENGINE_MODE_LEGACY

        # 2. The EXISTING active match MUST continue on its persisted continuous engine & version
        match, ex, _ = svc_off.step_execution("s41-active-cont", step_minutes=25, stop_at_halftime=True)
        assert is_continuous_checkpoint(ex.checkpoint_json)
        assert ex.metadata_json["engine_mode"] == ENGINE_MODE_CONTINUOUS
        assert ex.metadata_json["engine_version"] == CONTINUOUS_ENGINE_VERSION
        assert ex.metadata_json["selected_engine_mode"] == ENGINE_MODE_CONTINUOUS
        assert match.metadata_json["live_execution"]["engine_version"] == CONTINUOUS_ENGINE_VERSION

        # 3. Live tactical command + substitution at halftime also stays on persisted continuous engine
        h_snap = ex.home_tactics_json
        out_id = next(pid for pid in h_snap["active_player_ids"] if not pid.endswith("-s-1"))
        in_id = next(pid for pid in h_snap["bench_player_ids"] if not pid.endswith("-b-12"))
        resp = svc_off.apply_live_tactical_command(
            "s41-active-cont",
            side="home",
            actor_user_id="owner-h-s41-active-cont",
            expected_revision=ex.execution_revision,
            idempotency_key="s41-ht-sub",
            formation="4-4-2",
            mentality="attacking",
            instructions=["high_press", "early_crosses"],
            substitutions=[{"outgoing_player_id": out_id, "incoming_player_id": in_id}],
        )
        assert resp["status"] == "applied"
        assert is_continuous_checkpoint(ex.checkpoint_json)
        assert ex.metadata_json["engine_mode"] == ENGINE_MODE_CONTINUOUS

        # 4. Finish on persisted continuous engine with zero duplicate event keys
        match, ex, _ = svc_off.step_execution(
            "s41-active-cont",
            target_minute=120,
            stop_at_halftime=False,
            resume_halftime=True,
            settle_on_completion=True,
        )
        restarted_session.commit()

        assert match.status == MatchStatus.COMPLETED.value
        assert is_continuous_checkpoint(ex.checkpoint_json)
        assert ex.metadata_json["selected_engine_version"] == CONTINUOUS_ENGINE_VERSION
        assert in_id in ex.home_tactics_json["active_player_ids"]
        assert out_id not in ex.home_tactics_json["active_player_ids"]
        db_events = list(
            restarted_session.scalars(
                select(CompetitionMatchEvent).where(CompetitionMatchEvent.match_id == match.id)
            ).all()
        )
        keys = [row.event_key for row in db_events]
        assert len(keys) == len(set(keys))


def test_emergency_pause_and_recovery_preserve_engine_state_and_block_competing_workers() -> None:
    sf = _create_sf()
    now = datetime.now(timezone.utc)
    with sf() as session:
        _, req = _seed(
            session,
            match_id="s41-emg-pause",
            seed=20264121,
            metadata={"internal_test_continuous_engine": True},
        )
        svc = CanonicalLiveExecutionService(session, continuous_engine_enabled=True)
        svc.start_live_execution("s41-emg-pause", request=req, lease_owner="worker-a")
        match, ex, _ = svc.step_execution(
            "s41-emg-pause",
            step_minutes=28,
            lease_owner="worker-a",
            reference_at=now + timedelta(seconds=10),
        )
        score_before = (int(match.home_score), int(match.away_score))
        minute_before = int(ex.current_minute)
        events_before = len(ex.committed_events_json or [])
        version_before = ex.metadata_json["selected_engine_version"]
        session.commit()

        # Trigger controlled emergency pause
        match, ex = svc.emergency_pause_execution(
            "s41-emg-pause",
            reason="incident_check",
            actor_user_id="ops-admin",
        )
        session.commit()

        assert match.status == MatchStatus.PAUSED.value
        assert ex.execution_status == "halted"
        assert ex.paused_reason == "emergency_pause"
        assert ex.lease_owner is None
        assert ex.lease_expires_at is None
        assert ex.next_step_at is None
        assert ex.metadata_json["emergency_pause"]["preserved_engine_mode"] == ENGINE_MODE_CONTINUOUS
        assert ex.metadata_json["emergency_pause"]["preserved_engine_version"] == version_before

        # Competing worker stepping while paused is a safe no-op
        match_noop, ex_noop, emitted_noop = svc.step_execution(
            "s41-emg-pause",
            step_minutes=15,
            lease_owner="worker-b",
            reference_at=now + timedelta(seconds=60),
        )
        assert emitted_noop == []
        assert int(ex_noop.current_minute) == minute_before
        assert (int(match_noop.home_score), int(match_noop.away_score)) == score_before
        assert len(ex_noop.committed_events_json or []) == events_before

        # Recover cleanly on the exact same continuous engine even with feature flag OFF
        svc_off = CanonicalLiveExecutionService(session, continuous_engine_enabled=False)
        match, ex = svc_off.resume_halted_execution("s41-emg-pause", actor_user_id="ops-admin")
        assert match.status == MatchStatus.IN_PROGRESS.value
        assert ex.execution_status == "in_progress"
        assert ex.metadata_json["engine_mode"] == ENGINE_MODE_CONTINUOUS
        assert ex.metadata_json["engine_version"] == version_before

        match, ex, _ = svc_off.step_execution(
            "s41-emg-pause",
            target_minute=120,
            stop_at_halftime=False,
            resume_halftime=True,
            settle_on_completion=True,
        )
        session.commit()
        assert match.status == MatchStatus.COMPLETED.value
        assert is_continuous_checkpoint(ex.checkpoint_json)
        db_events = list(
            session.scalars(select(CompetitionMatchEvent).where(CompetitionMatchEvent.match_id == match.id)).all()
        )
        keys = [row.event_key for row in db_events]
        assert len(keys) == len(set(keys))


def test_explicit_fallback_preserves_state_and_reports_non_lossless_limitations() -> None:
    sf = _create_sf()
    with sf() as session:
        _, req = _seed(
            session,
            match_id="s41-explicit-fb",
            seed=20264131,
            metadata={"internal_test_continuous_engine": True},
        )
        stream_service = _RecordingMatchStreamService()
        svc = CanonicalLiveExecutionService(
            session,
            continuous_engine_enabled=True,
            match_stream_service=stream_service,
        )
        match, ex = svc.start_live_execution("s41-explicit-fb", request=req)
        match, ex, _ = svc.step_execution("s41-explicit-fb", step_minutes=30, stop_at_halftime=True)

        # Apply tactical instruction + substitution before fallback
        h_snap = ex.home_tactics_json
        out_id = next(pid for pid in h_snap["active_player_ids"] if not pid.endswith("-s-1"))
        in_id = next(pid for pid in h_snap["bench_player_ids"] if not pid.endswith("-b-12"))
        svc.apply_live_tactical_command(
            "s41-explicit-fb",
            side="home",
            actor_user_id="owner-h-s41-explicit-fb",
            expected_revision=ex.execution_revision,
            idempotency_key="s41-fb-tac",
            formation="4-4-2",
            mentality="attacking",
            press_intensity=78,
            instructions=["counter_press", "wide_overload"],
            substitutions=[{"outgoing_player_id": out_id, "incoming_player_id": in_id}],
        )
        # Queue a future substitution command at minute 60 to verify pending command recording
        cp = ContinuousCanonicalCheckpoint.from_dict(ex.checkpoint_json)
        cp.pending_commands.append(
            {
                "command_id": "cmd-future-60",
                "side": "home",
                "effective_minute": 60,
                "revision": ex.execution_revision,
                "adjustment": None,
                "substitutions": [],
            }
        )
        ex.checkpoint_json = cp.to_dict()
        session.commit()

        pre_score = (int(match.home_score), int(match.away_score))
        pre_events = len(ex.committed_events_json or [])
        pre_subs_home = int(ex.home_tactics_json["substitutions_used"])

        match, ex = svc.fallback_to_legacy_engine("s41-explicit-fb", reason="manual_safety_fallback")
        session.commit()

        transition_events = [
            message
            for message in stream_service.messages
            if message.get("source_event_type") == "match_engine_transition"
        ]
        assert len(transition_events) == 1
        adapted_transition = adapt_match_stream_message(match.id, transition_events[0])
        assert adapted_transition is not None
        transition_frame = adapted_transition["payload"]["frame"]
        assert transition_frame["frame_id"] == ex.metadata_json["fallback_transition"]["transition_frame_id"]
        assert "engine_transition" in transition_frame["frame_tags"]
        assert "legacy-event-v1" in transition_frame["frame_tags"]
        assert adapted_transition["payload"]["fallback_transition"]["is_lossless"] is False
        assert "tactical_instructions_preserved" not in adapted_transition["payload"]["fallback_transition"]

        assert not is_continuous_checkpoint(ex.checkpoint_json)
        assert ex.metadata_json["engine_mode"] == ENGINE_MODE_LEGACY
        assert ex.metadata_json["engine_version"] == LEGACY_ENGINE_VERSION
        assert ex.metadata_json["selected_engine_mode"] == ENGINE_MODE_CONTINUOUS
        assert ex.metadata_json["selected_engine_version"] == CONTINUOUS_ENGINE_VERSION

        report = ex.metadata_json["fallback_transition"]
        assert report["is_lossless"] is False
        assert report["fidelity"] == FALLBACK_FIDELITY_PARTIAL
        assert report["preserved_fields"] == list(FALLBACK_PRESERVED_FIELDS)
        assert report["not_preserved_fields"] == list(FALLBACK_NOT_PRESERVED_FIELDS)
        assert report["tactical_instructions_preserved"]["home"] == ["counter_press", "wide_overload"]
        assert report["pending_command_count"] >= 1
        assert report["presentation_transition"] == "hard_cut_reset_interpolation"

        assert (int(match.home_score), int(match.away_score)) == pre_score
        assert len(ex.committed_events_json or []) == pre_events
        assert int(ex.home_tactics_json["substitutions_used"]) == pre_subs_home

        # Spectator metadata surfaces immutable selection & fallback disclosure
        from types import SimpleNamespace

        spec_meta = _canonical_match_spectator_metadata(
            SimpleNamespace(state=SimpleNamespace(session_factory=sf)),
            match.id,
        )
        assert spec_meta["canonical_execution"]["selected_engine_mode"] == ENGINE_MODE_CONTINUOUS
        assert spec_meta["canonical_execution"]["selected_engine_version"] == CONTINUOUS_ENGINE_VERSION
        assert spec_meta["canonical_execution"]["engine_mode"] == ENGINE_MODE_LEGACY
        assert spec_meta["canonical_execution"]["engine_version"] == LEGACY_ENGINE_VERSION
        public_transition = spec_meta["canonical_execution"]["fallback_transition"]
        assert public_transition["is_lossless"] is False
        assert public_transition["fidelity"] == FALLBACK_FIDELITY_PARTIAL
        assert public_transition["transition_frame_id"] == report["transition_frame_id"]
        assert "pending_commands_recorded" not in public_transition
        assert "tactical_instructions_preserved" not in public_transition

        # Public match metadata and the persisted viewer contract must not expose
        # the private command queue or tactical instruction report either.
        public_match_transition = match.metadata_json["fallback_transition"]
        public_viewer_transition = (match.metadata_json["match_viewer"].get("stats") or {}).get("fallback_transition")
        for public_payload in (public_match_transition, public_viewer_transition):
            assert public_payload["is_lossless"] is False
            assert public_payload["fidelity"] == FALLBACK_FIDELITY_PARTIAL
            assert public_payload["transition_frame_id"] == report["transition_frame_id"]
            assert "pending_commands_recorded" not in public_payload
            assert "tactical_instructions_preserved" not in public_payload


def test_public_routes_and_schemas_cannot_opt_in_continuous_engine() -> None:
    """Verify ordinary public competition routes/models do not expose continuous engine opt-in fields."""
    from app.segments.competitions import segment_competitions as seg_comp

    # Inspect all public request Pydantic models exposed by the competitions segment router
    forbidden_fields = {
        "engine_mode",
        "internal_test_continuous_engine",
        "continuous_engine_enabled",
        "continuous_engine_allowlist",
    }
    for route in seg_comp.router.routes:
        body_field = getattr(route, "body_field", None)
        if body_field is None:
            continue
        model_cls = getattr(body_field, "type_", None)
        fields = getattr(model_cls, "model_fields", None)
        if isinstance(fields, dict):
            overlap = forbidden_fields.intersection(fields.keys())
            assert not overlap, f"Public route {route.path} exposes forbidden engine fields: {overlap}"

    # Verify ordinary production fixture with no opt-in stays on legacy even when global flag is ON
    sf = _create_sf()
    with sf() as session:
        _, req = _seed(session, match_id="s41-ordinary-prod", metadata={})
        svc_on = CanonicalLiveExecutionService(session, continuous_engine_enabled=True)
        _, ex = svc_on.start_live_execution("s41-ordinary-prod", request=req)
        session.commit()
        assert not is_continuous_checkpoint(ex.checkpoint_json)
        assert ex.metadata_json["selected_engine_mode"] == ENGINE_MODE_LEGACY
        assert ex.metadata_json["selected_engine_version"] == LEGACY_ENGINE_VERSION


def test_unknown_engine_checkpoint_version_fails_closed_and_cannot_resume() -> None:
    sf = _create_sf()
    with sf() as session:
        _, req = _seed(
            session,
            match_id="s41-unknown-engine-version",
            seed=20264141,
            metadata={"internal_test_continuous_engine": True},
        )
        svc = CanonicalLiveExecutionService(session, continuous_engine_enabled=True)
        match, execution = svc.start_live_execution("s41-unknown-engine-version", request=req)

        corrupted = deepcopy(execution.checkpoint_json)
        corrupted["engine_version"] = "gtex-continuous-py-0"
        corrupted["continuous_state"]["version"] = "gtex-continuous-py-0"
        # Both version fields agree, but the engine registry must still reject an unregistered version.
        with pytest.raises(ContinuousEngineCheckpointVersionError):
            ContinuousCanonicalCheckpoint.from_dict(corrupted)
        execution.checkpoint_json = corrupted
        execution.lease_owner = "expired-worker"
        execution.lease_expires_at = datetime.now(timezone.utc) - timedelta(seconds=5)
        starting_minute = int(execution.current_minute)
        # step_execution refreshes the row under its lock; persist the simulated restart state first.
        session.flush()

        match, execution, new_events = svc.step_execution(
            "s41-unknown-engine-version", step_minutes=5, lease_owner="next-worker"
        )
        session.flush()
        assert new_events == []
        assert execution.execution_status == "halted"
        assert execution.paused_reason == "engine_version_incompatible"
        assert match.status == MatchStatus.PAUSED.value
        assert int(execution.current_minute) == starting_minute
        assert execution.lease_owner is None
        assert execution.lease_expires_at is None
        assert execution.next_step_at is None
        assert execution.checkpoint_json == corrupted
        assert execution.metadata_json["selected_engine_version"] == CONTINUOUS_ENGINE_VERSION
        recovery = execution.metadata_json["engine_recovery"]
        assert recovery["status"] == "failed_closed"
        assert recovery["checkpoint_preserved"] is True
        assert recovery["automatic_resume_blocked"] is True

        with pytest.raises(CanonicalExecutionConflictError, match="checkpoint version is incompatible"):
            svc.resume_halted_execution("s41-unknown-engine-version", actor_user_id="operator-test")
        assert execution.execution_status == "halted"
        assert execution.checkpoint_json == corrupted
        assert execution.metadata_json["engine_recovery"]["status"] == "failed_closed"


def test_explicit_fallback_rejects_active_worker_lease_and_terminal_match() -> None:
    sf = _create_sf()
    with sf() as session:
        _, req = _seed(
            session,
            match_id="s41-fallback-guard",
            seed=20264151,
            metadata={"internal_test_continuous_engine": True},
        )
        svc = CanonicalLiveExecutionService(session, continuous_engine_enabled=True)
        match, execution = svc.start_live_execution("s41-fallback-guard", request=req)
        assert is_continuous_checkpoint(execution.checkpoint_json)

        original_checkpoint = deepcopy(execution.checkpoint_json)
        execution.lease_owner = "active-worker"
        execution.lease_expires_at = datetime.now(timezone.utc) + timedelta(minutes=5)
        session.flush()

        with pytest.raises(CanonicalExecutionConflictError, match="worker lease .* is active or unverified"):
            svc.fallback_to_legacy_engine("s41-fallback-guard", reason="operator_test")
        assert execution.checkpoint_json == original_checkpoint
        assert execution.metadata_json["engine_mode"] == ENGINE_MODE_CONTINUOUS

        # An owner without an expiry is also ambiguous and must not be assumed stale.
        execution.lease_expires_at = None
        session.flush()
        with pytest.raises(CanonicalExecutionConflictError, match="worker lease .* is active or unverified"):
            svc.fallback_to_legacy_engine("s41-fallback-guard", reason="unverified_lease_test")
        assert execution.checkpoint_json == original_checkpoint

        # Once no worker owns the lease, the match may proceed normally to full-time.
        execution.lease_owner = None
        execution.lease_expires_at = None
        session.flush()
        match, execution, _ = svc.step_execution(
            "s41-fallback-guard",
            target_minute=120,
            stop_at_halftime=False,
            resume_halftime=True,
            settle_on_completion=True,
        )
        session.flush()
        assert match.status == MatchStatus.COMPLETED.value
        completed_checkpoint = deepcopy(execution.checkpoint_json)
        completed_metadata = deepcopy(execution.metadata_json)

        with pytest.raises(CanonicalExecutionConflictError, match="terminal state"):
            svc.fallback_to_legacy_engine("s41-fallback-guard", reason="late_operator_test")
        assert execution.checkpoint_json == completed_checkpoint
        assert execution.metadata_json == completed_metadata
        assert execution.execution_status == "completed"
