"""Run a batch of authoritative matches and print distribution checks.

Usage:
    python backend/scripts/gtex_match_lab.py
"""

from __future__ import annotations

from collections import Counter

from app.match_engine.services.match_simulation_service import MatchSimulationService
from backend.tests.match_engine.helpers import build_request


def main() -> None:
    service = MatchSimulationService()
    goals: list[int] = []
    shots: list[int] = []
    passes: list[int] = []
    goalless = 0
    fingerprints: Counter[tuple[str, ...]] = Counter()
    for seed in range(1, 41):
        payload = service.build_replay_payload(build_request(seed=seed, match_id=f"lab-{seed}"))
        total_goals = payload.summary.home_score + payload.summary.away_score
        total_shots = payload.summary.home_stats.shots + payload.summary.away_stats.shots
        total_passes = payload.summary.home_stats.passes_completed + payload.summary.away_stats.passes_completed
        goals.append(total_goals)
        shots.append(total_shots)
        passes.append(total_passes)
        goalless += int(total_goals == 0)
        fingerprints[tuple(event.event_type.value for event in payload.timeline.events)] += 1
        if seed in {11, 17, 21, 33}:
            kinds = Counter(event.event_type.value for event in payload.timeline.events)
            print(
                seed,
                payload.summary.home_score,
                payload.summary.away_score,
                "shots",
                total_shots,
                "passes",
                total_passes,
                "possession",
                payload.summary.home_stats.possession,
                dict(kinds),
            )
    print(
        "mean_goals",
        round(sum(goals) / len(goals), 2),
        "mean_shots",
        round(sum(shots) / len(shots), 2),
        "mean_passes",
        round(sum(passes) / len(passes), 2),
        "goalless",
        goalless,
        "unique_scripts",
        len(fingerprints),
    )


if __name__ == "__main__":
    main()
