# Commentary engine

Commentary is a reading of a `MatchEvent`. It is not allowed to add a goal, a save, or a shot that the event does not contain.

## Where the sentence comes from

`backend/app/match_engine/commentary/phrasebook.py` narrates chain events: completed passes, switches, through balls, recycles, dribbles, crosses, tackles, interceptions, heavy touches, clearances, corners, fouls, and offsides. The pool depends on the action, the outcome, and the phase. The sentence index is a hash of the event id plus the zone and the detail, so two passes in the same match do not have to share a line, and the choice is stable on replay.

A chasing side after minute 75, or a side protecting a lead, sometimes gets one extra clause. That clause is taken from `manager_state` on the event.

Shots, saves, and goals still go through `MatchCommentaryTimelineGenerator._attack_call`. Goal lines still name the scorer and the score. A pass is described only when `decision_action` is a pass. A second save by the same goalkeeper, or a repeat miss by the same player, can add a memory clause taken from earlier events in the same result.

`LiveCommentaryEngine` uses the same phrasebook when the event carries `chain_action`. If no chain fields are present it keeps the older rule line. The remote language-model path is unchanged and stays off unless a client is configured. It is not asked to invent the result.

## What the clients show

The stored field is `commentary` on the timeline view. React's log and highlight caption now read that field. Flutter's match-centre parser now copies it into the description. Unknown Flutter event types still display as a pass widget, but the sentence is the backend sentence.
