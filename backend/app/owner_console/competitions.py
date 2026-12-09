from __future__ import annotations

import logging
import secrets
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.owner_console import engine, ledger
from app.owner_console.models import (
    OwnerClubState,
    OwnerCompetition,
    OwnerCompetitionEntry,
    OwnerMatch,
    OwnerSponsorDeal,
)
from app.owner_console.engine import club_strength

logger = logging.getLogger(__name__)


from app.owner_console.service import (
    OwnerError,
    get_state,
    now,
    open_high_flags,
    player_dict,
    raise_flag,
    require_state,
    squad,
)

SEED = (
    {
        "name": "GTEX Lagos Launch Cup",
        "format": "league",
        "tier": "Launch",
        "entry_fee": 0,
        "sponsored_pool": 20000,
        "max_clubs": 6,
        "description": "The flagship launch league. Six clubs, double prestige, platform-funded prize pool.",
    },
    {
        "name": "Naija Rising Stars League",
        "format": "league",
        "tier": "Development",
        "entry_fee": 0,
        "sponsored_pool": 5000,
        "max_clubs": 6,
        "description": "Free entry. Built for new owners and academy minutes.",
    },
    {
        "name": "Weekend Knockout Shield",
        "format": "knockout",
        "tier": "Cup",
        "entry_fee": 0,
        "sponsored_pool": 15000,
        "max_clubs": 8,
        "description": "Eight-club single-elimination cup. Same-owner clubs are auto-routed apart.",
    },
)
PRIZE_SPLIT = (Decimal("0.5"), Decimal("0.3"), Decimal("0.2"))


def prize_amounts(pot, places: int) -> list[Decimal]:
    """Split a prize pot without paying out more than it holds.

    Each share is rounded to cents. Rounding up on every place can exceed the
    pot, and the ledger will still post those credits. Later places are reduced
    so the cents paid stay inside the escrowed balance.
    """

    remaining = ledger.D(pot)
    if remaining <= 0 or places <= 0:
        return []
    shares = PRIZE_SPLIT[:places]
    amounts: list[Decimal] = []
    for share in shares:
        amount = min(ledger.D(pot * share), remaining)
        remaining = ledger.D(remaining - amount)
        amounts.append(amount)
    return amounts


def comp_account(competition_id: str) -> str:
    return f"competition:{competition_id}"


SEED_NAMES = frozenset(spec["name"] for spec in SEED)


def ensure_seed(session: Session) -> None:
    """Retire the three sample competitions.

    They were platform samples, not competitions created by a club owner.
    Listing or opening the owner console closes any copy that is still open.
    """
    rows = session.scalars(
        select(OwnerCompetition).where(
            OwnerCompetition.name.in_(tuple(SEED_NAMES)),
            OwnerCompetition.host_type == "gtex",
            OwnerCompetition.status.in_(("open", "running")),
        )
    ).all()
    for row in rows:
        row.status = "cancelled"
    if rows:
        session.flush()


def entries(session: Session, competition_id: str) -> list[OwnerCompetitionEntry]:
    return list(
        session.scalars(
            select(OwnerCompetitionEntry)
            .where(OwnerCompetitionEntry.competition_id == competition_id)
            .order_by(OwnerCompetitionEntry.created_at.asc())
        ).all()
    )


def comp_dict(session: Session, comp: OwnerCompetition, user_id: str | None = None) -> dict[str, Any]:
    rows = entries(session, comp.id)
    mine = [e.club_id for e in rows if user_id and e.owner_user_id == user_id]
    data = {
        "id": comp.id,
        "name": comp.name,
        "host_type": comp.host_type,
        "format": comp.format,
        "tier": comp.tier,
        "entry_fee": str(comp.entry_fee),
        "prize_pool": str(ledger.balance(session, comp_account(comp.id), ledger.GTEX)),
        "platform_fee_bps": comp.platform_fee_bps,
        "max_clubs": comp.max_clubs,
        "entrants": len(rows),
        "allow_same_owner": comp.allow_same_owner,
        "prize_sensitive": comp.prize_sensitive,
        "status": comp.status,
        "current_round": comp.current_round,
        "total_rounds": comp.total_rounds,
        "description": comp.description,
        "invite_code": comp.invite_code if user_id and comp.host_user_id == user_id else None,
        "is_host": bool(user_id and comp.host_user_id == user_id),
        "my_club_ids": mine,
    }
    if comp.host_type == "gtex":
        mapping = _active_owner_competition_mapping(session, comp.id)
        if mapping is None:
            data["execution_model"] = "owner_simulator"
            data["canonical_lifecycle_status"] = "unmapped"
            data["history_read_only"] = comp.status in {"finished", "cancelled"}
            data["standings_source"] = "owner_simulator"
            data["entry_fee"] = "0"
            data["prize_funded_by"] = "gtex"
            declared = Decimal(comp.sponsored_pool or 0)
            funded = Decimal(str(data.get("prize_pool") or 0))
            data["prize_pool"] = str(max(declared, funded))
        else:
            data["execution_model"] = "canonical"
            data["canonical_lifecycle_status"] = "active"
            data["history_read_only"] = False
            data["standings_source"] = "canonical"
            from app.common.enums.competition_status import CompetitionStatus
            from app.models.competition import UserCompetition
            from app.models.competition_match import CompetitionMatch
            from app.models.competition_participant import CompetitionParticipant
            from app.models.competition_reward_pool import CompetitionRewardPool

            canonical = session.get(UserCompetition, mapping.canonical_competition_id)
            if canonical is None:
                data["canonical_lifecycle_status"] = "missing"
                data["canonical_status"] = "missing"
            else:
                canonical_status = str(canonical.status)
                data["canonical_competition_id"] = canonical.id
                data["canonical_status"] = canonical_status
                data["canonical_currency"] = canonical.currency
                data["canonical_format"] = canonical.format

                # Translate lifecycle state only for the existing owner-console UI
                # contract; all displayed result/standings data remains canonical.
                if canonical_status in {
                    CompetitionStatus.DRAFT.value,
                    CompetitionStatus.OPEN.value,
                    CompetitionStatus.OPEN_FOR_JOIN.value,
                    CompetitionStatus.PUBLISHED.value,
                    CompetitionStatus.SEEDED.value,
                    CompetitionStatus.FILLED.value,
                    CompetitionStatus.LOCKED.value,
                }:
                    data["status"] = "open"
                elif canonical_status in {CompetitionStatus.LIVE.value, CompetitionStatus.IN_PROGRESS.value}:
                    data["status"] = "running"
                elif canonical_status in {
                    CompetitionStatus.COMPLETED.value,
                    CompetitionStatus.SETTLED.value,
                    CompetitionStatus.CANCELLED.value,
                    CompetitionStatus.REFUNDED.value,
                    CompetitionStatus.DISPUTED.value,
                }:
                    data["status"] = "finished"

                canonical_participants = list(
                    session.scalars(
                        select(CompetitionParticipant).where(CompetitionParticipant.competition_id == canonical.id)
                    ).all()
                )
                canonical_club_ids = {participant.club_id for participant in canonical_participants}
                data["entrants"] = len(canonical_participants)
                data["my_club_ids"] = [
                    entry.club_id
                    for entry in rows
                    if user_id and entry.owner_user_id == user_id and entry.club_id in canonical_club_ids
                ]
                canonical_matches = list(
                    session.scalars(
                        select(CompetitionMatch).where(CompetitionMatch.competition_id == canonical.id)
                    ).all()
                )
                current_rounds = [
                    match.round_number for match in canonical_matches if match.status in {"scheduled", "in_progress"}
                ]
                data["current_round"] = (
                    min(current_rounds)
                    if current_rounds
                    else max((match.round_number for match in canonical_matches), default=0)
                )
                data["total_rounds"] = max((match.round_number for match in canonical_matches), default=0)
                data["entry_fee"] = "0"
                pools = list(
                    session.scalars(
                        select(CompetitionRewardPool).where(CompetitionRewardPool.competition_id == canonical.id)
                    ).all()
                )
                prize_minor = (
                    sum(max(int(pool.amount_minor or 0), 0) for pool in pools)
                    if pools
                    else max(int(canonical.net_prize_pool_minor or 0), 0)
                )
                data["prize_pool"] = str(Decimal(prize_minor) / Decimal("10000"))
    else:
        data["execution_model"] = "user_hosted_legacy"
        data["canonical_lifecycle_status"] = "not_applicable"
        data["entry_fee"] = "0"
        declared = Decimal(comp.sponsored_pool or 0)
        funded = Decimal(str(data.get("prize_pool") or 0))
        data["prize_pool"] = str(funded)
        data["prize_declared"] = str(declared)
        data["prize_funded_by"] = "host" if funded > 0 else "unfunded"
        data["contribution"] = "0"
        data["allow_same_owner"] = False
    return data


