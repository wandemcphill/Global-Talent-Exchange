from __future__ import annotations

from datetime import date, timedelta

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.competition_engine.match_dispatcher import MatchDispatcher
from app.competition_engine.queue_contracts import InMemoryQueuePublisher
from app.core.events import InMemoryEventPublisher
from app.ingestion.models import Player
from app.leagues.models import LeagueClub
from app.leagues.repository import InMemoryLeagueEventRepository
from app.leagues.service import LeagueSeasonLifecycleService
from app.match_engine.services import LeagueFixtureExecutionService, LocalMatchExecutionWorker
from app.match_engine.services.team_factory import SyntheticSquadFactory
from app.manager_market.service import ManagerMarketService
from app.schemas.player_lifecycle import ContractCreateRequest, InjuryCreateRequest
from app.services.player_lifecycle_service import PlayerLifecycleService, PlayerLifecycleValidationError
from app.models.base import Base
from app.models.club_profile import ClubProfile
from app.models.manager_market import ManagerCatalogEntry, ManagerHolding, ManagerTeamAssignment
from app.models.user import KycStatus, User, UserRole
from app.notifications.service import NotificationCenter
from app.replay_archive.persistence import InMemoryReplayArchiveRepository
from app.replay_archive.policy import SpectatorVisibilityPolicyService
from app.replay_archive.service import ReplayArchiveService


def test_local_execution_worker_runs_league_pipeline_end_to_end() -> None:
    repository = InMemoryLeagueEventRepository()
    league_service = LeagueSeasonLifecycleService(repository=repository)
    event_publisher = InMemoryEventPublisher()
    notifications = NotificationCenter()
    replay_archive = ReplayArchiveService(
        spectator_policy=SpectatorVisibilityPolicyService(),
        repository=InMemoryReplayArchiveRepository(),
    )
    event_publisher.subscribe(notifications.handle_event)
    event_publisher.subscribe(replay_archive.handle_event)

    queue_publisher = InMemoryQueuePublisher(event_publisher=event_publisher)
    dispatcher = MatchDispatcher(queue_publisher=queue_publisher)
    worker = LocalMatchExecutionWorker(
        dispatcher=dispatcher,
        event_publisher=event_publisher,
        league_service=league_service,
        team_factory=SyntheticSquadFactory(allow_synthetic_fallback=True),
        stream_update_interval_seconds=0.0,
    )
    event_publisher.subscribe(worker.handle_event)
    execution = LeagueFixtureExecutionService(
        dispatcher=dispatcher,
        event_publisher=event_publisher,
        execution_worker=worker,
    )

    clubs = (
        LeagueClub(club_id="club-home", club_name="Home Stars", strength_rating=84),
        LeagueClub(club_id="club-away", club_name="Away Meteors", strength_rating=78),
    )
    season = league_service.register_season(
        season_id="league-runtime",
        buy_in_tier=300,
        season_start=date(2026, 3, 11),
        clubs=clubs,
    )

    fixtures = tuple(sorted(season.fixtures, key=lambda fixture: fixture.round_number))
    for index, fixture in enumerate(fixtures, start=1):
        execution.schedule_fixture(
            season_id=season.season_id,
            fixture=fixture,
            clubs=clubs,
            competition_name="Runtime League",
            club_user_ids={
                "club-home": "user-home",
                "club-away": "user-away",
            },
            simulation_seed=index + 10,
            reference_at=fixture.kickoff_at - timedelta(minutes=9),
        )

    completed_state = league_service.get_season_state(season.season_id)
    assert completed_state.status == "completed"
    assert completed_state.completed_fixture_count == len(fixtures)
    assert len(queue_publisher.list_published("match_simulation")) == len(fixtures)

    home_replays = replay_archive.list_for_user("user-home", limit=10)
    assert {item.fixture_id for item in home_replays} == {fixture.fixture_id for fixture in fixtures}

    latest_replay = replay_archive.repository.get_latest_record(f"replay:{fixtures[-1].fixture_id}")
    assert latest_replay is not None
    assert 3 <= latest_replay.competition_context.presentation_duration_minutes <= 10
    assert latest_replay.timeline
    assert latest_replay.visual_identity is not None

    home_notifications = notifications.list_for_user("user-home", limit=20)
    template_keys = {item.template_key for item in home_notifications}
    assert "match_starts_10m" in template_keys
    assert "match_live_now" in template_keys
    assert {"you_won", "you_lost"} & template_keys
    assert "qualified" in template_keys

    settlement_events = [
        event for event in event_publisher.published_events if event.name == "competition.season.settlement.completed"
    ]
    assert len(settlement_events) == 1
    assert settlement_events[0].payload["status"] == "completed"


def _build_lifecycle_session() -> Session:
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    return SessionLocal()


