# Remaining gameplay blockers

Ordered by what still makes a match feel thin.

1. **Off-ball players.** Each spell now records all 22 coordinates in `positions`, and the spatial picture uses that list instead of sliding the block on its own. The coordinates are still a formation block around the ball: line height, width, and pressing change the block, and the carrier, receiver, and presser are pinned to the action. Players do not yet choose their own run on a separate tick.

2. **Quiet passes are summarised.** A spell stores a handful of actions, not every square pass in a real move. The timeline is much more varied than a shot list. It is not a 90-minute trace of twenty-two bodies.

3. **Scheduled incidents.** Yellow cards, red cards, and some fouls are still counted at kickoff and dropped onto minutes. Fouls, offsides, and corners also emerge from the spell. The two sources can both appear in one match.

4. **Set-piece routines.** `set_piece_emphasis` now raises the shot and the cross, and lowers the recycle, when the spell is a set piece. A high aerial rating also makes that player the more likely target. There is still no separate corner or free-kick routine with assigned takers.

5. **Picture and assets.** The baked four-frame atlas and the generated ball are still the picture. The Kenney CC0 sports pack is a legal candidate and is not wired in. See `GTEX_GAME_ASSET_MANIFEST.md`.

6. **Flutter event widgets.** Types the match centre does not know, including cross, interception, and corner, still use the pass widget. The sentence is correct. The icon is not.

7. **Browser playthrough.** The headless engine and the match-engine tests have been run. A logged-in club session in the browser has not.

8. **Goal volume.** Forty default matches averaged 1.62 goals and 7 goalless games. That is low against a typical professional match. Raising it further has to stay inside the shot model. The stronger-side test fails if the underdog boost is large enough to erase the gap.