def standings(session: Session, comp: OwnerCompetition) -> list[dict[str, Any]]:
    rows = entries(session, comp.id)
    rows.sort(key=lambda e: (e.final_position or 99, -e.points, -(e.goals_for - e.goals_against), -e.goals_for))
    return [
        {
            "club_id": e.club_id,
            "club_name": e.club_name,
            "is_ai": e.is_ai,
            "owner_user_id": e.owner_user_id,
            "played": e.played,
            "won": e.won,
            "drawn": e.drawn,
            "lost": e.lost,
            "gf": e.goals_for,
            "ga": e.goals_against,
            "points": e.points,
            "eliminated": e.eliminated,
            "final_position": e.final_position,
        }
        for e in rows
    ]


def match_dict(m: OwnerMatch, full: bool = False) -> dict[str, Any]:
    narrative = dict(m.narrative_json or {})
    persisted_tv = narrative.get("tv_revenue")
    if persisted_tv is None:
        persisted_tv = narrative.get("tv_revenue_gtex")
    if persisted_tv is None:
        persisted_tv = narrative.get("home_tv_revenue_gtex")
    if persisted_tv is None:
        persisted_tv = narrative.get("away_tv_revenue_gtex")
    tv_revenue_val = int(persisted_tv) if persisted_tv is not None else None
    data = {
        "id": m.id,
        "competition_id": m.competition_id,
        "round": m.round_number,
        "home_club_id": m.home_club_id,
        "away_club_id": m.away_club_id,
        "home_name": m.home_name,
        "away_name": m.away_name,
        "status": m.status,
        "home_goals": m.home_goals,
        "away_goals": m.away_goals,
        "attendance": narrative.get("attendance"),
        "stadium_capacity": narrative.get("stadium_capacity"),
        "capacity_utilization_pct": narrative.get("capacity_utilization_pct"),
        "gate_receipts_gtex": narrative.get("gate_receipts_gtex"),
        "tv_revenue": tv_revenue_val,
        "tv_revenue_gtex": tv_revenue_val,
        "played_at": m.played_at.isoformat() if m.played_at else None,
    }
    if full:
        data["events"] = m.events_json
        data["narrative"] = m.narrative_json
        is_simulated = m.status == "played" or bool(narrative.get("is_simulated"))
        data["is_simulated"] = is_simulated
        if is_simulated:
            from app.match_engine.services.match_report import build_simulated_match_report_from_payload

            report = build_simulated_match_report_from_payload(
                match_id=m.id,
                home_team_id=m.home_club_id,
                away_team_id=m.away_club_id,
                home_team_name=m.home_name,
                away_team_name=m.away_name,
                home_score=int(m.home_goals or 0),
                away_score=int(m.away_goals or 0),
                events=list(m.events_json or []),
                narrative=narrative,
            )
            data["match_report"] = report
            data["stats"] = report.get("stats")
            data["goals"] = report.get("goals")
            data["cards"] = report.get("cards")
            data["player_stats"] = report.get("player_stats")
            data["motm"] = report.get("motm")
    return data


def _active_owner_competition_mapping(session: Session, legacy_competition_id: str):
    from app.models.owner_competition_lifecycle_mapping import OwnerCompetitionLifecycleMapping

    return session.scalar(
        select(OwnerCompetitionLifecycleMapping).where(
            OwnerCompetitionLifecycleMapping.legacy_competition_id == legacy_competition_id,
            OwnerCompetitionLifecycleMapping.mapping_status == "active",
        )
    )


def _canonical_club_name(session: Session, club_id: str, legacy_match: OwnerMatch | None) -> str:
    if legacy_match is not None:
        if club_id == legacy_match.home_club_id:
            return legacy_match.home_name
        if club_id == legacy_match.away_club_id:
            return legacy_match.away_name
    from app.models.club_profile import ClubProfile

    club = session.get(ClubProfile, club_id)
    return club.club_name if club is not None else club_id


def _canonical_match_dict(
    session: Session,
    canonical_match,
    *,
    legacy_match: OwnerMatch | None = None,
    full: bool = False,
) -> dict[str, Any]:
    from app.common.enums.match_status import MatchStatus

    completed = canonical_match.status == MatchStatus.COMPLETED.value or canonical_match.completed_at is not None
    legacy_competition_id = legacy_match.competition_id if legacy_match is not None else None
    data = {
        "id": legacy_match.id if legacy_match is not None else canonical_match.id,
        "legacy_match_id": legacy_match.id if legacy_match is not None else None,
        "canonical_match_id": canonical_match.id,
        "competition_id": legacy_competition_id or canonical_match.competition_id,
        "canonical_competition_id": canonical_match.competition_id,
        "round": canonical_match.round_number,
        "home_club_id": canonical_match.home_club_id,
        "away_club_id": canonical_match.away_club_id,
        "home_name": _canonical_club_name(session, canonical_match.home_club_id, legacy_match),
        "away_name": _canonical_club_name(session, canonical_match.away_club_id, legacy_match),
        "status": canonical_match.status,
        "home_goals": canonical_match.home_score if completed else None,
        "away_goals": canonical_match.away_score if completed else None,
        "played_at": canonical_match.completed_at.isoformat() if canonical_match.completed_at else None,
        "execution_model": "canonical",
    }
    if full:
        from app.models.competition_match_event import CompetitionMatchEvent

        event_rows = session.scalars(
            select(CompetitionMatchEvent)
            .where(CompetitionMatchEvent.match_id == canonical_match.id)
            .order_by(CompetitionMatchEvent.minute.asc().nulls_last(), CompetitionMatchEvent.created_at.asc())
        ).all()
        data["events"] = [
            {
                "minute": event.minute,
                "type": event.event_type,
                "team": event.club_id,
                "player_id": event.player_id,
                "text": (event.metadata_json or {}).get("commentary", ""),
                "metadata": event.metadata_json,
            }
            for event in event_rows
        ]
        metadata = dict(canonical_match.metadata_json or {})
        data["narrative"] = metadata.get("match_viewer") or metadata.get("replay_payload") or {}
        if completed:
            from app.match_engine.services.match_report import (
                build_simulated_match_report,
                build_simulated_match_report_from_payload,
            )

            report = metadata.get("match_report") if isinstance(metadata.get("match_report"), dict) else None
            if report is None and isinstance(metadata.get("replay_payload"), dict):
                try:
                    from app.match_engine.schemas import MatchReplayPayloadView

                    replay_view = MatchReplayPayloadView.model_validate(metadata["replay_payload"])
                    report = build_simulated_match_report(
                        replay_view,
                        home_team_name=str(data["home_name"]),
                        away_team_name=str(data["away_name"]),
                    )
                except Exception:
                    report = None
            if report is None:
                report = build_simulated_match_report_from_payload(
                    match_id=str(data["id"]),
                    home_team_id=str(canonical_match.home_club_id),
                    away_team_id=str(canonical_match.away_club_id),
                    home_team_name=str(data["home_name"]),
                    away_team_name=str(data["away_name"]),
                    home_score=int(canonical_match.home_score or 0),
                    away_score=int(canonical_match.away_score or 0),
                    events=data["events"],
                    narrative=metadata,
                )
            data["is_simulated"] = True
            data["match_report"] = report
            data["stats"] = report.get("stats")
            data["goals"] = report.get("goals")
            data["cards"] = report.get("cards")
            data["player_stats"] = report.get("player_stats")
            data["motm"] = report.get("motm")
    return data


def mapped_match_dict(session: Session, legacy_match: OwnerMatch, *, full: bool = False) -> dict[str, Any]:
    from app.services.owner_competition_lifecycle_mapping_service import (
        OwnerCompetitionLifecycleMappingService,
    )

    canonical_match = OwnerCompetitionLifecycleMappingService(session).canonical_match_for_legacy_match(legacy_match.id)
    if canonical_match is None:
        data = match_dict(legacy_match, full=full)
        legacy_competition = session.get(OwnerCompetition, legacy_match.competition_id)
        if legacy_competition is not None and legacy_competition.host_type == "gtex":
            data.update(
                execution_model="legacy_historical",
                canonical_lifecycle_status="unmapped",
                history_read_only=True,
            )
        return data
    return _canonical_match_dict(session, canonical_match, legacy_match=legacy_match, full=full)


