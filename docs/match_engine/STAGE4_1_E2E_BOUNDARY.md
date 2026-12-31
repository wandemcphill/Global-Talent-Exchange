# GTEX Stage 4.1 — E2E Test Boundary & Stage 5 Readiness Audit

This document explicitly distinguishes what is verified by synthetic-frame contract tests, in-process backend integration tests, and what requires full browser / real infrastructure / physical device execution in Stage 5.

## 1. Current Test Layers & Exact Boundaries

| Layer | Files | Uses Real DB / Service? | Uses Real WebSocket / HTTP? | Uses Real Browser / GPU? | Uses Synthetic Frames? |
|---|---|---|---|---|---|
| **Frontend contract & transition unit tests** | `stage4CanonicalParity.test.tsx`, `stage4_1EngineTransition.test.tsx`, `SpatialInterpolator.test.ts` | No | No (hook/dedup harness) | No (Jest / jsdom) | **Yes** (mirrors canonical `MatchTimelineFrameView` schema) |
| **Backend integration & safety suites** | `test_stage4_canonical_continuous_integration.py`, `test_stage4_1_execution_safety.py`, `test_stage1_live_cadence_and_streams.py`, `test_continuous_engine_stage3.py` | **Yes** (SQLite + full SQLAlchemy schema + `CanonicalLiveExecutionService`) | In-process `MatchRoomManager` + durable ring-buffer / fake Redis | No | No (real `ContinuousMatchEngine` frames & events) |
| **Legacy canonical & match-engine regressions** | `backend/tests/match_engine`, `test_canonical_live_execution_phase{1,2,3,4,6_hardening}.py`, `test_canonical_broadcast_clock.py` | **Yes** (SQLite) | Partially (TestClient / WS tests) | No | No |
| **Multi-match concurrency & realism harnesses** | `benchmark_stage4_continuous_engine.py` | **Yes** (SQLite, 10 matches, 50 spectators) | In-process fan-out | No | No |

## 2. Explicit Non-Lossless Fallback Disclosure (`convert_continuous_checkpoint_to_legacy_with_report`)

Explicit operator-controlled fallback from `continuous` to `legacy` is **NOT fully lossless** (`is_lossless: false`, `fidelity: "partial_degraded_fallback"`).

- **Preserved:** `score`, `clock_minute`, `clock_phase`, `target_end_minute`, `committed_events`, `event_sequences`, `lineup_active_player_ids`, `bench_player_ids`, `substitutions_used`, `yellow_carded_ids`, `red_carded_ids`, `injured_ids`, `formation`, `mentality`, `pressing`, `defensive_line`, `tempo`, `width`, `aggression`, `tactical_instructions` (including queued pending adjustments), `pending_commands_recorded`, `penalty_shootout`, `team_and_player_box_stats`.
- **Not preserved / reset:** `continuous_22_player_kinematics_positions_and_velocities`, `ball_3d_position_velocity_and_spin`, `individual_per_player_stamina_state`, `exact_rng_stream_continuity`, `recent_continuous_viewer_frames`, `mid_play_set_piece_or_action_lock_timers`.
- **Presentation transition:** Emits `frame_tags: [..., "engine_transition", "legacy-event-v1"]` so both 3D (`SpatialInterpolator`) and 2D (`LiveRenderBuffer`) hard-cut cleanly with zero cross-engine interpolation.

## 3. Immutable Engine Selection Policy

- `start_live_execution` writes immutable `selected_engine_mode`, `selected_engine_version`, and `engine_selection_locked: true` into `CompetitionMatchExecution.metadata_json`.
- Toggling `GTE_CONTINUOUS_MATCH_ENGINE_ENABLED=false` blocks **new** matches from selecting `continuous` while leaving **active** continuous matches to finish on their persisted engine and version.
- Controlled emergency stopping uses `CanonicalLiveExecutionService.emergency_pause_execution(...)` (clears leases, blocks competing workers, preserves exact engine/version/checkpoint) and resumes via `resume_halted_execution(...)`.
- Public competition routes (`backend/app/segments/competitions/segment_competitions.py`) expose no continuous-engine opt-in fields.

## 4. Stage 5 Verified Environment Readiness (To Run Only After Stage 4.1 Review)

Inspected on this Linux VM (2026-12-31):
- **Docker:** Available (`29.10.0`) — can spin up isolated PostgreSQL and Redis containers for real `SELECT ... FOR UPDATE SKIP LOCKED`, Redis Streams `XADD`/`XRANGE`, and Pub/Sub validation.
- **Flutter / Dart:** Available (`/opt/flutter/bin/flutter`, `/opt/flutter/bin/dart`).
- **Browser Automation:** `/opt/pyenv/versions/3.12.16/bin/python` (`playwright` installed) and `/usr/bin/google-chrome` available for headless Chromium/Chrome E2E verification.
- **External Hardware Required:** Physical Android Chrome and iOS Safari devices, and native Microsoft Edge desktop, are not attached to this VM and must be validated externally.


## Stage 4.1.1 — checkpoint-version lock and fallback broadcast

- A continuous checkpoint is loadable only when its envelope version, embedded engine-state version, immutable execution selected_engine_version, and a registered loader all agree. The current registry contains gtex-continuous-py-1; unsupported or missing versions are not interpreted with the running code. Any incompatible simulation-semantics change must bump CONTINUOUS_ENGINE_VERSION and either keep a matching old-version loader registered or fail closed.
- A version mismatch is fail-closed: the fixture is paused, execution is halted, worker leases and next-step scheduling are cleared, and the exact checkpoint is preserved. Recovery metadata records expected/observed versions. Resume and conversion fallback remain blocked until a compatible engine worker or explicit versioned checkpoint migration is available.
- Explicit continuous-to-legacy fallback persists a uniquely identified hard-cut frame and publishes a match_engine_transition event with that public frame in stream metadata. The spectator gateway forwards it as payload.frame; the Match Center shared spectator lastFrame feeds both the 2D live buffer and 3D SpatialInterpolator. The event carries public transition disclosure only, not internal tactical instructions.
- Tests cover unknown-version worker recovery/resume rejection, service stream-event adaptation, actual spectator WebSocket delivery, browser hook ingestion of nested frames, and 2D snake_case frame_tags hard-cut normalization.
- The transition frame timestamp is advanced past the latest retained continuous frame; the client deduplicator treats the engine-transition tag as an explicit hard-cut boundary rather than dropping it as minor timestamp jitter.
