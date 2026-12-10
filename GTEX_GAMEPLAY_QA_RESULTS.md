# Gameplay QA results

Date: 9 December 2026. Simulation `gtex-possession-1`.

## Automated

| Check | Result |
| --- | --- |
| `python -m pytest backend/tests/match_engine -q` | 101 passed |
| Same seed, two runs | Byte-identical replay |
| Pass events exist and outnumber shots on the default seed-17 match | Passed |
| Pass commentary is not one repeated sentence | Passed on seed 21 |
| Wide tactics put the ball further from the centre than narrow tactics | Passed across seeds 1–6 |
| High pressing wins the ball more often than a low block | Passed across seeds 1–7 |
| Stronger side wins more often and can still lose | Passed, seeds 1–180 |
| Woodwork and double save still occur | Passed inside the existing seed search |
| Goal commentary names the score | Passed |
| Clients do not need to be open for `MatchSimulationService.build_replay_payload` | Passed. The lab runs headless |

## Not run

A club-owner browser session from team sheet to full time was not played. React and Flutter were not opened against a live API in this session. The event contract was checked in code: both clients read the backend timeline, and the new sentences are now copied into the fields those clients actually display.

Flutter's commentary widget test was updated for the new shot teaser and was not executed here.