def canonical_match_detail(session: Session, canonical_match_id: str, *, full: bool = False):
    from app.models.competition_match import CompetitionMatch
    from app.models.owner_competition_lifecycle_mapping import (
        OwnerCompetitionLifecycleMapping,
        OwnerMatchLifecycleMapping,
    )

    canonical_match = session.get(CompetitionMatch, canonical_match_id)
    if canonical_match is None:
        return None
    competition_mapping = session.scalar(
        select(OwnerCompetitionLifecycleMapping).where(
            OwnerCompetitionLifecycleMapping.canonical_competition_id == canonical_match.competition_id,
            OwnerCompetitionLifecycleMapping.mapping_status == "active",
        )
    )
    if competition_mapping is None:
        return None
    match_mapping = session.scalar(
        select(OwnerMatchLifecycleMapping).where(
            OwnerMatchLifecycleMapping.canonical_match_id == canonical_match.id,
            OwnerMatchLifecycleMapping.competition_mapping_id == competition_mapping.id,
            OwnerMatchLifecycleMapping.mapping_status == "active",
        )
    )
    legacy_match = session.get(OwnerMatch, match_mapping.legacy_match_id) if match_mapping is not None else None
    return _canonical_match_dict(session, canonical_match, legacy_match=legacy_match, full=full)


def _canonical_competition_standings(session: Session, legacy_competition_id: str, canonical_competition_id: str):
    from app.models.competition_rule_set import CompetitionRuleSet
    from app.services.competition_match_service import CompetitionMatchService

    rule_set = session.scalar(
        select(CompetitionRuleSet).where(CompetitionRuleSet.competition_id == canonical_competition_id)
    )
    if rule_set is None:
        # An active mapping must never make legacy standings look authoritative.
        return []

    legacy_entries = {entry.club_id: entry for entry in entries(session, legacy_competition_id)}
    participants = CompetitionMatchService(session).standings(
        competition_id=canonical_competition_id,
        rule_set=rule_set,
    )
    rows = []
    for position, participant in enumerate(participants, start=1):
        legacy_entry = legacy_entries.get(participant.club_id)
        rows.append(
            {
                "club_id": participant.club_id,
                "club_name": (
                    legacy_entry.club_name
                    if legacy_entry is not None
                    else _canonical_club_name(session, participant.club_id, None)
                ),
                "is_ai": bool(legacy_entry.is_ai) if legacy_entry is not None else False,
                "owner_user_id": legacy_entry.owner_user_id if legacy_entry is not None else None,
                "played": participant.played,
                "won": participant.wins,
                "drawn": participant.draws,
                "lost": participant.losses,
                "gf": participant.goals_for,
                "ga": participant.goals_against,
                "points": participant.points,
                "eliminated": bool(legacy_entry.eliminated) if legacy_entry is not None else False,
                "final_position": position,
            }
        )
    return rows


def detail(session: Session, competition_id: str, user_id: str) -> dict[str, Any]:
    comp = session.get(OwnerCompetition, competition_id)
    if comp is None:
        raise OwnerError("competition_not_found", 404)
    matches = session.scalars(
        select(OwnerMatch).where(OwnerMatch.competition_id == comp.id).order_by(OwnerMatch.round_number.asc())
    ).all()
    mapping = _active_owner_competition_mapping(session, comp.id) if comp.host_type == "gtex" else None
    if mapping is None:
        return {
            **comp_dict(session, comp, user_id),
            "standings": standings(session, comp),
            "fixtures": [mapped_match_dict(session, match) for match in matches],
        }

    from app.models.competition import UserCompetition
    from app.models.competition_match import CompetitionMatch
    from app.models.owner_competition_lifecycle_mapping import OwnerMatchLifecycleMapping

    canonical_competition = session.get(UserCompetition, mapping.canonical_competition_id)
    if canonical_competition is None:
        raise OwnerError(
            "canonical_competition_not_found",
            409,
            "The global competition mapping references a missing canonical competition.",
        )
    legacy_matches_by_canonical_id = {
        link.canonical_match_id: session.get(OwnerMatch, link.legacy_match_id)
        for link in session.scalars(
            select(OwnerMatchLifecycleMapping).where(
                OwnerMatchLifecycleMapping.competition_mapping_id == mapping.id,
                OwnerMatchLifecycleMapping.mapping_status == "active",
            )
        ).all()
    }
    canonical_matches = session.scalars(
        select(CompetitionMatch)
        .where(CompetitionMatch.competition_id == canonical_competition.id)
        .order_by(CompetitionMatch.round_number.asc(), CompetitionMatch.scheduled_at.asc().nulls_last())
    ).all()
    return {
        **comp_dict(session, comp, user_id),
        "canonical_competition_id": canonical_competition.id,
        "canonical_status": canonical_competition.status,
        "canonical_lifecycle_status": "active",
        "standings": _canonical_competition_standings(session, comp.id, canonical_competition.id),
        "fixtures": [
            _canonical_match_dict(
                session,
                canonical_match,
                legacy_match=legacy_matches_by_canonical_id.get(canonical_match.id),
            )
            for canonical_match in canonical_matches
        ],
    }


def enter_competition(session: Session, user_id: str, competition_id: str, club_id: str) -> OwnerCompetitionEntry:
    state = require_state(session, club_id, user_id)
    if getattr(state, "stage", None) == "squad":
        raise OwnerError("sign_starting_squad_first", 409)
    from app.owner_console import service as owner_service

    comp = session.get(OwnerCompetition, competition_id)
    if comp is None:
        raise OwnerError("competition_not_found", 404)
    if comp.host_type == "gtex":
        comp.entry_fee = Decimal("0")
    formation = owner_service.get_club_formation_status(session, club_id)
    if not formation["is_formed"]:
        raise OwnerError(
            "minimum_squad_size_not_met",
            409,
            f"Club requires at least {owner_service.MIN_SQUAD} registered players with goalkeeper coverage (currently {formation['total_registered']}).",
        )
    if comp.status != "open":
        raise OwnerError("competition_closed", 409)
    rows = entries(session, comp.id)
    if any(e.club_id == club_id for e in rows):
        raise OwnerError("already_entered", 409)
    if len(rows) >= comp.max_clubs:
        raise OwnerError("competition_full", 409)
    if any(e.owner_user_id == user_id for e in rows):
        raise OwnerError(
            "same_owner_bracket_blocked",
            409,
            "Clubs under common ownership cannot enter the same competition.",
        )
    strength = club_strength(
        [player_dict(p) for p in squad(session, club_id)], state.manager_json or {}, state.facilities_json or {}
    )
    entry = OwnerCompetitionEntry(
        competition_id=comp.id,
        club_id=club_id,
        club_name=state.club_name,
        owner_user_id=user_id,
        strength=int(strength["strength"]),
    )
    session.add(entry)
    from app.owner_console.models import OwnerInboxItem

    for invite in session.scalars(
        select(OwnerInboxItem).where(
            OwnerInboxItem.club_id == club_id,
            OwnerInboxItem.kind == "competition_invite",
            OwnerInboxItem.status == "open",
        )
    ).all():
        if (invite.payload_json or {}).get("competition_id") == comp.id:
            invite.status, invite.resolution, invite.outcome_text, invite.resolved_at = (
                "resolved",
                "enter",
                "Entered.",
                now(),
            )
    if state.stage == "competition":
        state.stage = "active"
    session.flush()
    return entry


