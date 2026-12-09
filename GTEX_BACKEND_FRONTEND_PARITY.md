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

The gap that remains: a client that only reads `GET /clubs/{id}/lineup` sees `ClubMatchPlan` when no manager sheet is filed. React does not write `ClubMatchPlan`. After a React save, `get_plan` prefers the manager sheet, so the next read should agree. Before the manager has filed a complete eleven, the two stores can differ.

## Mentality

React can submit defensive, balanced, or attacking. The backend may return a different effective mentality when the manager rejects the request. That effective value is now written back onto the tactical setup and the current sheet.

Flutter's lineup editor does not send mentality. A Flutter-only session keeps whatever mentality was already stored.

## Intentional difference

The manager remains the sporting authority on both clients. The owner preference is non-binding. That is existing product behaviour, not a client bug.
