"""React's manager sheet and Flutter's lineup GET must name the same eleven."""

from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from app.lineups.service import ClubMatchPlanService
from app.models.club_match_plan import ClubMatchPlan
from app.owner_console.models import OwnerClubState, OwnerSquadPlayer


def test_a_react_manager_sheet_replaces_the_stale_plan_flutter_reads() -> None:
    engine = create_engine("sqlite:///:memory:")
    OwnerClubState.__table__.create(engine)
    OwnerSquadPlayer.__table__.create(engine)
    ClubMatchPlan.__table__.create(engine)
    session = sessionmaker(bind=engine)()
    club_id = "club-react"
    squad_ids = [f"squad-{index}" for index in range(11)]
    session.add(
        OwnerClubState(
            club_id=club_id,
            owner_user_id="owner-1",
            club_name="React FC",
            facilities_json={
                "_last_manager_matchday_selection": {
                    "formation": "5-3-2",
                    "starting_xi_ids": squad_ids,
                    "bench_ids": ["squad-bench"],
                    "verdict_reason": "Manager filed a back five.",
                }
            },
        )
    )
    session.add(
        OwnerSquadPlayer(
            id=squad_ids[0],
            club_id=club_id,
            player_ref="canonical-gk",
            name="Keeper",
            position="GK",
        )
    )
    session.add(
        ClubMatchPlan(
            club_id=club_id,
            formation="4-4-2",
            starter_player_ids_json=["old-starter"],
            bench_player_ids_json=["old-bench"],
        )
    )
    session.commit()

    service = ClubMatchPlanService(session)
    synced = service.sync_from_manager_sheet(club_id=club_id, actor_user_id="owner-1")
    visible = service.get_plan(club_id)
    stored = session.scalar(select(ClubMatchPlan).where(ClubMatchPlan.club_id == club_id))

    assert synced is not None
    assert visible.formation == "5-3-2"
    assert stored.formation == "5-3-2"
    assert list(stored.starter_player_ids_json) == visible.starter_player_ids
    assert visible.starter_player_ids[0] == "canonical-gk"
    assert visible.starter_player_ids[1:] == squad_ids[1:]
    assert visible.bench_player_ids == ["squad-bench"]
    assert "old-starter" not in visible.starter_player_ids
    session.close()


def test_a_short_manager_sheet_hides_the_previous_eleven() -> None:
    engine = create_engine("sqlite:///:memory:")
    OwnerClubState.__table__.create(engine)
    OwnerSquadPlayer.__table__.create(engine)
    ClubMatchPlan.__table__.create(engine)
    session = sessionmaker(bind=engine)()
    club_id = "club-short"
    session.add(
        OwnerClubState(
            club_id=club_id,
            owner_user_id="owner-1",
            club_name="Short Sheet FC",
            facilities_json={
                "_last_manager_matchday_selection": {
                    "formation": "5-3-2",
                    "starting_xi_ids": ["squad-gk", "squad-cb"],
                    "bench_ids": [],
                    "verdict_reason": "Only two fit players were available.",
                }
            },
        )
    )
    session.add(
        OwnerSquadPlayer(
            id="squad-gk",
            club_id=club_id,
            player_ref="canonical-gk",
            name="Keeper",
            position="GK",
        )
    )
    session.add(
        ClubMatchPlan(
            club_id=club_id,
            formation="4-4-2",
            starter_player_ids_json=[f"old-{index}" for index in range(11)],
            bench_player_ids_json=["old-bench"],
        )
    )
    session.commit()

    service = ClubMatchPlanService(session)
    synced = service.sync_from_manager_sheet(club_id=club_id, actor_user_id="owner-1")
    visible = service.get_plan(club_id)
    stored = session.scalar(select(ClubMatchPlan).where(ClubMatchPlan.club_id == club_id))

    assert synced is not None
    assert visible.formation == "5-3-2"
    assert visible.starter_player_ids == ["canonical-gk", "squad-cb"]
    assert list(stored.starter_player_ids_json) == visible.starter_player_ids
    assert stored.formation == "5-3-2"
    assert "old-0" not in visible.starter_player_ids
    session.close()
