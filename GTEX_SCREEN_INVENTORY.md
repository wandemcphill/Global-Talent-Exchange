# GTEX Screen Inventory (React Web + Flutter)

**Branch:** `gtex/autonomous-product-experience-overhaul`  
**Sources of Truth:**
- React Web: `frontend/react-shell/src/App.tsx`
- Flutter: `frontend/lib/router/app_router.dart` & `frontend/lib/navigation/app_destinations.dart`  
**Updated:** 2026-12-09

**Disposition Key:**
- `REDESIGNED-VERIFIED`: Overhauled onto the canonical Dark Navy & Gold GTEX Design System with domain invariants verified by build, static analysis/tests, and/or live browser QA.
- `PROTECTED`: FM23-class broadcast or authoritative match engine surface — visual/engine architecture preserved; HUD tokens aligned only.
- `INTERNAL-QA`: Unlinked fixture/capture harness — never exposed in production nav.
- `ORPHANED-TESTED`: Unmounted legacy file retained for backwards-compatible unit test coverage; superseded by active portal.
- `ORPHANED` / `REDIRECT`: Unmounted legacy file or alias route.

---

## PART A — REACT WEB (`frontend/react-shell`)

### A1. Public, Auth, Commercial & Top-Level Routes

| Route | Page File | Archetype / Domain | Disposition | Notes |
| --- | --- | --- | --- | --- |
| `/` | `Landing.tsx` | Marketing / Entry | `REDESIGNED-VERIFIED` | Dark Navy & Gold; residual `GTC`/`FNC` & empty ad box fixed; Round 2 browser-verified (desktop + mobile) |
| `/nigeria` (alias `/play-in-nigeria`) | `NigeriaPlay.tsx` | Regional Landing | `REDESIGNED-VERIFIED` | Aligned to canonical tokens & Nigeria onboarding flow |
| `/login`, `/signup` | `AuthPage.tsx` | Authentication | `REDESIGNED-VERIFIED` | Broken `/assets/stadium_bg.png` fixed; `impeccable detect` 0 findings; Round 2 browser-verified |
| `/onboarding` | `Onboarding.tsx` | Club Ownership Charter | `REDESIGNED-VERIFIED` | `ClubTakeoverScene` in `IdentityStep` + Dark Navy & Gold token parity |
| `/payment/callback` | `PaymentCallback.tsx` | Payments | `REDESIGNED-VERIFIED` | Payment provider callback verification aligned to canonical tokens |
| `/club/:clubSlug`, `/clubs/:clubSlug` | `PublicClubProfile.tsx` | Public Club Dossier | `REDESIGNED-VERIFIED` | Privacy-filtered public dossier & challenge dispatch; Jest-verified |
| `/visual-review`, `/gift-capture` | `VisualReviewPage.tsx`, `GiftCapturePage.tsx` | QA / 3D Capture | `INTERNAL-QA` | Internal 3D/UI review & gift capture harnesses |
| `/advertise`, `/advertise/music`, `/advertise/brands`, `/advertise/pricing` | `CommercialPublicPortal.tsx` | Commercial Network | `REDESIGNED-VERIFIED` | Brand & music placements, pricing aligned |
| `/advertiser/login`, `/advertiser/register` | `AdvertiserAuthPage.tsx` | Advertiser Auth | `REDESIGNED-VERIFIED` | Dedicated advertiser authentication aligned |
| `/advertiser/*` (`dashboard`, `campaigns`, `campaigns/new`, `campaigns/:id`, `brands`, `music`, `billing`, `subscriptions`, `reports`, `settings`) | `AdvertiserWorkspacePortal.tsx` | Advertiser Workspace | `REDESIGNED-VERIFIED` | Guarded by `AdvertiserRouteGuard`; canonical Dark Navy & Gold |
| `/admin/advertising/*` (`accounts`, `campaigns`, `music`, `placements`, `pricing`, `payments`, `analytics`) | `AdminAdvertising.tsx` | Commercial Admin | `REDESIGNED-VERIFIED` | Guarded by `AdminRouteGuard` in `App.tsx`; browser-verified redirect |

### A2. Authenticated `/app/*` Routes (`AppShell`)

