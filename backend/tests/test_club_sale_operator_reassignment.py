"""A completed club sale moves the owner-console operator with the profile."""

from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from app.club_sale_market.service import reassign_owner_console_operator
from app.owner_console.models import OwnerClubState


def test_sale_moves_the_operating_club_off_the_seller_cap() -> None:
    engine = create_engine("sqlite:///:memory:")
    OwnerClubState.__table__.create(engine)
    session = sessionmaker(bind=engine)()
    session.add(
        OwnerClubState(
            club_id="club-sold",
            owner_user_id="seller",
            club_name="Sold FC",
        )
    )
    session.add(
        OwnerClubState(
            club_id="seller-other",
            owner_user_id="seller",
            club_name="Kept FC",
        )
    )
    session.commit()

    reassign_owner_console_operator(session, "club-sold", "buyer")
    session.commit()

    sold = session.scalar(select(OwnerClubState).where(OwnerClubState.club_id == "club-sold"))
    seller_clubs = session.scalars(
        select(OwnerClubState.club_id).where(OwnerClubState.owner_user_id == "seller")
    ).all()
    buyer_clubs = session.scalars(
        select(OwnerClubState.club_id).where(OwnerClubState.owner_user_id == "buyer")
    ).all()
    assert sold is not None
    assert sold.owner_user_id == "buyer"
    assert list(seller_clubs) == ["seller-other"]
    assert list(buyer_clubs) == ["club-sold"]
    session.close()


def test_sale_without_an_operating_record_is_a_no_op() -> None:
    engine = create_engine("sqlite:///:memory:")
    OwnerClubState.__table__.create(engine)
    session = sessionmaker(bind=engine)()
    reassign_owner_console_operator(session, "missing-club", "buyer")
    assert session.scalar(select(OwnerClubState)) is None
    session.close()
