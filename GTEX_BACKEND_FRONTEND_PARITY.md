# GTEX Backend Frontend Parity

Updated: 2026-12-09

React and Flutter do not have to share a layout. They do have to file the same lineup and read the same match.

## Lineup

| | React | Flutter |
| --- | --- | --- |
| Screen | `frontend/react-shell/src/pages/Lineup.tsx` | `frontend/lib/features/club/gtex_lineup_editor_screen.dart` |
| Save | `POST /owner/clubs/{id}/lineup-preference` | `PUT /api/clubs/{id}/lineup` |
| What is stored | Owner preference, then the manager sheet | `ClubMatchPlan`, then the same manager sheet |
| Formation | Sent as `preferred_formation` | Sent as `formation` |
| Mentality | Separate `PUT /mentality` from Squad and the operations centre | Not on the lineup editor |

Both saves call `select_manager_matchday_lineup` when the club has owner state. The match factory reads that sheet. The tactical numbers fixed in this checkpoint apply to both clients once the setup is stored.

After a React save, `save_owner_lineup_preference` copies the manager's filed sheet into `ClubMatchPlan`. `GET /clubs/{id}/lineup` and the stored plan then name the same formation and the same player ids. A squad row id is shown as its `player_ref` on that read, which is the id Flutter's lineup screen already uses. React's Auto-fill reads `GET /owner/clubs/{id}/matchday-selection`, which re-files the sheet; that re-file now also copies the sheet into `club_match_plans`, so Flutter's GET and the stored row agree after Auto-fill too.

A filed sheet with a valid formation replaces the older plan, including a sheet shorter than 11 and a sheet whose `starting_xi_ids` list is explicitly empty. The lineup GET and `club_match_plans` then show that sheet instead of the previous eleven. A selection that does not contain `starting_xi_ids` still leaves the stored plan in place. `filed_sheet_view` still requires 11 players when a caller asks for a full match XI, and kickoff does not refill an explicit empty sheet from the previous plan.

## Mentality

React can submit defensive, balanced, or attacking. The backend may return a different effective mentality when the manager rejects the request. That effective value is now written back onto the tactical setup and the current sheet.

Flutter's lineup editor does not send mentality. A Flutter-only session keeps whatever mentality was already stored.

## Owner executive seats

React Control Center already shows "Seat empty" and leaves mood unset when no manager is filed. Flutter now uses the same rule. The Flutter console also no longer shows a stand-in player, a 4-3-3 sheet, or a 248,500 cash pulse when those values are not on the club record.

## Jackpot and fee pools

React `Jackpot.tsx`, React `Finance.tsx`, React `ControlCenter.tsx`, and the Flutter owner console all read `ecosystem_waterfall`. They now label the three pools as recorded balances. A missing jackpot state is shown as not filed in React. Flutter still renders the numbers the API returns; with the backend change those numbers are the account balances, including 0.

## Intentional difference

The manager remains the sporting authority on both clients. The owner preference is non-binding. That is existing product behaviour, not a client bug.