| Route | Page File | Page Archetype | Disposition | Notes |
| --- | --- | --- | --- | --- |
| `/app` | `ControlCenter.tsx` | 1. Club HQ / Ownership Ledger | `REDESIGNED-VERIFIED` | Strict Owner ≠ Manager; eyebrow kickers & KPI grids stripped; Jest-verified |
| `/app/clubs` (alias `/app/club`) | `MyClubs.tsx` | 1. Club HQ / Ownership Ledger | `REDESIGNED-VERIFIED` | Multi-club ownership portfolio; canonical Dark Navy & Gold |
| `/app/market` (aliases `player-cards`, `players`, `club-sale-market`) | `Market.tsx` | 2. Transfer Exchange | `REDESIGNED-VERIFIED` | `PlayerCard` pseudo-3D removed; `ICON · 1 OF 1` vs `200 SHARES` enforced |
| `/app/transfer-hub` (alias `/app/transfers`) | `TransferHub.tsx` | 2. Transfer Exchange | `REDESIGNED-VERIFIED` | Active transfer negotiations & bids |
| Drawer (`PlayerDrawer`) | `components/gtex/PlayerDrawer.tsx` | 4. Player Dossier | `REDESIGNED-VERIFIED` | Legends `ICON · 1 OF 1` vs Active `200 SHARES` |
| `/app/finance` (alias `/app/wallet`) | `Finance.tsx` | 5. Wallet & Treasury | `REDESIGNED-VERIFIED` | GTX Emerald `#22C58B` vs FAN Gold `#E8C766`; private banking ledger |
| `/app/coin-traders` | `CoinTraders.tsx` | 7. Trader Exchange | `REDESIGNED-VERIFIED` | P2P liquidity order book, escrow & settlement telemetry |
| `/app/competitions`, `/app/competitions/:id` | `Competitions.tsx`, `CompetitionDetail.tsx` | 6. Competitions | `REDESIGNED-VERIFIED` | Free-entry pyramid ladder; GTEX-funded prizes; zero buy-in copy |
| `/app/match/:id`, `/app/matches/:id` | `MatchCenter.tsx` | 3. Live Matchday Broadcast | `PROTECTED` | Authoritative match engine + WebGL/2D broadcast HUD |
| `/app/governance`, `/app/authority`, `/app/clubs/:clubId/governance` | `ClubAuthorityPage.tsx` | Club Governance | `REDESIGNED-VERIFIED` | Owner authority & boardroom governance |
| `/app/showroom`, `/app/clubs/:clubId/showroom` | `Showroom.tsx` | Prestige Showroom | `REDESIGNED-VERIFIED` | 3D prestige showroom (`GtexSceneViewport`) |
| `/app/campus`, `/app/clubs/:clubId/campus` | `ClubCampus.tsx` | 3D Campus Builder | `REDESIGNED-VERIFIED` | 3D facility campus |
| `/app/squad`, `/app/lineup`, `/app/staff-market` | `Squad.tsx`, `Lineup.tsx`, `StaffMarket.tsx` | Squad & Managerial Delegation | `REDESIGNED-VERIFIED` | Owner ≠ Manager copy boundaries enforced |
| `/app/academy`, `/app/build-a-son`, `/app/regens/create-son` | `Academy.tsx` | Youth Academy & Regens | `REDESIGNED-VERIFIED` | Youth intake, progression, bloodline scions |
| `/app/regen-world`, `/app/awards` | `RegenWorld.tsx`, `RegenAwards.tsx` | Regens & Awards | `REDESIGNED-VERIFIED` | Living football world regens & honours |
| `/app/national` | `NationalTeam.tsx` | National Team | `REDESIGNED-VERIFIED` | Squad rental only; competition entry strictly free |
| `/app/referrals` | `Referrals.tsx` | Growth / Referrals | `REDESIGNED-VERIFIED` | Referral hub aligned |
| `/app/jackpot`, `/app/creator-access`, `/app/inbox`, `/app/community` | `Jackpot.tsx`, `CreatorAccess.tsx`, `Inbox.tsx`, `Community.tsx` | Supporter & Social | `REDESIGNED-VERIFIED` | Actionable owner decision inbox & supporter flows; Jest-verified |
| `/app/story`, `/app/trophies`, `/app/dynasty`, `/app/clubs/:clubId/story` | `ClubStory.tsx` | Club Story / Dynasty | `REDESIGNED-VERIFIED` | Trophy cabinet & dynasty timeline |
| `/app/newsroom` | `Newsroom.tsx` | Media / Newsroom | `REDESIGNED-VERIFIED` | Autonomous football media desk |
| `/app/club/studio`, `/app/clubs/:clubId/studio`, `/app/settings/kit-studio` | `ClubIdentityStudio.tsx` | 8. Settings & Preferences | `REDESIGNED-VERIFIED` | Kit & crest 3D identity studio |
| `/app/settings/appearance` (alias `/app/appearance`) | `AppearanceStudio.tsx` | 8. Settings & Preferences | `REDESIGNED-VERIFIED` | Visual theme & appearance controls |
| `/app/admin`, `/app/admin/referrals`, `/app/admin/advertising/*` | `Admin.tsx`, `ReferralAdmin.tsx`, `AdminAdvertising.tsx` | Platform Admin | `REDESIGNED-VERIFIED` | Admin consoles (`AdminControls.tsx`, `AdminAiPanel.tsx` subviews) |

