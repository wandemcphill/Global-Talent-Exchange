"""Stage 5.1.1 — Deterministic unit tests for authoritative live Tactical Analysis statistics."""

from __future__ import annotations

from app.live_matches.router import _v2_stats_payload
from app.schemas.match_viewer import (
    MatchTimelineFrameView,
    MatchViewerBallFrameView,
    MatchViewerPlayerFrameView,
    MatchViewerPointView,
    MatchViewerSide,
)


def _sample_frame(home_score: int = 1, away_score: int = 1, minute: int = 25) -> MatchTimelineFrameView:
    return MatchTimelineFrameView(
        frame_id="f-25",
        time_seconds=250.0,
        clock_minute=minute,
        phase="open_play",
        home_attacks_right=True,
        home_score=home_score,
        away_score=away_score,
        possession_side=MatchViewerSide.HOME,
        ball=MatchViewerBallFrameView(position=MatchViewerPointView(x=50.0, y=50.0)),
        players=[
            MatchViewerPlayerFrameView(
                player_id="hp1",
                team_id="home-club",
                side=MatchViewerSide.HOME,
                shirt_number=9,
                label="H9",
                role="FW",
                line="attack",
                state="idle",
                position=MatchViewerPointView(x=55.0, y=50.0),
                anchor_position=MatchViewerPointView(x=55.0, y=50.0),
            ),
            MatchViewerPlayerFrameView(
                player_id="ap1",
                team_id="away-club",
                side=MatchViewerSide.AWAY,
                shirt_number=9,
                label="A9",
                role="FW",
                line="attack",
                state="idle",
                position=MatchViewerPointView(x=45.0, y=50.0),
                anchor_position=MatchViewerPointView(x=45.0, y=50.0),
            ),
        ],
    )


def test_v2_stats_payload_uses_authoritative_engine_possession_and_pass_accuracy() -> None:
    frame = _sample_frame()
    # Even with a single frame belonging to HOME, authoritative view_stats must win over 100%/0% frame bias.
    view_stats = {
        "home": {
            "possession_ticks": 540,
            "possession_pct": 54.0,
            "passes_attempted": 120,
            "passes_completed": 99,
        },
        "away": {
            "possession_ticks": 460,
            "possession_pct": 46.0,
            "passes_attempted": 100,
            "passes_completed": 78,
        },
    }
    stats = _v2_stats_payload(frame, [], frames=[frame], view_stats=view_stats)
    assert stats["home_possession"] == 54
    assert stats["away_possession"] == 46
    assert stats["home_pass_accuracy"] == 82
    assert stats["away_pass_accuracy"] == 78
    assert stats["home_passes"] == 99
    assert stats["away_passes"] == 78
    assert stats["projections"]["possession"]["source"] == "engine_stats"
    assert stats["projections"]["passing"]["available"] is True


def test_v2_stats_payload_distinguishes_unavailable_passing_from_genuine_zero() -> None:
    frame = _sample_frame()
    # Unavailable (0 attempts) -> None, NOT 0%
    unavailable = _v2_stats_payload(
        frame,
        [],
        frames=[frame],
        view_stats={
            "home": {"possession_ticks": 0, "possession_pct": 0.0, "passes_attempted": 0, "passes_completed": 0},
            "away": {"possession_ticks": 0, "possession_pct": 0.0, "passes_attempted": 0, "passes_completed": 0},
        },
    )
    assert unavailable["home_pass_accuracy"] is None
    assert unavailable["away_pass_accuracy"] is None
    assert unavailable["projections"]["passing"]["available"] is False

    # Genuine zero (5 attempted, 0 completed) -> 0%, NOT None
    genuine_zero = _v2_stats_payload(
        frame,
        [],
        frames=[frame],
        view_stats={
            "home": {"possession_ticks": 50, "possession_pct": 50.0, "passes_attempted": 5, "passes_completed": 0},
            "away": {"possession_ticks": 50, "possession_pct": 50.0, "passes_attempted": 4, "passes_completed": 4},
        },
    )
    assert genuine_zero["home_pass_accuracy"] == 0
    assert genuine_zero["away_pass_accuracy"] == 100
    assert genuine_zero["projections"]["passing"]["available"] is True