def _seed_managed_team_context(session: Session) -> dict[str, str]:
    user = User(
        id="managed-owner",
        email="managed@example.com",
        username="managed",
        display_name="Managed Owner",
        password_hash="x",
        role=UserRole.USER,
        kyc_status=KycStatus.VERIFIED,
    )
    club_profile = ClubProfile(
        id="club-managed",
        owner_user_id=user.id,
        club_name="Managed FC",
        short_name="MFC",
        slug="managed-fc",
        primary_color="#112233",
        secondary_color="#ffffff",
        accent_color="#00aaff",
    )
    session.add_all([user, club_profile])
    roles = [
        "goalkeeper",
        "defender",
        "defender",
        "defender",
        "defender",
        "midfielder",
        "midfielder",
        "midfielder",
        "forward",
        "forward",
        "forward",
        "midfielder",
        "defender",
    ]
    for index, role in enumerate(roles, start=1):
        session.add(
            Player(
                id=f"managed-player-{index}",
                source_provider="test",
                provider_external_id=f"managed-player-{index}",
                current_club_profile_id=club_profile.id,
                full_name=f"Managed Player {index}",
                normalized_position=role,
                market_value_eur=5_000_000 + (index * 100_000),
            )
        )
    session.commit()
    return {"club_profile_id": club_profile.id}


def test_team_factory_uses_persistent_player_ids_and_enforces_eligibility() -> None:
    session = _build_lifecycle_session()
    try:
        context = _seed_managed_team_context(session)
        lifecycle = PlayerLifecycleService(session)
        for index in range(1, 14):
            lifecycle.create_contract(
                f"managed-player-{index}",
                ContractCreateRequest(
                    club_id=context["club_profile_id"],
                    wage_amount=10000,
                    signed_on=date(2026, 1, 1),
                    starts_on=date(2026, 1, 1),
                    ends_on=date(2026, 12, 31),
                ),
            )

        for player_id, injury_type in (("managed-player-1", "Hamstring strain"), ("managed-player-2", "Ankle knock")):
            lifecycle.create_injury_case(
                player_id,
                InjuryCreateRequest(
                    injury_type=injury_type,
                    occurred_on=date(2026, 3, 1),
                    recovery_days=30,
                    club_id=context["club_profile_id"],
                ),
            )

        factory = SyntheticSquadFactory()
        team = factory.build_team(
            team_id=context["club_profile_id"],
            team_name="Managed FC",
            base_overall=76,
            match_date=date(2026, 3, 12),
            lifecycle_service=lifecycle,
        )
        starter_ids = {player.player_id for player in team.starters}
        assert all(player_id.startswith("managed-player-") for player_id in starter_ids)
        assert "managed-player-1" not in starter_ids
        assert "managed-player-2" not in starter_ids

        lifecycle.create_injury_case(
            "managed-player-3",
            InjuryCreateRequest(
                injury_type="Calf issue",
                occurred_on=date(2026, 3, 1),
                recovery_days=30,
                club_id=context["club_profile_id"],
            ),
        )
        with pytest.raises(PlayerLifecycleValidationError, match="cannot field an eligible squad"):
            factory.build_team(
                team_id=context["club_profile_id"],
                team_name="Managed FC",
                base_overall=76,
                match_date=date(2026, 3, 12),
                lifecycle_service=lifecycle,
            )
    finally:
        session.close()


def test_team_factory_resolves_assigned_manager_market_impact_without_wallet_service() -> None:
    session = _build_lifecycle_session()
    try:
        context = _seed_managed_team_context(session)
        lifecycle = PlayerLifecycleService(session)
        for index in range(1, 14):
            lifecycle.create_contract(
                f"managed-player-{index}",
                ContractCreateRequest(
                    club_id=context["club_profile_id"],
                    wage_amount=10000,
                    signed_on=date(2026, 1, 1),
                    starts_on=date(2026, 1, 1),
                    ends_on=date(2026, 12, 31),
                ),
            )

        manager = ManagerCatalogEntry(
            manager_id="mgr-tactician-01",
            display_name="Diego Tactician",
            rarity="legendary",
            mentality="attacking",
            tactics=["high_press", "possession_control", "wing_overload", "counter_press"],
            traits=["great_motivator", "tactical_genius"],
            substitution_tendency="balanced_rotation",
            philosophy_summary="High-press possession architecture.",
            club_associations=["Managed FC"],
            supply_total=1,
            supply_available=0,
        )
        holding = ManagerHolding(
            asset_id="mgr-asset-01",
            manager_id=manager.manager_id,
            owner_user_id="managed-owner",
            status="owned",
            acquired_at="2026-03-01T00:00:00Z",
        )
        assignment = ManagerTeamAssignment(
            user_id="managed-owner",
            main_manager_asset_id=holding.asset_id,
        )
        session.add_all([manager, holding, assignment])
        session.commit()

        team = SyntheticSquadFactory().build_team(
            team_id=context["club_profile_id"],
            team_name="Managed FC",
            base_overall=76,
            match_date=date(2026, 3, 12),
            lifecycle_service=lifecycle,
        )
        assert team.manager_profile is not None
        assert team.manager_profile["display_name"] == "Diego Tactician"
        assert team.manager_profile["manager_impact"] == ManagerMarketService._manager_impact_score(manager)
        assert team.manager_profile["manager_impact"] == 98
    finally:
        session.close()