### A3. React Orphaned / Legacy Files
- `AdvertiserAds.tsx`: `ORPHANED-TESTED` — unmounted, superseded by `AdvertiserWorkspacePortal.tsx`, retained for unit test coverage.
- `JerseyTurntable.tsx`: `INTERNAL-QA` / sub-component — not directly routed in `App.tsx`.

---

## PART B — FLUTTER (`frontend/lib`)

### B1. Core Shell, Navigation & Design Foundation
- **Shell Host:** `lib/navigation/gtex_app_shell.dart` (`GtexAppShell` with live `GtexWorldClockHeaderPill`), `lib/ui_gtex/layout/gtex_shell_scaffold.dart`, `lib/features/navigation/model/gtex_shell_navigation_model.dart` — `REDESIGNED-VERIFIED` (unified workspace copy & Dark Navy/Gold tokens; `flutter analyze` 0 issues).
- **Theme & Primitives:** `gtex_colors.dart`, `gte_surface_panel.dart`, `gte_shell_theme.dart`, `app_page_layout.dart`, `gtex_money.dart`, `gtex_coin_chip.dart`, `gtex_player_card.dart`, `gte_theme_registry.dart` — `REDESIGNED-VERIFIED` (GTX Emerald `#22C58B` / FAN Gold `#E8C766`, retired `GTC`/`FNC`, craft-floor violations removed).

### B2. Public, Auth, Onboarding & Profile Routes

| Route(s) | Screen File(s) | Page Archetype | Disposition | Notes |
| --- | --- | --- | --- | --- |
| `/`, `/landing` | `screens/gtex_public_landing_screen_v2.dart`, `features/onboarding_redesign/gtex_22_home_screen.dart` | Marketing / Entry | `REDESIGNED-VERIFIED` | Mobile headline leading & duplicate top-left `GTEX` navbar lockup fixed; Round 2 browser-verified |
| `/auth`, `/profile/login`, `/profile/signup` | `screens/auth/gtex_22_auth_gateway.dart`, `screens/auth/gtex_account_signup_screens.dart`, `screens/gte_login_screen.dart` | Authentication | `REDESIGNED-VERIFIED` | Multi-lane auth (`user`, `creator`, `coin_trader`) aligned to Dark Navy & Gold |
| Onboarding | `screens/onboarding/gtex_new_user_onboarding_screen_v2.dart`, `gte_region_selection_screen.dart` | Club Ownership Charter | `REDESIGNED-VERIFIED` | Aligned with React executive charter; 20 post-fix `onboarding_redesign` tests passing |
| `/showroom/:code` | `features/owner_console/presentation/public_showroom_screen.dart` | Prestige Showroom | `REDESIGNED-VERIFIED` | Public showroom viewer |
| `/clubs/:clubId/profile`, `/owners/:ownerUserId/profile` | `screens/clubs/gtex_public_club_profile_screen_v2.dart`, `features/club_redesign/presentation/gtex_public_club_home_v3.dart` | Public Club / Owner Dossier | `REDESIGNED-VERIFIED` | Privacy-filtered public dossiers |
| `/profile`, `/settings`, `/account` | `screens/profile/gtex_live_profile_screen.dart` | 8. Settings & Preferences | `REDESIGNED-VERIFIED` | Identity, preferences, admin entry |

