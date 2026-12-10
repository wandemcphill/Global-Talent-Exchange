# Player decisions and tactics

Decisions are made in `action_weights` and `PossessionChainEngine._resolve`.

The carrier is chosen by zone and role. A centre-back is more likely to have the ball in his own third. A forward is more likely to have it in the box. The receiver is chosen by the depth the pass is aimed at and by off-ball movement. A defender is chosen by defensive value and the role's recovery rating.

## What changes the choice

Weights, not a single winner:

- Finishing and shot-volume role raise the shot weight in the box. A poor finisher still has a shot weight. It is lower.
- Creativity, chance creation, and a high opponent line raise the through ball.
- Width, a wide role, and a ball on the flank raise the cross.
- Pressing raises pressure. Pressure in the team's own third makes a centre-back more likely to clear than to shoot.
- High tempo and an attacking mentality raise directness. Directness raises the shot weight.
- From minute 74, a team that is behind chases (more direct). A team that is ahead protects the lead (more recycling).
- Technique, decisions, and composure raise the chance a pass or dribble succeeds. They do not make it certain. A heavy touch under pressure is a separate miscontrol.

`PlayerDecisionAI.decide_attacking_action` now samples among scored actions instead of always taking the top score. The live spell does not call it. The shot event still stores a decision trace so older clients can read `decision_action`.

## Tactics that are read

Tempo, width, defensive line, pressing, and mentality are already collapsed by `TacticalEngine` into midfield control, press intensity, line height, width, and game-state aggression. The spell reads those numbers. Formation remains on the event for the picture. Individual instruction maps and set-piece emphasis are still not a separate per-player order inside the spell.

## Managers

There is no second tactics model. A trailing side after 74 minutes becomes more direct. A leading side recycles. A side that is much weaker gets a higher conversion on the chances it does create (`upset_term`), which is why a 90-rated side still loses occasionally. Cards, injuries, and the existing tactical-change items still rebuild the rest of the schedule.
