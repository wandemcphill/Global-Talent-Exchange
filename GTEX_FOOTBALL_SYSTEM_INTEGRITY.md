# GTEX Football System Integrity

Updated: 2026-12-09

Squad, lineup, team sheet, tactics, and match configuration are one chain. This note records the chain that was traced and the break that was repaired. It does not mark the football product complete.

## Authoritative chain

1. The owner files a preference.
   - React: `POST /owner/clubs/{club_id}/lineup-preference` in `frontend/react-shell/src/pages/Lineup.tsx`.
   - Flutter: `PUT /api/clubs/{club_id}/lineup` in `frontend/lib/data/club_lineup_repository.dart`, which `ClubMatchPlanService.save_plan` turns into the same owner preference and then calls the manager.
2. `select_manager_matchday_lineup` in `backend/app/owner_console/autonomous_staff_engine.py` is the sporting authority. The owner's eleven is a non-binding preference. The manager accepts it, declines players, or relines the shape.
3. The result is stored on `OwnerClubState.facilities_json._last_manager_matchday_selection`.
4. `ClubMatchPlan` is written by both lineup routes. Flutter writes it from `PUT /clubs/{id}/lineup`. React's preference route copies the manager sheet into the same row through `sync_from_manager_sheet`. `get_plan` still prefers the filed sheet, and that sheet is what the row stores once it is complete. Every re-file also syncs the row. `select_manager_matchday_lineup` ends by calling `sync_from_manager_sheet`, so Auto-fill's `matchday-selection` read, kickoff, and the pre-match save cannot leave the row on an older eleven.
5. Mentality is `PUT /owner/clubs/{club_id}/mentality`. The manager may reject it. The effective value is now stored on `_tactical_setup.mentality` and on the existing sheet.
6. At kickoff, `SyntheticSquadFactory._lineup_from_manager_decision` reads that sheet. `merge_ratified_matchday_profile` supplies formation and numeric tactics. `resolve_manager_mentality_decision` supplies the mentality the engine will play.
7. `CanonicalLiveExecutionService.start_live_execution` stores `simulation_request_json` and a kickoff team sheet that includes formation, roles, and tactics. Later changes to the club default do not rewrite that request.

## Rules that stay in force

- The goalkeeper is placed first. A sheet with no goalkeeper is rejected by the match factory.
- Formation lines must sum to 10 outfield players.
- A marketplace manager with filed instructions only keeps a sheet shape that is in that manager's formation list.
- Injured players are removed inside `select_manager_matchday_lineup` when an active injury case or `injured_days` says they are unavailable.

## Still open

- Live in-match tactical changes are a separate revision path (`apply_live_tactical_revision`). This slice did not add a new live-control test.
- Player roles and individual instructions are not a full instruction set on the kickoff snapshot. The snapshot stores line roles (`GK`, `DF`, `MF`, `FW`) from the formation, not a richer per-player duty.
- Competition standings, player ratings, and spectator payloads were not re-played end to end in this session.
- The lineup GET shows a shorter filed sheet, and an explicit empty `starting_xi_ids` list, instead of an older eleven. Kicking off a match still requires 11 eligible players in the match factory, and that factory does not rebuild the eleven from the previous plan when the manager sheet is explicitly empty.
- A player who leaves the club is removed from the seller's matchday sheet and from `ClubMatchPlan`.