def host_competition(session: Session, user_id: str, payload: dict[str, Any]) -> OwnerCompetition:
    from app.national_team_engine.competition_profiles import user_template

    template = user_template(str(payload.get("template_key") or ""))
    competition_format = str(payload.get("format") or (template or {}).get("format_type") or "league")
    if competition_format in {"cup", "group_knockout"}:
        competition_format = "knockout"
    max_clubs = int(payload.get("max_clubs") or (template or {}).get("max_participants") or 4)
    max_clubs = max(2, min(32, max_clubs))
    prize = Decimal(str(payload.get("winner_prize") or payload.get("prize_pool") or 0))
    if prize < 0:
        raise OwnerError("invalid_competition_money", 400, "Prize must be zero or more.")
    pin = str(payload.get("pin") or payload.get("invite_code") or "").strip().upper()
    if pin and (len(pin) < 4 or len(pin) > 12 or not pin.isalnum()):
        raise OwnerError("invalid_pin", 400, "Pin must be 4 to 12 letters or numbers.")
    if pin and session.scalar(select(OwnerCompetition).where(OwnerCompetition.invite_code == pin)):
        raise OwnerError("pin_taken", 409, "That pin is already in use.")
    if not pin:
        pin = secrets.token_hex(3).upper()
    name = payload.get("name") or (template or {}).get("title") or "Hosted competition"
    comp = OwnerCompetition(
        name=name,
        host_type="user",
        host_user_id=user_id,
        format=competition_format,
        tier="Friends",
        entry_fee=Decimal("0"),
        sponsored_pool=prize,
        max_clubs=max_clubs,
        allow_same_owner=False,
        prize_sensitive=False,
        platform_fee_bps=0,
        invite_code=pin,
        description="One club per owner.",
    )
    session.add(comp)
    session.flush()
    if prize > 0:
        try:
            ledger.record(
                session,
                event_type="competition_prize_escrow",
                source=ledger.user_account(user_id),
                destination=comp_account(comp.id),
                currency=ledger.GTEX,
                gross=prize,
                user_id=user_id,
                related_type="competition",
                related_id=comp.id,
                memo="Host escrowed the competition prize in GTEX Coin. Entry stays free.",
                wallet_idempotency_key=f"host-prize:{comp.id}",
            )
        except ledger.LedgerError as exc:
            raise OwnerError(
                "insufficient_prize_funds",
                402,
                "The prize has to be escrowed from GTEX Coin before the competition opens.",
            ) from exc
    host_club_id = str(payload.get("club_id") or "").strip()
    if host_club_id:
        try:
            enter_competition(session, user_id, comp.id, host_club_id)
        except OwnerError:
            # The competition still exists. The host can enter once the squad is ready.
            pass
    opponent_club_id = str(payload.get("opponent_club_id") or "").strip()
    if opponent_club_id and host_club_id and opponent_club_id != host_club_id:
        from app.club_social.service import ClubSocialService
        from app.models.user import User

        actor = session.get(User, user_id)
        if actor is not None:
            from app.club_social.service import ClubSocialError

            try:
                ClubSocialService(session).create_challenge(
                    actor=actor,
                    club_id=host_club_id,
                    title=f"Join {comp.name}"[:160],
                    message=f"You are invited to {comp.name}. Use pin {comp.invite_code} to enter with your club.",
                    stakes_text="Friend competition",
                    target_club_id=opponent_club_id,
                    visibility="private",
                    country_code=None,
                    region_name=None,
                    city_name=None,
                    competition_id=comp.id,
                    accept_by=None,
                    scheduled_for=None,
                    metadata_json={"invite_code": comp.invite_code, "source": "friend_competition"},
                )
            except ClubSocialError:
                pass
    return comp


def search_fixtures(
    session: Session,
    user_id: str,
    *,
    q: str | None = None,
    club: str | None = None,
    opponent: str | None = None,
    status: str | None = None,
    limit: int = 50,
) -> list[dict[str, Any]]:
    """Owner-console fixtures the caller hosts, has entered, or that belong to GTEX."""
    comps = list(session.scalars(select(OwnerCompetition).order_by(OwnerCompetition.created_at.desc())).all())
    visible_ids: set[str] = set()
    names: dict[str, str] = {}
    for comp in comps:
        rows = entries(session, comp.id)
        involved = (
            comp.host_type == "gtex"
            or comp.host_user_id == user_id
            or user_id in {entry.owner_user_id for entry in rows}
        )
        if not involved:
            continue
        visible_ids.add(comp.id)
        names[comp.id] = comp.name
    if not visible_ids:
        return []
    matches = list(
        session.scalars(
            select(OwnerMatch)
            .where(OwnerMatch.competition_id.in_(tuple(visible_ids)))
            .order_by(OwnerMatch.round_number.asc())
        ).all()
    )
    name_query = (q or "").strip().lower()
    club_query = (club or "").strip().lower()
    opponent_query = (opponent or "").strip().lower()
    status_query = (status or "").strip().lower()
    found: list[dict[str, Any]] = []
    for match in matches:
        if status_query and match.status != status_query:
            continue
        competition_name = names.get(match.competition_id, "")
        if name_query and name_query not in " ".join((competition_name, match.home_name, match.away_name)).lower():
            continue
        home_hit = _side_matches(club_query, match.home_club_id, match.home_name)
        away_hit = _side_matches(club_query, match.away_club_id, match.away_name)
        if club_query and not (home_hit or away_hit):
            continue
        if opponent_query:
            if club_query and home_hit and not away_hit:
                if not _side_matches(opponent_query, match.away_club_id, match.away_name):
                    continue
            elif club_query and away_hit and not home_hit:
                if not _side_matches(opponent_query, match.home_club_id, match.home_name):
                    continue
            elif not (
                _side_matches(opponent_query, match.home_club_id, match.home_name)
                or _side_matches(opponent_query, match.away_club_id, match.away_name)
            ):
                continue
        found.append(
            {
                "id": match.id,
                "competition_id": match.competition_id,
                "competition_name": competition_name,
                "home_club_id": match.home_club_id,
                "away_club_id": match.away_club_id,
                "home_name": match.home_name,
                "away_name": match.away_name,
                "status": match.status,
                "round_number": match.round_number,
                "route": f"/app/match/{match.id}",
            }
        )
        if len(found) >= limit:
            break
    return found


def _side_matches(query: str, club_id: str, club_name: str) -> bool:
    if not query:
        return False
    return query == str(club_id).lower() or query in str(club_name).lower()


def join_by_code(session: Session, user_id: str, code: str, club_id: str) -> OwnerCompetitionEntry:
    comp = session.scalar(select(OwnerCompetition).where(OwnerCompetition.invite_code == code.strip().upper()))
    if comp is None:
        raise OwnerError("invite_code_not_found", 404)
    return enter_competition(session, user_id, comp.id, club_id)


