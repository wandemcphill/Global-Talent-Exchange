# GTEX Match And Tactical Integrity

Updated: 2026-12-09

This record covers the path from a saved club tactic to the match that is actually played. It is not a claim that every football surface is finished.

## What was broken

Owner-console tactics were stored as words. `_tactical_setup` and the matchday sheet keep pressing, width, tempo, and the defensive line as labels such as `high`, `deep`, `narrow`, and `fast`.

`SyntheticSquadFactory._build_tactics` only read integers on the manager profile. `filed_shift` treats a missing integer as zero, so a saved high press did not change the live attack or defence rating.

`_build_tactics` also set `style` and left `mentality` at `balanced`. The live rating in `MatchEventGenerator._live_attack_rating` reads `mentality`, not `style`. An attacking or defensive plan could change squad strength and still be rated as balanced once the match was running.

A mentality saved with `PUT /owner/clubs/{club_id}/mentality` updated `OwnerClubState.mentality` and returned the manager's decision. It did not update `_tactical_setup` or the filed matchday sheet. The match factory did not call `resolve_manager_mentality_decision`, so a later kickoff could keep a stale sheet mentality.

The kickoff metadata copied player ids and the manager name. It did not copy the formation or the tactical numbers on the simulation request.

## What the match uses now

`merge_ratified_matchday_profile` converts those labels into the 0–100 numbers the simulator reads, and copies the ratified formation onto the manager profile.

| Saved label | Engine number |
| --- | --- |
| very_low | 24 |
| low, deep | 32 |
| narrow | 36 |
| slow | 38 |
| medium, normal, balanced, standard | 55 |
| wide | 72 |
| aggressive | 74 |
| fast | 76 |
| high | 78 |
| very_high | 88 |

When those numbers are present, `team_instructions_filed` is set so the mentality adjustment does not add a second press or tempo delta on top of the filed number.

The manager's effective mentality from `resolve_manager_mentality_decision` wins over a stale sheet. `TeamTacticalPlanInput.mentality` is set to the same value as `style`, which is what `_live_attack_rating` and `_live_defense_rating` consume.

A shape already stored on `_last_manager_matchday_selection` stays in the allowed formation list. Kickoff keeps that sheet. A shape that was never filed, such as a stray `4-3-3` against a ratified `5-3-2`, is not used.

`PUT /owner/clubs/{club_id}/mentality` now writes the effective mentality onto `_tactical_setup` and, when a sheet already exists, onto that sheet. The XI is not rebuilt by this call.

`kickoff_team_sheet_entry` freezes formation, starter roles, and tactical numbers from the simulation request. A later edit to the club's standing tactics does not rewrite that entry.

## Hired contract and the filed sheet

`build_match_manager_profile` still supplies the hired manager's pressing, tempo, width, and defensive line. `align_hired_profile_to_matchday` then does two things:

- A formation already stored on `_last_manager_matchday_selection` is added to the allowed list, so kickoff keeps that sheet.
- When the club has an appointed manager, the effective matchday mentality replaces the contract's default mentality.

A shape that is not on the sheet and not in the hired list is still rebuilt to the contract's shape. The hired-manager formation test still expects a stray `4-3-3` to become `5-3-2`.

Per-fixture `owner_pre_match_tactics` on the canonical match still replaces mentality numbers at runner time. That path already had tests.

Building a match can still reline a sheet when the hired marketplace manager does not play the filed shape. That behaviour is covered by `test_classic_match_shape.py` and was left in place.

## Evidence

`backend/tests/test_matchday_tactical_snapshot.py`

- Qualitative labels become engine numbers.
- A ratified `5-3-2` with high press, fast tempo, narrow width, and a deep line is the plan `_build_tactics` returns, and `filed_shift` treats high and low press differently.
- An already filed `4-3-3` is not rebuilt when it is on the allowed list.
- Manager authority can force a defensive mentality over a stale attacking sheet, and the low press number still reaches the engine.
- The kickoff snapshot keeps the request's `5-3-2` and defensive numbers after the club default is described as `4-3-3`.

`backend/tests/manager_marketplace/test_service.py::test_hired_manager_formation_reaches_the_match_profile` still passes. A hired `5-3-2` / `4-4-2` manager still rejects a `4-3-3` kickoff and keeps pressing `72`.
