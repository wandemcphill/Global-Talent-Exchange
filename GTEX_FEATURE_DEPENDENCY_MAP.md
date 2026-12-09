# GTEX Feature Dependency Map

Updated: 2026-12-09

Only the matchday tactical chain was traced from the screen to the simulation request. Other domains are listed at the module that owns them. They are not marked complete.

## Matchday tactics (traced)

| Step | Where |
| --- | --- |
| React screen | `frontend/react-shell/src/pages/Lineup.tsx`, mentality from `Squad.tsx` and `ClubOperationsCentre3D.tsx` |
| Flutter screen | `frontend/lib/features/club/gtex_lineup_editor_screen.dart` |
| React call | `POST /owner/clubs/{club_id}/lineup-preference` |
| Flutter call | `PUT /api/clubs/{club_id}/lineup` |
| Mentality call | `PUT /owner/clubs/{club_id}/mentality` |
| Service | `save_owner_lineup_preference`, `ClubMatchPlanService.save_plan`, `select_manager_matchday_lineup`, `resolve_manager_mentality_decision` |
| Stored state | `OwnerClubState.facilities_json` keys `_owner_lineup_preference`, `_tactical_setup`, `_last_manager_matchday_selection`; `OwnerClubState.mentality`; `ClubMatchPlan` on both the Flutter lineup route and a complete React manager sheet |
| Match build | `SyntheticSquadFactory._manager_profile_for_team`, `merge_ratified_matchday_profile`, `_build_tactics`, `_kickoff_formation` |
| Freeze | `kickoff_team_sheet_entry`, `CompetitionMatchExecution.simulation_request_json` |
| Engine consumption | `filed_shift` in `MatchEventGenerator._live_attack_rating` and `_live_defense_rating`; `TacticalStyle` in `strength.py` |
| Permissions | Lineup routes require the club owner or an admin. Mentality uses `require_state` for the owner. |
| Downstream | Live ratings, kickoff metadata, and the lineup screen's filed sheet. Competition standings were not re-checked. |
| Failure | An invalid formation is rejected. A sheet with no goalkeeper is not used. A mentality the manager rejects is stored as the manager's effective mentality. |

## Other domains (located, not re-played)

| Domain | Backend home | Client home |
| --- | --- | --- |
| Deposits | `backend/app/owner_console/money.py` | React wallet and payment callback pages; Flutter wallet flows |
| Ledger | `backend/app/wallets/service.py` | Same wallet surfaces |
| Club lifecycle | `backend/app/owner_console/service.py`, `backend/app/club_lifecycle/` | `MyClubs.tsx`, Flutter club screens |
| Player market | `backend/app/market/service.py`, `backend/app/players/` | `Market.tsx`, `TransferHub.tsx` |
| Competitions | `backend/app/owner_console/competitions.py`, competition engine | `Competitions.tsx`, Flutter competition tests |
| Jackpot | admin jackpot panel, treasury routes, and `ecosystem_waterfall_summary` | `Jackpot.tsx`, `Finance.tsx`, Flutter owner console |
| Advertising | `backend/app/ads_engine/` | `AdminAdvertising.tsx`, advertiser portal |
| Messages | `backend/app/owner_console/comms_persistence.py` | `Inbox.tsx` |
| Admin | `backend/app/admin_godmode/`, `backend/app/admin/` | `Admin.tsx`, `AdminControls.tsx` |

A row in this table means the code exists. It does not mean the user journey was executed.
