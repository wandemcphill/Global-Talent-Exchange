"""A user's dispute list must not reveal how many disputes other people have open."""

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.dispute_engine.service import DisputeEngineService
from app.models.dispute import Dispute, DisputeStatus


def test_user_open_count_ignores_other_people() -> None:
    engine = create_engine("sqlite:///:memory:")
    Dispute.__table__.create(engine)
    session = sessionmaker(bind=engine)()
    session.add_all(
        [
            Dispute(
                user_id="user-a",
                resource_type="order",
                resource_id="order-a",
                reference="ref-a",
                status=DisputeStatus.OPEN,
            ),
            Dispute(
                user_id="user-b",
                resource_type="order",
                resource_id="order-b",
                reference="ref-b",
                status=DisputeStatus.AWAITING_ADMIN,
            ),
            Dispute(
                user_id="user-a",
                resource_type="order",
                resource_id="order-a-closed",
                reference="ref-a-closed",
                status=DisputeStatus.CLOSED,
            ),
        ]
    )
    session.commit()
    service = DisputeEngineService(session)

    assert service.open_count() == 2
    assert service.open_count_for_user(user_id="user-a") == 1
    assert service.open_count_for_user(user_id="user-b") == 1
    session.close()
