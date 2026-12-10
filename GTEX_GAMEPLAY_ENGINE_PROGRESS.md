# GTEX gameplay engine progress

Simulation version: `gtex-possession-1`

## What was wrong

The live match was not a football simulation. `MatchEventGenerator._build_schedule` pre-rolled about 8–18 shots. `MatchEventGenerator._process_chance` then forced every one of them through the same chain: attack, shot, finish. `turnover_risk` was stored and never used. `PlayerDecisionAI` kept only the highest action score. Shot locations came from a family lookup, not from a moving ball. Commentary had a handful of sentences per event type. Possession was a formula at full time, not time on the ball.

React and Flutter do not invent the competitive result. They play the backend timeline. They did add repeated client lines when the backend sentence was missing, and Flutter prefixed chances with one fixed teaser.

## What changed

Open play is now a possession spell. `PossessionChainEngine` samples a pass, switch, through ball, dribble, cross, shot, clearance, or recycle from the carrier, the zone, the pressure, and the tactics. The action can fail. A failed pass becomes a tackle, interception, foul, offside, or corner. Only a spell that reaches a shot enters the existing shot, save, and goal resolver.

Circulation spells fill the minutes between chances so the timeline is not only shots. The same seed still replays the same match. Kickoff metadata records `simulation_version`.

Passes, tackles, interceptions, crosses, and fouls are counted from those steps. Possession is the share of possession steps, clamped to 28–72.

## Verification

`backend/tests/match_engine` — 101 passed.

A 40-match lab (`python backend/scripts/gtex_match_lab.py`, seeds 1–40, default 82 vs 78 sides) produced 40 different event scripts, mean 1.62 goals, 7.97 shots, 27.1 completed passes, and 7 goalless matches. A 90-rated side against a 62-rated side, on the final code, won 54 of 60 probed matches, lost 2, and drew 4. The full 180-match test still requires the stronger side to win more than three times as often as it loses, and the weaker side to win at least once. That test passed.

## Not finished

The 2D picture still places outfield players from formation anchors and then moves the ball between the spell's origin and target. It is not a 22-player movement brain on every tick. The Kenney CC0 sports pack was reviewed and not dropped onto the baked player atlas. A full browser playthrough of club team-sheet to full time was not run in this session.