def _round_robin(ids: list[str]) -> list[list[tuple[str, str]]]:
    teams = list(ids) + (["BYE"] if len(ids) % 2 else [])
    rounds = []
    for r in range(len(teams) - 1):
        pairs = []
        for i in range(len(teams) // 2):
            a, b = teams[i], teams[-1 - i]
            if "BYE" not in (a, b):
                pairs.append((a, b) if r % 2 == 0 else (b, a))
        rounds.append(pairs)
        teams = [teams[0]] + [teams[-1]] + teams[1:-1]
    return rounds


def _knockout_pairs(rows: list[OwnerCompetitionEntry]) -> list[tuple[str, str]]:
    pool = list(rows)
    pairs = []
    while len(pool) >= 2:
        a = pool.pop(0)
        idx = next((i for i, b in enumerate(pool) if not (a.owner_user_id and a.owner_user_id == b.owner_user_id)), 0)
        b = pool.pop(idx)
        pairs.append((a.club_id, b.club_id))
    return pairs


def _start(session: Session, comp: OwnerCompetition) -> None:
    rows = entries(session, comp.id)
    rng = engine.seeded("fill", comp.id)
    names = [n for n in engine.AI_CLUBS if n not in {e.club_name for e in rows}]
    rng.shuffle(names)
    target = comp.max_clubs if comp.format == "league" else 8 if len(rows) > 4 else 4
    avg = int(sum(e.strength for e in rows) / len(rows)) if rows else 60
    while len(rows) < target:
        name = names.pop()
        entry = OwnerCompetitionEntry(
            competition_id=comp.id,
            club_id=f"ai:{name.lower().replace(' ', '-')}",
            club_name=name,
            is_ai=True,
            strength=avg + rng.randint(-7, 5),
        )
        session.add(entry)
        rows.append(entry)
    session.flush()
    by_id = {e.club_id: e for e in rows}
    if comp.format == "league":
        schedule = _round_robin([e.club_id for e in rows])
        for rnd, pairs in enumerate(schedule, start=1):
            for h, a in pairs:
                session.add(
                    OwnerMatch(
                        competition_id=comp.id,
                        round_number=rnd,
                        home_club_id=h,
                        away_club_id=a,
                        home_name=by_id[h].club_name,
                        away_name=by_id[a].club_name,
                    )
                )
        comp.total_rounds = len(schedule)
    else:
        for h, a in _knockout_pairs(rows):
            session.add(
                OwnerMatch(
                    competition_id=comp.id,
                    round_number=1,
                    home_club_id=h,
                    away_club_id=a,
                    home_name=by_id[h].club_name,
                    away_name=by_id[a].club_name,
                )
            )
        comp.total_rounds = {8: 3, 4: 2}.get(len(rows), 3)
    comp.status = "running"
    comp.current_round = 1
    session.flush()
    _fund_gtex_prize(session, comp)


def _side(
    session: Session,
    entry: OwnerCompetitionEntry,
    mentality: str | None,
    lineup_mode: str,
    *,
    is_home: bool | None = None,
) -> dict[str, Any]:
    if entry.is_ai:
        return {
            "name": entry.club_name,
            "strength": float(entry.strength),
            "mentality": "balanced",
            "scorers": [],
            "manager": None,
            "state": None,
            "xi": [],
            "campus_effects": {},
        }
    from app.owner_console import prestige_campus_comms

    state = get_state(session, entry.club_id)
    campus_effects = (
        prestige_campus_comms.compute_authoritative_campus_effects(session, state, reconcile=True)
        if state is not None
        else {}
    )
    players = [player_dict(p) for p in squad(session, entry.club_id)]
    strength = club_strength(
        players,
        (state.manager_json if state else None) or {},
        (state.facilities_json if state else None) or {},
        campus_effects=campus_effects,
    )
    venue_bonus = 0.0
    if is_home is True:
        venue_bonus = float(campus_effects.get("home_advantage_bonus", 0)) * 0.25
    elif is_home is False:
        venue_bonus = float(campus_effects.get("away_travel_readiness_pct", 0)) * 0.10
    raw_strength = strength.get("strength")
    value = (
        None
        if raw_strength is None
        else round(float(raw_strength) + venue_bonus - (6 if lineup_mode == "rotate" else 0), 2)
    )
    xi_by_id = {str(p["id"]): p for p in players}
    xi = [xi_by_id[str(pid)] for pid in strength["xi"] if str(pid) in xi_by_id]
    scorers = [p["name"] for p in xi if p["position"].startswith(("forw", "midf", "att"))] or [p["name"] for p in xi]

    from app.owner_console import autonomous_staff_engine

    requested_ment = mentality or (state.mentality if state else "balanced")
    if state is not None:
        mentality_authority = autonomous_staff_engine.evaluate_manager_mentality_authority(
            session, state, requested_mentality=requested_ment
        )
    else:
        mentality_authority = autonomous_staff_engine.resolve_manager_mentality_decision(
            None, requested_mentality=requested_ment
        )
    authoritative_mentality = str(mentality_authority["effective_mentality"])

    return {
        "name": entry.club_name,
        "strength": value,
        "mentality": authoritative_mentality,
        "owner_requested_mentality": mentality_authority["owner_requested_mentality"],
        "manager_decision_status": mentality_authority["decision_status"],
        "manager_decision_reasoning": mentality_authority["reasoning"],
        "formation": strength.get("formation"),
        "pressing": strength.get("pressing"),
        "tempo": strength.get("tempo"),
        "width": strength.get("width"),
        "defensive_line": strength.get("defensive_line"),
        "philosophy": strength.get("philosophy") or "",
        "tactical_quality": strength.get("tactical_quality"),
        "scorers": scorers,
        "xi_players": xi,
        "manager": state.manager_json if state else None,
        "state": state,
        "xi": strength["xi"],
        "bench": strength.get("bench", []),
        "promised_sub_ids": list(strength.get("promised_sub_ids") or []),
        "substitutes_used": list(strength.get("promised_sub_ids") or [])[:3],
        "avg_morale": strength["avg_morale"],
        "avg_fitness": strength.get("avg_fitness"),
        "campus_effects": campus_effects,
    }


def _apply_result(entry: OwnerCompetitionEntry, gf: int, ga: int) -> None:
    entry.played += 1
    entry.goals_for += gf
    entry.goals_against += ga
    if gf > ga:
        entry.won += 1
        entry.points += 3
    elif gf == ga:
        entry.drawn += 1
        entry.points += 1
    else:
        entry.lost += 1


def _post_match_club(
    session: Session, side: dict[str, Any], is_home: bool, gf: int, ga: int, match: OwnerMatch
) -> list[str]:
    from sqlalchemy.orm.attributes import flag_modified
    from app.owner_console import prestige_campus_comms

    state: OwnerClubState = side["state"]
    side_key = "home" if is_home else "away"
    existing_narrative = dict(match.narrative_json or {})
    if match.id and existing_narrative.get(f"{side_key}_settled_club_id") == state.club_id:
        return list(existing_narrative.get(f"{side_key}_settlement_notes") or [])

    campus_effects = side.get("campus_effects") or prestige_campus_comms.compute_authoritative_campus_effects(
        session, state, reconcile=True
    )
    notes = []
    result = 1 if gf > ga else 0 if gf == ga else -1

    stamina_ret_pct = int(campus_effects.get("stamina_retention_pct", 0))
    away_travel_pct = int(campus_effects.get("away_travel_readiness_pct", 0))
    injury_red_pct = int(campus_effects.get("injury_reduction_pct", 0))
    facs_dict = dict(state.facilities_json or {})
    med_level = int(facs_dict.get("medical", 1) or 1)
    med_director = dict((facs_dict.get("_executive_staff") or {}).get("medical_director") or {})
    med_expertise = int(med_director["medical_expertise"]) if med_director.get("medical_expertise") is not None else 0
    base_fatigue = 14 + (0 if is_home else max(0, 3 - away_travel_pct // 8))
    effective_fatigue = max(4, int(round(base_fatigue * (1.0 - min(0.55, stamina_ret_pct / 100.0)))))

    injury_assessments: list[dict[str, Any]] = []
    match_injuries: list[dict[str, Any]] = []
    sub_used_ids = {
        str(pid)
        for pid in (side.get("substitutes_used") or [])
        if str(pid) not in {str(x) for x in (side.get("xi") or [])}
    }
    subs_fulfilled_ids: list[str] = []
    for p in squad(session, state.club_id):
        pers = dict(p.personality_json or {})
        cur_fitness = int(pers.get("fitness", 95))
        pre_existing_injured_days = int(p.injured_days or 0)
        if p.id in side["xi"] and pre_existing_injured_days <= 0:
            p.minutes += 90
            p.morale = int(engine.clamp(p.morale + result * 4 + 1, 0, 100))
            new_fitness = int(engine.clamp(cur_fitness - effective_fatigue, 25, 100))
            pers["fitness"] = new_fitness
            inj_eval = engine.evaluate_player_injury_risk(
                club_id=state.club_id,
                player_id=p.id,
                context_key=f"match:{match.id}",
                fitness=new_fitness,
                minutes_load=90,
                mentality=str(side.get("mentality") or state.mentality or "balanced"),
                medical_level=med_level,
                med_director_expertise=med_expertise,
                campus_injury_reduction_pct=injury_red_pct,
            )
            pers["last_injury_risk"] = inj_eval["effective_risk"]
            pers["unmitigated_injury_risk"] = inj_eval["unmitigated_risk"]
            pers["last_injury_match_id"] = match.id
            injury_assessments.append(
                {
                    "player_id": p.id,
                    "player_name": p.name,
                    "post_match_fitness": new_fitness,
                    "unmitigated_risk": inj_eval["unmitigated_risk"],
                    "effective_risk": inj_eval["effective_risk"],
                    "injury_reduction_pct": inj_eval["injury_reduction_pct"],
                    "injured": inj_eval["injured"],
                    "injured_days": inj_eval["injured_days"],
                }
            )
            if inj_eval["injured"]:
                p.injured_days = inj_eval["injured_days"]
                if inj_eval.get("injury_type"):
                    pers["last_injury_type"] = inj_eval["injury_type"]
                match_injuries.append(
                    {
                        "player_id": p.id,
                        "player_name": p.name,
                        "injured_days": p.injured_days,
                        "injury_type": pers.get("last_injury_type"),
                        "effective_risk": inj_eval["effective_risk"],
                    }
                )
                notes.append(f"Injury: {p.name} ({p.injured_days}d)")
        elif str(p.id) in sub_used_ids and pre_existing_injured_days <= 0:
            p.minutes += 25
            p.morale = int(engine.clamp(p.morale + result * 3 + 2, 0, 100))
            new_fitness = int(engine.clamp(cur_fitness - max(2, effective_fatigue // 3), 25, 100))
            pers["fitness"] = new_fitness
            pers["last_sub_match_id"] = match.id
            subs_fulfilled_ids.append(str(p.id))
            notes.append(f"Substitute bow: {p.name} (+25m)")
        elif pre_existing_injured_days > 0:
            # Preserve existing injury state without overwriting or re-rolling
            p.injured_days = pre_existing_injured_days
        else:
            ambition = pers.get("ambition", 10) if p.is_regen else 10
            p.morale = int(engine.clamp(p.morale - (2 if ambition >= 14 else 0) + result, 0, 100))
            pers["fitness"] = int(engine.clamp(cur_fitness + 4, 25, 100))
        p.personality_json = pers
        flag_modified(p, "personality_json")

    if subs_fulfilled_ids:
        fac_comm = dict(state.facilities_json or {})
        commitments = dict(fac_comm.get("_manager_matchday_commitments") or {})
        for sid in subs_fulfilled_ids:
            if sid in commitments:
                c = dict(commitments[sid])
                c["appearances_fulfilled"] = int(c.get("appearances_fulfilled") or 0) + 1
                c["last_fulfilled_match_id"] = match.id
                commitments[sid] = c
        fac_comm["_manager_matchday_commitments"] = commitments
        state.facilities_json = fac_comm
        flag_modified(state, "facilities_json")

    state.fans = max(200, state.fans + result * 60 + gf * 15)
    state.prestige = int(engine.clamp(state.prestige + result, 0, 100))
    manager = dict(state.manager_json or {})
    if manager.get("name") and not manager.get("is_vacant") and not manager.get("is_default"):
        if engine.apply_mood_delta(manager, result * 5) is not None:
            state.manager_json = manager
    if is_home:
        from app.owner_console import living_institution

        sup_profile, _ = living_institution.ensure_club_institutional_ecosystem(session, state)
        stadium_level = int((state.facilities_json or {}).get("stadium", 1))
        matchday_rev_pct = (
            int(campus_effects["matchday_revenue_bonus_pct"])
            if campus_effects.get("matchday_revenue_bonus_pct") is not None
            else 0
        )
        vip_hospitality_gtex = int(campus_effects.get("vip_hospitality_flat_gtex", 0))
        att_mod_pct = int(sup_profile.attendance_modifier_pct or 0)
        effective_fans = max(200, int(round(state.fans * (1.0 + att_mod_pct / 100.0))))
        att_info = engine.calculate_match_attendance(
            fans=effective_fans,
            prestige=state.prestige,
            stadium_level=stadium_level,
            campus_effects=campus_effects,
            gf=gf,
            ga=ga,
        )
        attendance = att_info["attendance"]
        stadium_capacity = att_info["stadium_capacity"]
        gate = att_info["gate_receipts_gtex"]
        match_narrative = dict(match.narrative_json or {})
        match_narrative.update(
            {
                "attendance": attendance,
                "stadium_capacity": stadium_capacity,
                "raw_attendance_demand": att_info["raw_demand"],
                "capacity_utilization_pct": att_info["capacity_utilization_pct"],
                "sold_out": att_info["sold_out"],
                "gate_receipts_gtex": gate,
                "supporter_attendance_modifier_pct": att_mod_pct,
            }
        )
        match.narrative_json = match_narrative
        flag_modified(match, "narrative_json")
        if stadium_capacity is not None:
            ledger.record(
                session,
                event_type="gate_receipts",
                source=ledger.WORLD_CLUBS,
                destination=ledger.club_account(state.club_id),
                currency=ledger.GTEX,
                gross=gate,
                club_id=state.club_id,
                user_id=state.owner_user_id,
                related_type="match",
                related_id=match.id,
                memo=(
                    f"Gate receipts vs {match.away_name} "
                    f"(att {attendance:,}/{stadium_capacity:,}, +{matchday_rev_pct}% rev, VIP {vip_hospitality_gtex} GTX)"
                ),
            )
            notes.append(f"Attendance {attendance:,}/{stadium_capacity:,}")
            notes.append(f"Gate receipts {gate:,}")
        else:
            notes.append("Stadium capacity not filed; no gate receipt credited")
    sponsor_bonus_pct = int(campus_effects.get("sponsor_revenue_bonus_pct", 0))
    for deal in session.scalars(
        select(OwnerSponsorDeal).where(OwnerSponsorDeal.club_id == state.club_id, OwnerSponsorDeal.status == "active")
    ).all():
        effective_deal_gross = Decimal(
            str(max(1, int(round(float(deal.per_match_gross) * (1.0 + sponsor_bonus_pct / 200.0)))))
        )
        ledger.record(
            session,
            event_type="endorsement_revenue" if deal.player_id else "sponsor_revenue",
            source=ledger.PLATFORM_SPONSORS,
            destination=ledger.club_account(state.club_id),
            currency=ledger.GTEX,
            gross=effective_deal_gross,
            fee_bps=3000,
            club_id=state.club_id,
            user_id=state.owner_user_id,
            related_type="sponsor_deal",
            related_id=deal.id,
            memo=f"{deal.sponsor_name} ({deal.slot}) 70/30 split",
        )
        deal.matches_remaining -= 1
        if deal.matches_remaining <= 0:
            deal.status = "completed"

    # TV Broadcast Revenue
    broadcast_bonus_pct = int(campus_effects.get("broadcast_revenue_bonus_pct", 0))
    tv_rev = int(round((250 + state.prestige * 8) * (1.0 + broadcast_bonus_pct / 100.0)))
    try:
        ledger.record(
            session,
            event_type="tv_broadcast_revenue",
            source=ledger.TV_BROADCAST_POOL,
            destination=ledger.club_account(state.club_id),
            currency=ledger.GTEX,
            gross=tv_rev,
            club_id=state.club_id,
            user_id=state.owner_user_id,
            related_type="match",
            related_id=match.id,
            memo=f"TV broadcast distribution vs {match.away_name if is_home else match.home_name}",
        )
        notes.append(f"TV revenue {tv_rev:,}")
        match_narrative = dict(match.narrative_json or {})
        match_narrative[f"{side_key}_tv_revenue_gtex"] = tv_rev
        if is_home or "tv_revenue" not in match_narrative:
            match_narrative["tv_revenue"] = tv_rev
            match_narrative["tv_revenue_gtex"] = tv_rev
        match.narrative_json = match_narrative
        flag_modified(match, "narrative_json")
    except Exception as exc:
        logger.warning("tv_broadcast_revenue recording failed: %s", exc)

    # Settle pledged pre-match win bonus if victorious
    if result > 0:
        facs = dict(state.facilities_json or {})
        pledged_bonus = int(facs.get("_pledged_win_bonus_gtex", 0))
        if pledged_bonus > 0:
            facs["_pledged_win_bonus_gtex"] = 0
            state.facilities_json = facs
            try:
                ledger.record(
                    session,
                    event_type="owner_win_bonus_payout",
                    source=ledger.club_account(state.club_id),
                    destination=ledger.WORLD_CLUBS,
                    currency=ledger.GTEX,
                    gross=pledged_bonus,
                    club_id=state.club_id,
                    user_id=state.owner_user_id,
                    related_type="match",
                    related_id=match.id,
                    memo="Pledged win bonus paid for victory",
                )
                for p in squad(session, state.club_id):
                    p.morale = int(engine.clamp(p.morale + 4, 0, 100))
                notes.append(f"Pledged win bonus paid {pledged_bonus:,}")
            except Exception as exc:
                logger.warning("pledged_win_bonus payout failed: %s", exc)
        sponsor_win_clause = int((state.facilities_json or {}).get("_sponsor_win_bonus_clause_gtex", 0))
        if sponsor_win_clause > 0:
            try:
                ledger.record(
                    session,
                    event_type="sponsor_win_bonus",
                    source=ledger.PLATFORM_SPONSORS,
                    destination=ledger.club_account(state.club_id),
                    currency=ledger.GTEX,
                    gross=sponsor_win_clause,
                    club_id=state.club_id,
                    user_id=state.owner_user_id,
                    related_type="match",
                    related_id=match.id,
                    memo=f"Sponsor victory bonus clause ({(state.facilities_json or {}).get('_active_sponsor_name', 'Partner')})",
                )
                notes.append(f"Sponsor win bonus {sponsor_win_clause:,}")
            except Exception as exc:
                logger.warning("sponsor_win_bonus payout failed: %s", exc)

    final_narrative = dict(match.narrative_json or {})
    final_narrative[f"{side_key}_injury_assessments"] = injury_assessments
    final_narrative[f"{side_key}_injuries"] = match_injuries
    final_narrative[f"{side_key}_settled_club_id"] = state.club_id
    final_narrative[f"{side_key}_settlement_notes"] = list(notes)
    match.narrative_json = final_narrative
    flag_modified(match, "narrative_json")

    return notes


def ensure_owner_console_execution_allowed(comp: OwnerCompetition) -> None:
    """GTEX and user-hosted competitions share the filed-eleven simulator.

    A GTEX competition that already has an active canonical fixture mapping
    stays on that rail. play_next checks the mapping before it simulates.
    """
    return None


def _fund_gtex_prize(session: Session, comp: OwnerCompetition) -> None:
    """Put the declared purse in the competition pot. Entrants do not pay it."""
    if comp.host_type != "gtex":
        return
    declared = ledger.D(comp.sponsored_pool or 0)
    if declared <= 0:
        return
    funded = ledger.balance(session, comp_account(comp.id), ledger.GTEX)
    shortfall = declared - funded
    if shortfall <= 0:
        return
    ledger.record(
        session,
        event_type="gtex_prize_funding",
        source=ledger.COMPETITION_PRIZE_POOL,
        destination=comp_account(comp.id),
        currency=ledger.GTEX,
        gross=shortfall,
        related_type="competition",
        related_id=comp.id,
        memo="GTEX funds the prize. Entry is free.",
        check_funds=False,
        wallet_idempotency_key=f"gtex-prize:{comp.id}",
    )


def _save_global_competition_tactics(
    session: Session,
    user_id: str,
    comp: OwnerCompetition,
    club_id: str,
    mentality: str,
    lineup_mode: str,
) -> dict[str, Any]:
    if mentality not in engine.MENTALITY:
        raise OwnerError("invalid_mentality")
    if comp.status != "running":
        raise OwnerError(
            "canonical_fixture_mapping_required",
            409,
            "Global GTEX competitions must be reconciled to scheduled canonical fixtures before tactics can be submitted.",
        )
    by_id = {entry.club_id: entry for entry in entries(session, comp.id)}
    if club_id not in by_id:
        raise OwnerError("club_not_entered", 409)

    round_matches = list(
        session.scalars(
            select(OwnerMatch).where(
                OwnerMatch.competition_id == comp.id,
                OwnerMatch.round_number == comp.current_round,
                OwnerMatch.status == "scheduled",
            )
        ).all()
    )
    my_match = next(
        (match for match in round_matches if club_id in (match.home_club_id, match.away_club_id)),
        None,
    )
    if my_match is None:
        raise OwnerError(
            "no_fixture_this_round",
            409,
            "Your club has no scheduled fixture in the current round.",
        )

    from app.services.owner_competition_lifecycle_mapping_service import (
        OwnerCompetitionLifecycleMappingError,
        OwnerCompetitionLifecycleMappingService,
    )

    try:
        canonical_match = OwnerCompetitionLifecycleMappingService(session).save_pre_match_tactics(
            legacy_match_id=my_match.id,
            club_id=club_id,
            user_id=user_id,
            mentality=mentality,
            lineup_mode=lineup_mode,
        )
    except OwnerCompetitionLifecycleMappingError as exc:
        raise OwnerError(exc.code, 409, exc.detail) from exc

    return {
        "execution": "canonical_fixture",
        "tactics_saved": True,
        "match": {
            "id": my_match.id,
            "legacy_match_id": my_match.id,
            "canonical_match_id": canonical_match.id,
            "competition_id": comp.id,
            "canonical_competition_id": canonical_match.competition_id,
            "round": canonical_match.round_number,
            "home_club_id": canonical_match.home_club_id,
            "away_club_id": canonical_match.away_club_id,
            "status": canonical_match.status,
            "home_goals": canonical_match.home_score,
            "away_goals": canonical_match.away_score,
            "played_at": None,
            "tactics": {
                "mentality": mentality,
                "lineup_mode": lineup_mode,
                "club_id": club_id,
            },
        },
        "competition": comp_dict(session, comp, user_id),
    }


def play_next(
    session: Session, user_id: str, competition_id: str, club_id: str, mentality: str, lineup_mode: str
) -> dict[str, Any]:
    state = require_state(session, club_id, user_id)
    comp = session.get(OwnerCompetition, competition_id)
    if comp is None:
        raise OwnerError("competition_not_found", 404)
    if comp.host_type == "gtex" and _active_owner_competition_mapping(session, comp.id) is not None:
        return _save_global_competition_tactics(session, user_id, comp, club_id, mentality, lineup_mode)
    if mentality not in engine.MENTALITY:
        raise OwnerError("invalid_mentality")
    by_id = {e.club_id: e for e in entries(session, comp.id)}
    if club_id not in by_id:
        raise OwnerError("club_not_entered", 409)
    if comp.status == "open":
        _start(session, comp)
        by_id = {e.club_id: e for e in entries(session, comp.id)}
    if comp.status != "running":
        raise OwnerError("competition_finished", 409)
    round_matches = list(
        session.scalars(
            select(OwnerMatch).where(
                OwnerMatch.competition_id == comp.id,
                OwnerMatch.round_number == comp.current_round,
                OwnerMatch.status == "scheduled",
            )
        ).all()
    )
    my_match = next((m for m in round_matches if club_id in (m.home_club_id, m.away_club_id)), None)
    if my_match is None:
        raise OwnerError("no_fixture_this_round", 409, "Your club is not in this round (eliminated or bye).")
    if lineup_mode == "rotate" and comp.prize_sensitive:
        opponent_id = my_match.away_club_id if my_match.home_club_id == club_id else my_match.home_club_id
        opponent = by_id.get(opponent_id)
        if opponent and opponent.owner_user_id == user_id:
            raise_flag(
                session,
                user_id,
                club_id,
                "sister_club_lineup_weakening",
                "high",
                f"Rotated lineup against sister club {opponent.club_name} in prize-sensitive {comp.name}.",
                25,
                my_match.id,
            )
        else:
            recent = (state.manager_json or {}).get("rotations", 0) + 1
            manager = dict(state.manager_json or {})
            manager["rotations"] = recent
            state.manager_json = manager
            if recent >= 3:
                raise_flag(
                    session,
                    user_id,
                    club_id,
                    "repeated_lineup_weakening",
                    "medium",
                    f"Rotated lineup {recent} times in prize-sensitive competitions.",
                    10,
                    my_match.id,
                )
    played_mine = None
    for m in round_matches:
        home_e, away_e = by_id[m.home_club_id], by_id[m.away_club_id]
        home = _side(
            session,
            home_e,
            mentality if m.home_club_id == club_id else None,
            lineup_mode if m.home_club_id == club_id else "strongest",
            is_home=True,
        )
        away = _side(
            session,
            away_e,
            mentality if m.away_club_id == club_id else None,
            lineup_mode if m.away_club_id == club_id else "strongest",
            is_home=False,
        )
        sim = engine.simulate_match(m.id, home, away)
        hg, ag = sim["home_goals"], sim["away_goals"]
        if comp.format == "knockout" and hg == ag:
            rng = engine.seeded("pens", m.id)
            home_strength = home.get("strength")
            away_strength = away.get("strength")
            if home_strength is None or away_strength is None or (home_strength + away_strength) == 0:
                home_wins = rng.random() < 0.5
            else:
                home_wins = rng.random() < home_strength / (home_strength + away_strength)
            sim["events"].append(
                {
                    "minute": 120,
                    "type": "penalties",
                    "team": "home" if home_wins else "away",
                    "text": f"{home['name'] if home_wins else away['name']} win on penalties!",
                }
            )
            sim["penalty_winner"] = "home" if home_wins else "away"
        m.home_goals, m.away_goals, m.status, m.played_at = hg, ag, "played", now()
        m.events_json = sim["events"]
        _apply_result(home_e, hg, ag)
        _apply_result(away_e, ag, hg)
        narrative: dict[str, Any] = {
            "momentum": sim["momentum"],
            "expected_goals": sim["lambda"],
            "mentality": {"home": home["mentality"], "away": away["mentality"]},
            "formation": {"home": home.get("formation"), "away": away.get("formation")},
            "philosophy": {"home": home.get("philosophy"), "away": away.get("philosophy")},
            "is_simulated": True,
            "stats": sim.get("stats"),
            "goals": sim.get("goals"),
            "cards": sim.get("cards"),
            "player_stats": sim.get("player_stats"),
            "motm": sim.get("motm"),
            "key_highlights": sim.get("key_highlights"),
            "summary_line": sim.get("summary_line"),
            "match_report": sim.get("match_report"),
        }
        if home["state"] is None:
            ai_att = engine.calculate_match_attendance(
                fans=int(home["strength"] * 40),
                prestige=int(home["strength"] * 0.7),
                stadium_level=1,
                campus_effects={},
                gf=hg,
                ga=ag,
            )
            narrative.update(
                {
                    "attendance": ai_att["attendance"],
                    "stadium_capacity": ai_att["stadium_capacity"],
                    "raw_attendance_demand": ai_att["raw_demand"],
                    "capacity_utilization_pct": ai_att["capacity_utilization_pct"],
                    "sold_out": ai_att["sold_out"],
                    "gate_receipts_gtex": ai_att["gate_receipts_gtex"],
                }
            )
        for side_key, side, entry_obj, gf, ga in (("home", home, home_e, hg, ag), ("away", away, away_e, ag, hg)):
            if side["state"] is not None:
                from app.owner_console import living_institution

                notes = _post_match_club(session, side, side_key == "home", gf, ga, m)
                try:
                    living_institution.record_match_institutional_impact(
                        session,
                        m,
                        comp,
                        side,
                        away if side_key == "home" else home,
                        side_key == "home",
                        gf,
                        ga,
                    )
                except Exception as inst_err:
                    logger.warning("living_institution match hook failed: %s", inst_err)
                narrative.update(dict(m.narrative_json or {}))
                expl = engine.explain_match(
                    sim,
                    side_key,
                    home,
                    away,
                    {
                        "avg_morale": side.get("avg_morale", 60),
                        "training": int((side["state"].facilities_json or {}).get("training", 1)),
                    },
                )
                expl["manager_reaction"] = engine.manager_reaction(side["manager"] or {}, expl["result"])
                expl["revenue_notes"] = notes
                expl["attendance"] = narrative.get("attendance")
                expl["stadium_capacity"] = narrative.get("stadium_capacity")
                expl["atmosphere"] = narrative.get(f"{side_key}_atmosphere") or narrative.get("atmosphere")
                narrative[f"{side_key}_owner_view"] = expl
        if comp.format == "knockout":
            winner_home = hg > ag or (hg == ag and sim.get("penalty_winner") == "home")
            (away_e if winner_home else home_e).eliminated = True
        m.narrative_json = narrative
        from app.owner_console import storytelling

        if home.get("state") and away.get("state"):
            try:
                storytelling.record_match_news_article(session, m, home["state"], away["state"])
            except Exception as err:
                logger.warning("failed to record match news article: %s", err)
        if m.id == my_match.id:
            played_mine = m
    session.flush()
    _advance(session, comp)
    return {"match": match_dict(played_mine, full=True), "competition": comp_dict(session, comp, user_id)}


def _advance(session: Session, comp: OwnerCompetition) -> None:
    remaining = session.scalars(
        select(OwnerMatch).where(
            OwnerMatch.competition_id == comp.id,
            OwnerMatch.round_number == comp.current_round,
            OwnerMatch.status == "scheduled",
        )
    ).all()
    if remaining:
        return
    if comp.format == "league":
        if comp.current_round >= comp.total_rounds:
            _finalize(session, comp)
        else:
            comp.current_round += 1
        return
    alive = [e for e in entries(session, comp.id) if not e.eliminated]
    if len(alive) <= 1:
        _finalize(session, comp)
        return
    comp.current_round += 1
    by_id = {e.club_id: e for e in alive}
    for h, a in _knockout_pairs(alive):
        session.add(
            OwnerMatch(
                competition_id=comp.id,
                round_number=comp.current_round,
                home_club_id=h,
                away_club_id=a,
                home_name=by_id[h].club_name,
                away_name=by_id[a].club_name,
            )
        )
    session.flush()


def _finalize(session: Session, comp: OwnerCompetition) -> None:
    rows = entries(session, comp.id)
    if comp.format == "league":
        rows.sort(key=lambda e: (-e.points, -(e.goals_for - e.goals_against), -e.goals_for))
    else:
        rows.sort(key=lambda e: (e.eliminated, -e.won, -(e.goals_for - e.goals_against)))
    for pos, e in enumerate(rows, start=1):
        e.final_position = pos
    pot = ledger.balance(session, comp_account(comp.id), ledger.GTEX)
    amounts = prize_amounts(pot, min(3, len(rows)))
    for amount, e in zip(amounts, rows[:3]):
        if amount <= 0:
            continue
        if e.is_ai:
            ledger.record(
                session,
                event_type="competition_unclaimed_prize",
                source=comp_account(comp.id),
                destination=ledger.PLATFORM_SPONSORS,
                currency=ledger.GTEX,
                gross=amount,
                related_type="competition",
                related_id=comp.id,
                memo=f"AI club {e.club_name} prize returned to pool",
                check_funds=False,
            )
            continue
        held = open_high_flags(session, e.owner_user_id) > 0
        ledger.record(
            session,
            event_type="competition_prize",
            source=comp_account(comp.id),
            destination=ledger.club_account(e.club_id),
            currency=ledger.GTEX,
            gross=amount,
            status="held" if held else "completed",
            club_id=e.club_id,
            user_id=e.owner_user_id,
            related_type="competition",
            related_id=comp.id,
            memo=f"{comp.name}: position {e.final_position}" + (" (held pending integrity review)" if held else ""),
            check_funds=False,
        )
        state = get_state(session, e.club_id)
        if state:
            state.prestige = int(engine.clamp(state.prestige + (4 - e.final_position) * 3, 0, 100))
    comp.status = "finished"
    try:
        from app.owner_console import living_institution

        living_institution.record_season_completion_archive(session, comp, rows)
    except Exception as arch_err:
        logger.warning("season archive hook failed: %s", arch_err)
    session.flush()
    ensure_seed(session)


def forfeit(session: Session, user_id: str, match_id: str, club_id: str) -> dict[str, Any]:
    require_state(session, club_id, user_id)
    m = session.get(OwnerMatch, match_id)
    if m is None or club_id not in (m.home_club_id, m.away_club_id) or m.status != "scheduled":
        raise OwnerError("match_not_forfeitable", 409)
    comp = session.get(OwnerCompetition, m.competition_id)
    if (
        comp is not None
        and comp.host_type == "gtex"
        and _active_owner_competition_mapping(session, comp.id) is not None
    ):
        raise OwnerError(
            "global_competition_uses_canonical_lifecycle",
            409,
            "This GTEX competition is already on the canonical fixture rail.",
        )
    by_id = {e.club_id: e for e in entries(session, comp.id)}
    opp = by_id[m.away_club_id if m.home_club_id == club_id else m.home_club_id]
    mine = by_id[club_id]
    sister = opp.owner_user_id == user_id
    raise_flag(
        session,
        user_id,
        club_id,
        "sister_club_forfeit" if sister else "forfeit",
        "high" if sister else "medium",
        f"Forfeited {m.home_name} vs {m.away_name} in {comp.name}." + (" Opponent is a sister club." if sister else ""),
        30 if sister else 8,
        m.id,
    )
    is_home = m.home_club_id == club_id
    m.home_goals, m.away_goals = (0, 3) if is_home else (3, 0)
    m.status, m.played_at = "forfeited", now()
    m.events_json = [
        {
            "minute": 0,
            "type": "forfeit",
            "team": None,
            "text": f"{mine.club_name} forfeited. Awarded 3-0 to {opp.club_name}.",
        }
    ]
    _apply_result(mine, 0, 3)
    _apply_result(opp, 3, 0)
    mine.points -= 3
    if comp.format == "knockout":
        mine.eliminated = True
    session.flush()
    _advance(session, comp)
    return {
        "penalty": "0-3 loss, -3 points, integrity flag" + (" (high: sister club)" if sister else ""),
        "payouts_held": sister,
    }
