# Remaining gameplay blockers

Ordered by what still makes a match feel thin.

1. **Off-ball players.** Each spell records all 22 coordinates, and on a transition or in the final third the spare attacker with the best off-ball movement makes a run beyond the ball on the far side. The rest of the side is still a formation block for that action, not a fresh decision on every tick.

2. **Quiet passes are summarised.** A spell stores a handful of actions, not every square pass in a real move. The timeline is much more varied than a shot list. It is not a 90-minute trace of twenty-two bodies.

3. **Scheduled incidents.** Fouls, yellow cards, and straight reds now come from the challenge inside the spell. A second yellow in that challenge is still a red. Kickoff no longer pre-counts a separate card or foul list. Injuries, fatigue notes, and tactical swings are still placed on the clock before the ball is played.

4. **Set-piece routines.** A wide restart is crossed and a central one is struck when the taker can finish. The taker is the best crosser, and an in-match penalty is taken by the best penalty taker. There is still no short-corner routine.

5. **Picture and assets.** The baked four-frame atlas and the generated ball are still the picture. The Kenney CC0 sports pack is a legal candidate and is not wired in. See `GTEX_GAME_ASSET_MANIFEST.md`.

6. **Flutter event widgets.** The match centre now keeps dribble, cross, clearance, corner, and offside as their own types. An interception is shown as a tackle. Shots on target, misses, and woodwork stay shots, and goalkeeper saves stay saves.

7. **Browser playthrough.** The headless engine and the match-engine tests have been run. A logged-in club session in the browser has not.

8. **Goal volume (resolved).** Forty default matches in `gtex_match_lab.py` now average 2.40 goals, 8.80 shots, and 23.45 completed passes, with 1 goalless game and 40 unique scripts.
