"""The same advertisement event id must not be counted twice."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.ads_engine.service import SponsoredClipTrackingService
from app.models.sponsored_clip import SponsoredClip


class _Cache:
    def sync(self, ad, active) -> None:
        return None


def test_a_repeated_impression_key_counts_once() -> None:
    engine = create_engine("sqlite:///:memory:")
    SponsoredClip.__table__.create(engine)
    session = sessionmaker(bind=engine)()
    now = datetime.now(timezone.utc)
    clip = SponsoredClip(
        advertiser_id="advertiser-1",
        clip_id="clip-1",
        budget=Decimal("10.0000"),
        bid_cpm=Decimal("1.0000"),
        target_formats_json=[],
        target_creators_json=[],
        target_regions_json=[],
        start_time=now - timedelta(hours=1),
        end_time=now + timedelta(hours=1),
        is_active=True,
        clip_payload_json={},
        metadata_json={},
    )
    session.add(clip)
    session.commit()
    service = SponsoredClipTrackingService(session=session, cache=_Cache(), settings=object())

    service.track_event(
        name="sponsored_clip.impression",
        metadata={"ad_id": clip.id, "idempotency_key": "imp-same"},
    )
    service.track_event(
        name="sponsored_clip.impression",
        metadata={"ad_id": clip.id, "idempotency_key": "imp-same"},
    )
    service.track_event(
        name="sponsored_clip.click",
        metadata={"ad_id": clip.id, "event_id": "click-1"},
    )
    service.track_event(
        name="sponsored_clip.click",
        metadata={"ad_id": clip.id, "event_id": "click-1"},
    )
    service.track_event(
        name="sponsored_clip.impression",
        metadata={"ad_id": clip.id, "tracking_token": "serve-1"},
    )
    service.track_event(
        name="sponsored_clip.impression",
        metadata={"ad_id": clip.id, "tracking_token": "serve-1"},
    )
    service.track_event(
        name="sponsored_clip.impression",
        metadata={"ad_id": clip.id},
    )
    session.refresh(clip)

    assert clip.impressions_served == 2
    assert clip.clicks == 1
    session.close()
