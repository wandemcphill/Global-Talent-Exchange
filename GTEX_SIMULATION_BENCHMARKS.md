# Simulation benchmarks

Command: `python backend/scripts/gtex_match_lab.py` from the repo root, with `backend` and the repo root on `PYTHONPATH`.

Sample: 40 matches, seeds 1–40, default helper sides (overall about 82 at home and 78 away), simulation `gtex-possession-1`. Run after the possession-chain calibration on 9 December 2026.

| Measure | Result |
| --- | --- |
| Distinct event-type scripts | 40 of 40 |
| Mean goals | 1.62 |
| Mean shots | 7.97 |
| Mean completed passes | 27.1 |
| Goalless matches | 7 of 40 |

These passes are the spells the engine emits, not a 500-pass optical count. A real match has many more quiet passes than this timeline stores. The comparison that matters is internal: before this version every open-play item was a shot, and a 40-match sample of that engine was mean 0.15 goals with almost no completed passes.

Seed 33, which the commentary test requires to contain a goal, finished 0–1 with 6 shots and 33 completed passes.

## Strength gap

90-rated attacking side against a 62-rated side, seeds 1–60 on the final code: 54 wins, 2 losses, 4 draws. Seeds 1–180 are covered by `test_stronger_team_has_bias_without_removing_upsets`, which passed: the stronger side wins more than three times as often as it loses, and the weaker side wins at least once.

## Tests that lock the behaviour

`backend/tests/match_engine/test_possession_chain_behaviour.py` checks finishing, the through ball against a high line, width and crosses, late protection, clearances under pressure, script diversity, pass commentary variety, flank use, and pressing.
