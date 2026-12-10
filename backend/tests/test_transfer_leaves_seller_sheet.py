"""A player who leaves a club must leave that club's lineup stores too."""

from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from app.lineups.service import ClubMatchPlanService
from app.models.club_match_plan import ClubMatchPlan
from app.owner_console.models import OwnerClubState, OwnerSquadPlayer
from app.owner_console.service import _drop_from_filed_selection


def test_a_sold_player_is_removed_from_the_sheet_and_the_plan() -> None:
    engine = create_engine("sqlite:///:memory:")
    OwnerClubState.__table__.create(engine)
    OwnerSquadPlayer.__table__.create(engine)
    ClubMatchPlan.__table__.create(engine)
    session = sessionmaker(bind=engine)()
    state = OwnerClubState(
        club_id="seller",
        owner_user_id="seller-user",
        club_name="Seller FC",
        facilities_json={
            "_last_manager_matchday_selection": {
                "formation": "4-3-3",
                "starting_xi_ids": ["sold-squad", "stay"],
                "bench_ids": ["sold-ref"],
                "starting_xi": [
                    {"id": "sold-squad", "name": "Sold"},
                    {"id": "stay", "name": "Stay"},
                ],
            },
            "_owner_lineup_preference": {
                "preferred_player_ids": ["sold-squad", "stay"],
            },
        },
    )
    session.add(state)
    session.add(
        ClubMatchPlan(
            club_id="seller",
            formation="4-3-3",
            starter_player_ids_json=["sold-squad", "stay"],
            bench_player_ids_json=["sold-ref"],
        )
    )
    session.commit()

    _drop_from_filed_selection(state, "sold-squad", "sold-ref", session=session)
    session.commit()

    visible = ClubMatchPlanService(session).get_plan("seller")
    stored = session.scalar(select(ClubMatchPlan).where(ClubMatchPlan.club_id == "seller"))
    selection = state.facilities_json["_last_manager_matchday_selection"]
    preference = state.facilities_json["_owner_lineup_preference"]

    assert visible.starter_player_ids == ["stay"]
    assert "sold-squad" not in visible.starter_player_ids
    assert "sold-ref" not in visible.bench_player_ids
    assert list(stored.starter_player_ids_json) == ["stay"]
    assert list(stored.bench_player_ids_json) == []
    assert selection["starting_xi_ids"] == ["stay"]
    assert selection["bench_ids"] == []
    assert [row["id"] for row in selection["starting_xi"]] == ["stay"]
    assert preference["preferred_player_ids"] == ["stay"]
    session.close()