### B3. Primary Authenticated App Routes

| Route(s) | Screen File(s) | Page Archetype | Disposition | Notes |
| --- | --- | --- | --- | --- |
| `/home`, `/app`, `/club` | `features/home/home_screen.dart`, `screens/clubs/gtex_club_owner_dashboard_screen_v2.dart`, `features/owner_console/presentation/owner_console_screen.dart` | 1. Club HQ / Ownership Ledger | `REDESIGNED-VERIFIED` | Owner ≠ Manager & unified navy/gold tokens verified |
| `/market`, `/player-market`, `/market/transfers`, `/football/transfer-center` | `features/player_market_redesign/presentation/gtex_player_market_redesign_screen.dart`, `gtex_market_ownership_desk_screen.dart`, `screens/gte_market_players_screen_v2.dart` | 2. Transfer Exchange | `REDESIGNED-VERIFIED` | `gtex_player_card.dart` aligned; `ICON · 1 OF 1` vs `200 SHARES` enforced |
| `/player-cards`, `/player-cards/inventory`, `/clubs/sale-market` | `features/player_card_marketplace/presentation/player_card_marketplace_screen.dart`, `features/club_sale_market/presentation/club_sale_market_screen.dart` | 2. Transfer Exchange | `REDESIGNED-VERIFIED` | Card packs, inventory, and club sale listings |
| `/players/:playerId/profile` | `features/player_detail/gtex_fm_player_profile_screen.dart` | 4. Player Dossier | `REDESIGNED-VERIFIED` | FM-class player dossier; legend vs active share rules verified |
| `/wallet`, `/capital`, `/orders`, `/payments`, `/kyc`, `/compliance` | `screens/wallet/gtex_wallet_overview_screen_v2.dart`, `gte_funding_flow_screen.dart`, `gte_withdrawal_flow_screen.dart`, `gtex_kyc_screen_v2.dart`, `features/trust_ops_redesign/presentation/gtex_wallet_orders_screen.dart` | 5. Wallet & Treasury | `REDESIGNED-VERIFIED` | Unified `GTX` Emerald / `FAN` Gold via `gtex_money.dart`; `GTC`/`FNC` retired |
| `/competitions`, `/competitions/hosted`, `/competitions/gtex`, `/competitions/create`, `/competitions/:family/:id` | `features/competition_redesign/presentation/gtex_competitions_hub_screen_v2.dart`, `features/competitions/presentation/gtex_live_competitions_command_screen.dart`, `screens/competitions/*` (`competition_discovery_screen.dart`, `competition_detail_screen.dart`, `competition_join_screen.dart`, `competition_create_screen_v2.dart`) | 6. Competitions | `REDESIGNED-VERIFIED` | Zero buy-in / entry-fee UI; free entry & GTEX-funded prizes verified by tests |
| `/coin-traders`, `/app/coin-traders`, `/trader`, `/trader-dashboard`, `/app/trader-dashboard` | `features/coin_trader_redesign/*`, `screens/trader/trader_dashboard_screen.dart` | 7. Trader Exchange | `REDESIGNED-VERIFIED` | `coin_trader_api`, models & panels aligned; endpoints verified against backend router |
| `/matches`, `/matches/viewer/:matchKey`, `/match/:matchId`, `/match-center/:matchId`, `/live-match/:matchId` | `features/match/match_viewer_route_screen.dart`, `features/match/gte_live_match_hub_route_screen.dart`, `screens/match/gtex_match_viewer_screen.dart`, `screens/match/gtex_match_center_screen_v2.dart`, `features/match_redesign/presentation/gtex_match_center_screen_v2.dart` | 3. Live Matchday Broadcast | `PROTECTED` | Protected match viewer & HUD (visual tokens aligned only); Unity Windows runtime separate |
| `/lineup`, `/managers`, `/coaches` | `features/club/gtex_lineup_editor_screen.dart`, `screens/manager_market_screen.dart` | Squad & Managerial Delegation | `REDESIGNED-VERIFIED` | Owner ≠ Manager separation preserved |
| `/academy`, `/world/regens`, `/regens`, `/regen-world`, `/regens/create-son`, `/regens/request-son`, `/awards`, `/world/awards` | `screens/clubs/academy_*_screen.dart`, `features/regen_redesign/presentation/gtex_regen_world_screen_v2.dart`, `gtex_create_son_screen_v2.dart`, `features/regens/request_son_screen_v2.dart` | Youth Academy & Regens | `REDESIGNED-VERIFIED` | Academy, scouting, regens, Build-a-Son |
| `/national-team`, `/rentals`, `/national-rentals` | `screens/gtex_national_team_rental_screen_v2.dart`, `features/national_team_rental_redesign/presentation/gtex_national_team_rental_screen.dart` | National Team | `REDESIGNED-VERIFIED` | Squad rental cost only; free competition entry |
| `/world`, `/world/federations`, `/federations` | `features/federations/federations_hub_screen.dart`, `features/football_world_simulation/presentation/football_world_simulation_screen.dart` | Living World & Federations | `REDESIGNED-VERIFIED` | Regional governance & world simulation |
| `/clubs/:clubId/identity`, `.../trophy-cabinet`, `.../dynasty` | `features/club_identity/jerseys/presentation/*`, `features/club_identity/trophies/presentation/*`, `features/club_identity/dynasty/presentation/*`, `features/club_identity/reputation/presentation/*` | Club Identity & Heritage | `REDESIGNED-VERIFIED` | Kits, badges, trophies, eras, reputation |
| `/app/inbox`, `/inbox`, `/notifications`, `/community`, `/social`, `/chat`, `/clips`, `/viral`, `/viral-feed`, `/tasks`, `/disputes`, `/support` | `features/owner_console/presentation/owner_inbox_screen.dart`, `screens/notifications/gte_notifications_screen_v2.dart`, `screens/chat/gtex_chat_screen_v2.dart`, `features/viral_feed/presentation/viral_feed_screen.dart`, `features/tasks/gtex_daily_challenges_screen.dart`, `screens/support/gtex_disputes_screen_v2.dart` | Comms, Social & Tasks | `REDESIGNED-VERIFIED` | Actionable owner inbox, clips, daily tasks, disputes, social fan hub |
| `/admin`, `/admin/launch-control`, `/admin/trust-ops`, `/admin/matchday-economy`, `/admin/notifications`, `/admin/coin-traders` | `screens/admin/admin_command_center_screen.dart`, `gtex_admin_command_center_screen_v2.dart`, `gtex_admin_trust_ops_screen_v2.dart`, `features/launch_control_redesign/*`, `features/matchday_economy_redesign/*`, `features/admin_command_redesign/*` | Platform Admin | `REDESIGNED-VERIFIED` | Capability-gated admin operations & coin economy panels aligned |

### B4. Flutter Internal / Legacy / Redirect Surfaces
- `/design-lab`, `/design-lab/club-player-progression`, `/design-lab/market-ownership`, `/design-lab/competitions`: `INTERNAL-QA` — deliberately unlinked fixture-only review surfaces.
- `/matches/broadcast/:matchKey`, `/matches/3d/:matchKey`, `/matches/native-3d`, `/matches/spectate`, `/matches/simulate`, `/play`, `/broadcast`, `/competitions/streamer/engine`: `REDIRECT` — alias routes redirecting to active viewer/hub surfaces.
- Legacy v1 duplicates (`gte_market_players_screen.dart`, `gte_wallet_overview_screen.dart`, `gte_notifications_screen.dart`, `gte_competitions_hub_screen.dart`, `competition_create_screen.dart`, `creator_dashboard_screen.dart`): `ORPHANED` / superseded by `_v2` and `features/*_redesign` counterparts; kept token-aligned where still referenced by legacy routes.
