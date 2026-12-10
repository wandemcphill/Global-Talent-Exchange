from __future__ import annotations

from app.config.competition_constants import (
    MATCH_PRESENTATION_MAX_MINUTES,
)
from app.match_engine.schemas import MatchEventTimelineView, MatchEventView, MatchPlayerReferenceView
from app.match_engine.commentary.phrasebook import narrate_chain_fields
from app.match_engine.simulation.models import MatchEventType, SimulationResult
from app.match_engine.simulation.offside_var import (
    resolve_assigned_broadcast_duration,
    resolve_match_broadcast_category,
)


class MatchCommentaryTimelineGenerator:
    def build(self, result: SimulationResult) -> MatchEventTimelineView:
        presentation_duration_seconds = self._resolve_presentation_duration(result)
        presentation_seconds = self._resolve_presentation_seconds(result, presentation_duration_seconds)
        events = [
            MatchEventView(
                event_id=event.event_id,
                sequence=event.sequence,
                event_type=event.event_type,
                minute=event.minute,
                added_time=event.added_time,
                presentation_second=presentation_seconds[index],
                clock_label=self._clock_label(event.event_type, event.minute, event.added_time, event.metadata),
                team_id=event.team_id,
                team_name=event.team_name,
                primary_player=(
                    MatchPlayerReferenceView(player_id=event.primary_player_id, player_name=event.primary_player_name)
                    if event.primary_player_id is not None and event.primary_player_name is not None
                    else None
                ),
                secondary_player=(
                    MatchPlayerReferenceView(
                        player_id=event.secondary_player_id, player_name=event.secondary_player_name
                    )
                    if event.secondary_player_id is not None and event.secondary_player_name is not None
                    else None
                ),
                home_score=event.home_score,
                away_score=event.away_score,
                commentary=self._commentary_for_event(event, result),
                analyst_commentary=self._analyst_commentary_for_event(event, result),
                metadata=event.metadata,
            )
            for index, event in enumerate(result.events)
        ]
        return MatchEventTimelineView(
            match_id=result.match_id,
            status=result.status,
            presentation_duration_seconds=presentation_duration_seconds,
            events=events,
        )

    def _resolve_presentation_duration(self, result: SimulationResult) -> int:
        kickoff_meta = dict(result.events[0].metadata) if result.events else {}
        competition_type = getattr(
            getattr(result, "competition_type", None), "value", getattr(result, "competition_type", None)
        )
        category = resolve_match_broadcast_category(
            is_final=bool(getattr(result, "is_final", False)),
            stage=getattr(result, "stage", None),
            competition_type=str(competition_type) if competition_type is not None else None,
            approved_shorter_presentation=bool(kickoff_meta.get("approved_shorter_presentation", False)),
            metadata=kickoff_meta,
        )
        high_impact_events = sum(
            event.event_type
            in {
                MatchEventType.GOAL,
                MatchEventType.RED_CARD,
                MatchEventType.INJURY,
                MatchEventType.PENALTY_GOAL,
                MatchEventType.PENALTY_MISS,
                MatchEventType.PENALTY_SCORED,
                MatchEventType.PENALTY_MISSED,
                MatchEventType.PENALTY_AWARDED,
                MatchEventType.DOUBLE_SAVE,
                MatchEventType.GOALKEEPER_SAVE,
                MatchEventType.WOODWORK,
                MatchEventType.OFFSIDE,
                MatchEventType.TACTICAL_SWING,
                MatchEventType.TACTICAL_CHANGE,
                MatchEventType.SUBSTITUTION_IMPACT,
                MatchEventType.MISSED_BIG_CHANCE,
            }
            for event in result.events
        )
        var_review_count = sum(
            1
            for event in result.events
            if isinstance(event.metadata, dict)
            and isinstance(event.metadata.get("var_review"), dict)
            and bool(event.metadata["var_review"].get("formal_review_initiated"))
        )
        return resolve_assigned_broadcast_duration(
            category,
            event_count=len(result.events),
            high_impact_count=high_impact_events,
            var_review_count=var_review_count,
        )

    def _resolve_presentation_seconds(self, result: SimulationResult, duration: int) -> list[int]:
        events = list(result.events)
        if not events:
            return []
        if len(events) == 1:
            return [0]

        last_clock = max(event.minute + (event.added_time / 10.0) for event in events)
        minimum_gap = 5 if duration > MATCH_PRESENTATION_MAX_MINUTES * 60 else 6
        seconds = [0]
        for event in events[1:-1]:
            raw_second = round(
                ((event.minute + (event.added_time / 10.0)) / max(1.0, last_clock)) * (duration - minimum_gap)
            )
            seconds.append(max(raw_second, seconds[-1] + minimum_gap))
        seconds.append(duration)

        if max(seconds[:-1], default=0) >= duration or any(
            previous >= current for previous, current in zip(seconds, seconds[1:])
        ):
            scale = duration / max(seconds)
            rescaled = [0]
            for index, second in enumerate(seconds[1:-1], start=1):
                remaining_slots = len(seconds) - index - 1
                minimum_second = rescaled[-1] + 1
                maximum_second = duration - remaining_slots
                rescaled.append(min(max(round(second * scale), minimum_second), maximum_second))
            rescaled.append(duration)
            seconds = rescaled
        return seconds

    def _clock_label(
        self,
        event_type: MatchEventType,
        minute: int,
        added_time: int,
        metadata: dict[str, str | int | float | bool | None],
    ) -> str:
        if event_type in {MatchEventType.PENALTY_GOAL, MatchEventType.PENALTY_MISS}:
            return f"P{int(metadata['shootout_round'])}"
        if added_time:
            return f"{minute}+{added_time}'"
        return f"{minute}'"

    def _commentary_for_event(self, event, result: SimulationResult) -> str:
        chain_line = self._chain_commentary(event, result)
        if chain_line is not None:
            return chain_line
        family_phrase = self._family_phrase(event.metadata.get("chance_family"))
        if event.event_type is MatchEventType.KICKOFF:
            return f"{result.home_team_name} and {result.away_team_name} are underway."
        if event.event_type is MatchEventType.HALFTIME:
            return f"Halftime: {result.home_team_name} {event.home_score}-{event.away_score} {result.away_team_name}."
        if event.event_type is MatchEventType.FULLTIME:
            if event.metadata.get("goes_to_penalties"):
                return (
                    f"Fulltime: {result.home_team_name} {event.home_score}-{event.away_score} {result.away_team_name}. "
                    "No extra time here, this goes straight to penalties."
                )
            return f"Fulltime: {result.home_team_name} {event.home_score}-{event.away_score} {result.away_team_name}."
        if event.event_type is MatchEventType.POSSESSION_SWING:
            return self._open_play_line(event, "possession")
        if event.event_type is MatchEventType.COUNTER_ATTACK:
            return self._open_play_line(event, "counter")
        if event.event_type is MatchEventType.DANGEROUS_ATTACK:
            return self._open_play_line(event, "attack")
        if event.event_type is MatchEventType.SET_PIECE_CHANCE:
            return self._open_play_line(event, "set_piece")
        if event.event_type is MatchEventType.DEFENSIVE_ERROR:
            return self._open_play_line(event, "error")
        if event.event_type is MatchEventType.SHOT:
            return self._attack_call(event, result, outcome="shot", family_phrase=family_phrase)
        if event.event_type is MatchEventType.SHOT_ON_TARGET:
            return self._attack_call(event, result, outcome="on_target", family_phrase=family_phrase)
        if event.event_type is MatchEventType.FOUL:
            if event.metadata.get("reviewable") and event.metadata.get("review_decision") == "disallowed":
                return (
                    f"VAR overturns the foul call against {event.team_name}; "
                    f"{event.primary_player_name} gets away with it."
                )
            if event.metadata.get("reviewable"):
                return (
                    f"{event.primary_player_name} brings the move down for {event.team_name}, "
                    "and VAR confirms the foul."
                )
            return f"{event.primary_player_name} halts the move with a foul for {event.team_name}."
        if event.event_type is MatchEventType.OFFSIDE:
            return f"The flag goes up against {event.team_name} as the move is caught offside."
        if event.event_type is MatchEventType.MISSED_CHANCE:
            return self._attack_call(event, result, outcome="miss", family_phrase=family_phrase)
        if event.event_type is MatchEventType.MISSED_BIG_CHANCE:
            return self._attack_call(event, result, outcome="big_miss", family_phrase=family_phrase)
        if event.event_type is MatchEventType.SAVE:
            return self._attack_call(event, result, outcome="save", family_phrase=family_phrase)
        if event.event_type is MatchEventType.GOALKEEPER_SAVE:
            return self._attack_call(event, result, outcome="save", family_phrase=family_phrase)
        if event.event_type is MatchEventType.DOUBLE_SAVE:
            return self._attack_call(event, result, outcome="double_save", family_phrase=family_phrase)
        if event.event_type is MatchEventType.WOODWORK:
            return self._attack_call(event, result, outcome="woodwork", family_phrase=family_phrase)
        if event.event_type is MatchEventType.GOAL:
            if event.metadata.get("reviewable") and event.metadata.get("review_decision") == "disallowed":
                return (
                    f"Goal initially given for {event.team_name}, but VAR rules it out "
                    f"after reviewing {event.metadata.get('review_reason', 'the phase')}."
                )
            if event.metadata.get("reviewable") and event.metadata.get("review_decision") == "confirmed":
                return (
                    f"Goal for {event.team_name}. VAR checks the phase and confirms "
                    f"{event.primary_player_name}'s finish. The score is {event.home_score}-{event.away_score}."
                )
            return self._attack_call(event, result, outcome="goal", family_phrase=family_phrase)
        if event.event_type is MatchEventType.YELLOW_CARD:
            return f"{event.primary_player_name} goes into the book for {event.team_name}."
        if event.event_type is MatchEventType.TACTICAL_FOUL:
            return f"{event.primary_player_name} clips the break for {event.team_name}."
        if event.event_type is MatchEventType.RED_CARD:
            return f"{event.primary_player_name} is sent off. {event.team_name} drop into {event.metadata.get('fallback_formation')}."
        if event.event_type is MatchEventType.INJURY:
            return f"{event.primary_player_name} pulls up injured for {event.team_name}."
        if event.event_type is MatchEventType.FATIGUE_EVENT:
            return f"{event.primary_player_name} shows signs of fatigue for {event.team_name}."
        if event.event_type is MatchEventType.SUBSTITUTION:
            reason = event.metadata.get("reason")
            reason_text = f" ({str(reason).replace('_', ' ')})" if reason else ""
            return f"{event.primary_player_name} replaces {event.secondary_player_name} for {event.team_name}{reason_text}."
        if event.event_type is MatchEventType.SUBSTITUTION_IMPACT:
            return f"The change sparks a lift for {event.team_name}."
        if event.event_type is MatchEventType.TACTICAL_SWING:
            source = event.metadata.get("tactical_source")
            source_text = f" via {str(source).replace('_', ' ')}" if source else ""
            return f"{event.team_name} tilt the tactical battle{source_text}."
        if event.event_type is MatchEventType.TACTICAL_CHANGE:
            return f"{event.team_name} adjust their tactical plan on the fly."
        if event.event_type is MatchEventType.PENALTY_AWARDED:
            return f"Penalty awarded to {event.team_name}."
        if event.event_type is MatchEventType.PENALTY_SCORED:
            crowd = self._crowd_suffix(event, result, kind="goal")
            suffix = f" {crowd}" if crowd else ""
            return f"{event.primary_player_name} scores the penalty for {event.team_name}.{suffix}".strip()
        if event.event_type is MatchEventType.PENALTY_MISSED:
            if event.secondary_player_name is not None:
                return f"{event.primary_player_name} sees the penalty saved by {event.secondary_player_name}."
            return f"{event.primary_player_name} misses the penalty for {event.team_name}."
        if event.event_type is MatchEventType.PENALTY_GOAL:
            return f"{event.primary_player_name} scores in the shootout for {event.team_name}."
        if event.event_type is MatchEventType.PENALTY_MISS:
            if event.secondary_player_name is not None:
                return f"{event.primary_player_name} is denied in the shootout by {event.secondary_player_name}."
            return f"{event.primary_player_name} misses in the shootout for {event.team_name}."
        return f"{event.team_name or 'Match'} event."

    def _analyst_commentary_for_event(self, event, result: SimulationResult) -> str:
        if event.event_type is MatchEventType.KICKOFF:
            return "The opening shape will matter here, especially in the central spaces."
        if event.event_type is MatchEventType.HALFTIME:
            return "The first-half patterns are clear now, and the next tactical switch will be decisive."
        if event.event_type is MatchEventType.FULLTIME:
            return "The result reflected who managed the key moments with more control."
        if event.event_type in {MatchEventType.GOAL, MatchEventType.PENALTY_SCORED, MatchEventType.PENALTY_GOAL}:
            return (
                f"{event.team_name} attacked the moment decisively, and that is often what separates the better side."
            )
        if event.event_type in {MatchEventType.RED_CARD, MatchEventType.YELLOW_CARD, MatchEventType.TACTICAL_FOUL}:
            return "Discipline is now shaping the match as much as quality on the ball."
        if event.event_type in {
            MatchEventType.TACTICAL_CHANGE,
            MatchEventType.TACTICAL_SWING,
            MatchEventType.SUBSTITUTION_IMPACT,
        }:
            return "That phase tells you the coaches are trying to alter the rhythm rather than simply react to it."
        if event.event_type in {MatchEventType.MISSED_BIG_CHANCE, MatchEventType.WOODWORK, MatchEventType.DOUBLE_SAVE}:
            return "Those are the margins that swing momentum and fan pressure very quickly."
        if event.event_type is MatchEventType.INJURY:
            return "That injury forces a structural decision, not just a personnel change."
        if event.event_type in {
            MatchEventType.POSSESSION_SWING,
            MatchEventType.DANGEROUS_ATTACK,
            MatchEventType.COUNTER_ATTACK,
        }:
            route = self._route_phrase(event)
            if route:
                return f"The move comes {route}, and the defending line has to travel with the ball."
            return "The block is shifting with the ball, and the defending line has to travel with it."
        return "The detail of the phase matters here: shape, pressure, and the pass before the shot are deciding it."

    def _variant(self, event, count: int) -> int:
        token = f"{event.event_id}:{event.minute}:{event.event_type.value}".encode("utf-8")
        return sum(token) % max(1, count)

    def _route_phrase(self, event) -> str:
        return {
            "transition": "in transition",
            "central_combine": "through the middle",
            "wide_overlap": "down the overlap",
            "set_piece": "from the set piece",
            "press_break": "through the press",
        }.get(str(event.metadata.get("possession_route") or ""), "")

    def _attacker_name(self, event) -> str:
        if event.event_type in {
            MatchEventType.SAVE,
            MatchEventType.GOALKEEPER_SAVE,
            MatchEventType.DOUBLE_SAVE,
        }:
            return event.secondary_player_name or event.metadata.get("decision_actor_name") or "the shot"
        return event.primary_player_name or event.team_name or "The attacker"

    def _build_clause(self, event) -> str:
        route = self._route_phrase(event)
        action = str(event.metadata.get("decision_action") or "")
        attacker = self._attacker_name(event)
        creator = event.metadata.get("creator_player_name") or event.secondary_player_name
        team = event.team_name or "The side"
        where = f" {route}" if route else ""
        if event.event_type in {
            MatchEventType.SAVE,
            MatchEventType.GOALKEEPER_SAVE,
            MatchEventType.DOUBLE_SAVE,
        }:
            creator = event.metadata.get("creator_player_name")
        if action == "pass" and creator and creator != attacker:
            return f"{creator} finds {attacker}{where}"
        if action == "dribble":
            return f"{attacker} carries it{where}"
        if action == "run_into_space":
            if creator and creator != attacker:
                return f"{creator} sends {attacker} in behind{where}"
            return f"{attacker} runs in behind{where}"
        if route:
            return f"{team} come {route}"
        return ""

    def _finish_detail(self, event, family_phrase: str) -> str:
        route = str(event.metadata.get("possession_route") or "")
        if family_phrase == "on the counter" and route == "transition":
            return ""
        if family_phrase == "from a set piece" and route == "set_piece":
            return ""
        body = str(event.metadata.get("shot_body_part") or "")
        if body == "header" and "header" not in family_phrase and "post" not in family_phrase:
            return f" with a header{f' {family_phrase}' if family_phrase else ''}"
        if body == "volley":
            return f" on the volley{f' {family_phrase}' if family_phrase else ''}"
        return f" {family_phrase}" if family_phrase else ""

    def _open_play_line(self, event, kind: str) -> str:
        team = event.team_name or "The side"
        route = self._route_phrase(event)
        if kind == "possession":
            if route:
                return f"{team} take the ball and move it {route}. The other side drops into a line."
            return f"{team} take the ball and walk it through the lines."
        if kind == "counter":
            return f"{team} break before the defensive line can step out."
        if kind == "attack":
            if route:
                options = (
                    f"{team} step up and work the ball {route}, into the final third.",
                    f"{team} move it {route} and the move reaches the final third.",
                    f"The ball travels {route} as {team} arrive in the final third.",
                )
                return options[self._variant(event, len(options))]
            options = (
                f"{team} step the block up and work the ball into the final third.",
                f"{team} work the ball into the final third.",
                f"The move reaches the final third for {team}.",
            )
            return options[self._variant(event, len(options))]
        if kind == "set_piece":
            return f"{team} have a set piece, and the box fills."
        return f"The line is split, and {team} are in."

    def _attack_call(self, event, result: SimulationResult, *, outcome: str, family_phrase: str) -> str:
        attacker = self._attacker_name(event)
        team = event.team_name or "the side"
        detail = self._finish_detail(event, family_phrase)
        build = self._build_clause(event)
        score = f"{event.home_score}-{event.away_score}"
        if outcome == "goal":
            finishes = (
                f"{attacker} finishes{detail}",
                f"{attacker} finds the net{detail}",
                f"{attacker} puts it away{detail}",
                f"{attacker} beats the goalkeeper{detail}",
                f"{attacker} converts{detail}",
                f"{attacker} strokes it in{detail}",
            )
            finish = finishes[self._variant(event, len(finishes))]
            lead = f"{build}, and {finish}" if build else finish[:1].upper() + finish[1:]
            crowd = self._crowd_suffix(event, result, kind="goal")
            stadium = f" {crowd}" if crowd else ""
            return f"Goal for {team}. {lead}. The score is {score}.{stadium}".strip()
        if outcome == "shot":
            action = f"{attacker} shoots{detail}"
        elif outcome == "on_target":
            action = f"{attacker} forces the keeper into a save{detail}"
        elif outcome == "miss":
            action = f"{attacker} drags the chance wide{detail}"
        elif outcome == "big_miss":
            action = f"{attacker} spurns a huge chance{detail}"
        elif outcome == "double_save":
            action = f"{event.primary_player_name} makes a double save to deny {attacker}{detail}"
        elif outcome == "save":
            action = f"{event.primary_player_name} keeps out {attacker}{detail}"
        else:
            action = f"{attacker} rattles the woodwork{detail}"
        sentence = f"{build}. {action[:1].upper() + action[1:]}." if build else f"{action[:1].upper() + action[1:]}."
        if outcome in {"shot", "on_target", "miss", "big_miss", "woodwork"}:
            sentence = f"{sentence[:-1]} for {team}."
        if outcome == "big_miss":
            crowd = self._crowd_suffix(event, result, kind="chance")
            if crowd:
                sentence = f"{sentence} {crowd}"
        memory = self._memory_clause(event, result)
        if memory:
            sentence = f"{sentence.rstrip('.')} . {memory}".replace(" . ", ". ")
        return sentence.strip()

    def _chain_commentary(self, event, result: SimulationResult) -> str | None:
        chain_types = {
            MatchEventType.PASS,
            MatchEventType.DRIBBLE,
            MatchEventType.CROSS,
            MatchEventType.TACKLE,
            MatchEventType.INTERCEPTION,
            MatchEventType.CLEARANCE,
            MatchEventType.CORNER,
        }
        chained_foul = event.event_type in {MatchEventType.FOUL, MatchEventType.OFFSIDE} and bool(
            event.metadata.get("chain_action")
        )
        if event.event_type not in chain_types and not chained_foul:
            return None
        meta = dict(event.metadata)
        meta.setdefault("minute", event.minute)
        line = narrate_chain_fields(
            event_type=event.event_type.value,
            team_name=event.team_name,
            primary=event.primary_player_name,
            secondary=event.secondary_player_name,
            metadata=meta,
            variant_key=f"{event.event_id}:{event.sequence}",
        )
        if line is None:
            return None
        memory = self._memory_clause(event, result)
        if memory and memory not in line:
            return f"{line.rstrip('.')}. {memory}"
        return line

    def _memory_clause(self, event, result: SimulationResult) -> str:
        state = str(event.metadata.get("manager_state") or "")
        if state == "chasing" and event.minute >= 75 and self._variant(event, 4) == 0:
            return f"{event.team_name} are chasing the game."
        if state == "protecting" and event.minute >= 75 and self._variant(event, 4) == 0:
            return f"{event.team_name} are looking after the lead."
        prior = getattr(result, "events", None) or []
        if event.event_type in {
            MatchEventType.SAVE,
            MatchEventType.GOALKEEPER_SAVE,
            MatchEventType.DOUBLE_SAVE,
        }:
            earlier = sum(
                1
                for item in prior
                if getattr(item, "sequence", 0) < event.sequence
                and getattr(item, "event_type", None)
                in {MatchEventType.SAVE, MatchEventType.GOALKEEPER_SAVE, MatchEventType.DOUBLE_SAVE}
                and getattr(item, "primary_player_id", None) == event.primary_player_id
            )
            if earlier >= 2 and event.primary_player_name:
                return f"{event.primary_player_name} has been busy in this match."
        if event.event_type in {MatchEventType.MISSED_CHANCE, MatchEventType.MISSED_BIG_CHANCE}:
            earlier = sum(
                1
                for item in prior
                if getattr(item, "sequence", 0) < event.sequence
                and getattr(item, "event_type", None) in {MatchEventType.MISSED_CHANCE, MatchEventType.MISSED_BIG_CHANCE}
                and getattr(item, "primary_player_id", None) == event.primary_player_id
            )
            if earlier >= 2 and event.primary_player_name:
                return f"{event.primary_player_name} has already missed chances in this match."
        return ""

    def _family_phrase(self, value: object | None) -> str:
        if value is None:
            return ""
        key = str(value)
        return {
            "counterattack": "on the counter",
            "through_ball_one_on_one": "through on goal",
            "cutback": "from a cutback",
            "set_piece_header": "from a set piece",
            "penalty_box_scramble": "in the scramble",
            "long_range_effort": "from range",
            "near_post_finish": "at the near post",
            "back_post_header": "at the back post",
            "late_siege": "under late pressure",
            "defensive_error": "after a defensive error",
        }.get(key, "in a key moment")

    def _crowd_suffix(self, event, result: SimulationResult, *, kind: str) -> str:
        home_noise = float(event.metadata.get("crowd_home", 0.5) or 0.5)
        away_noise = float(event.metadata.get("crowd_away", 0.5) or 0.5)
        if kind == "goal":
            if event.team_id == result.home_team_id and home_noise >= 0.66:
                return "The stadium erupts."
            if event.team_id == result.away_team_id and home_noise >= 0.64:
                return "That silences the ground."
            if event.team_id == result.away_team_id and away_noise >= 0.56:
                return "The away end answers back."
        if kind == "chance" and str(event.metadata.get("crowd_profile") or "") in {"charged", "fever_pitch"}:
            return "You can hear the gasp around the ground."
        return ""
