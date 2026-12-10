# GTEX simulation architecture

The competitive match has one writer: `MatchEventGenerator.simulate` in `backend/app/match_engine/simulation/event_generator.py`.

Live fixtures reach it through `CanonicalLiveExecutionService` and `live_execution.py`. Both full simulation and live stepping call `_execute_scheduled_item`. A `chance` or `circulation` item calls `_process_chance`, which asks `PossessionChainEngine` what the spell actually does.

## Layers

1. **Authoritative simulation.** Two `TeamRuntimeState` sides, the seeded `Random`, the tactical context, and the possession chain. This is the only place a goal can be created.
2. **Persistence.** `MatchEvent` rows, checkpoint RNG state, and the live execution schedule. New event types are short strings (`pass`, `tackle`, `interception`, `dribble`, `cross`, `clearance`, `corner`) and fit the existing 32-character column.
3. **Commentary.** `MatchCommentaryTimelineGenerator` and, for live lines, `LiveCommentaryEngine`. Both read the event. Neither rolls a different result.
4. **Picture.** `authoritative_spatial_simulation.py` and the React/Flutter pitches read `render.origin` and `render.target`. Chain steps write those coordinates. The clients interpolate them.
5. **Statistics.** Team passes, tackles, interceptions, crosses, fouls, and territory ticks are incremented when the step is resolved. The summary reads those counters.
6. **Replay.** The stored event list is the replay. The same request and seed call `simulate` again and return the same list.

## Spell

A spell has a route from the existing tactical roll (`transition`, `central_combine`, `wide_overlap`, `set_piece`, `press_break`), a ball depth and lane, and up to six actions. Attack spells start further up the pitch than circulation spells. After at least one action, an attack in the final third is likely to shoot. It can still be tackled, intercepted, or pulled back for offside before that.

Shot distance follows the depth of the ball. The shot family follows how the move arrived (through ball, cross, counter, set piece, or a strike from outside). Expected goals then use that distance, angle, and family. A large strength gap raises the weaker side's conversion slightly so a stronger team is favoured without being unbeatable.

## Version

`SIMULATION_VERSION` is `gtex-possession-1` in `possession_chain.py`. It is stamped on kickoff and on chain events.
