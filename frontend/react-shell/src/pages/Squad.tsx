import React, { useEffect, useState, useMemo } from "react";
import {
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  X,
  Users,
  UserCheck,
  UserMinus,
  MessageSquare,
  Settings2,
  TrendingUp,
  Sparkles,
  Shield,
  HeartPulse,
  Search,
  Award,
  DollarSign,
  Briefcase,
  Sprout,
  Send,
  Shirt,
  Compass,
} from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, errMsg } from "@/lib/api";
import { fmt, useActiveClub, useClub, useRefreshOwner } from "@/lib/owner";
import { coinWithNaira } from "@/lib/money";
import { Btn, Chip, Coin, Loading, PageHeader, Panel, TraitBar } from "@/components/gtex/ui";
import { PlayerCard } from "@/components/gtex/PlayerCard";
import { PlayerDrawer } from "@/components/gtex/PlayerDrawer";
import { VogueStaffStill } from "@/components/gtex/StaticPresentation";
import {
  HolographicPlayerCard,
  placeFirstTeamOnPitch,
  TacticalPitch25D,
} from "@/components/gtex/ApexWidgets";
import { SquadCardGridView } from "@/components/gtex/SquadCardGridView";
import { useSkin } from "@/lib/skin-engine";
import { journeyLinks, readJourneyParams, SQUAD_SEASON_LABEL } from "@/lib/playerJourney";
import { pitchPositionRank } from "./lineupModel";

type SquadSheet = "first_team" | "reserve" | "academy";

function sortSquadByPosition(list: any[]): any[] {
  return [...(list || [])].sort((a, b) => {
    const rankDiff =
      pitchPositionRank(a?.position_display || a?.position) -
      pitchPositionRank(b?.position_display || b?.position);
    if (rankDiff !== 0) return rankDiff;
    return Number(b?.rating || 0) - Number(a?.rating || 0);
  });
}

function staffWageLabel(staff: any): string {
  let fan = 0;
  let gtx = 0;
  if (staff && typeof staff === "object") {
    for (const person of Object.values(staff) as any[]) {
      if (!person || typeof person !== "object") continue;
      const hasFanWage = person.salary_fan_coin != null || person.salary_fancoin != null;
      if (hasFanWage) {
        const fanWage = Number(person.salary_fan_coin ?? person.salary_fancoin);
        if (Number.isFinite(fanWage)) fan += fanWage;
        continue;
      }
      const gtxWage = Number(person.salary_gtx ?? person.salary_gtex);
      if (Number.isFinite(gtxWage) && (person.salary_gtx != null || person.salary_gtex != null)) {
        gtx += gtxWage;
      }
    }
  }
  const parts = [];
  if (gtx) parts.push(`${fmt(gtx)} GTX founding salaries`);
  if (fan) parts.push(`${fmt(fan)} Fan Coin / year`);
  return parts.length ? parts.join(" · ") : "No staff wages on the book";
}

const SHEET_LABEL: Record<SquadSheet, string> = {
  first_team: "First team",
  reserve: "Reserve",
  academy: "Academy",
};

function sheetOf(player: any): SquadSheet {
  const raw = String(player?.squad_status || "").toLowerCase();
  if (raw === "reserve") return "reserve";
  if (raw === "academy" || raw === "u21") return "academy";
  if (raw === "first_team" || raw === "senior") return "first_team";
  if (player?.acquired_via === "academy" && player?.is_regen && Number(player?.age) <= 18)
    return "academy";
  return "first_team";
}

function SheetMove({
  player,
  moving,
  onPlace,
}: {
  player: any;
  moving: boolean;
  onPlace?: (player: any, sheet: SquadSheet) => void;
}) {
  const { active } = useActiveClub();
  const refresh = useRefreshOwner();
  const [actionBusy, setActionBusy] = useState<string>("");
  if (!onPlace) return null;
  const clubId = player?.club_id || active?.club_id;
  const here = sheetOf(player);
  const isLoaned =
    player?.loan_status === "loaned_out" || player?.personality?.loan_status === "loaned_out";
  const moves: SquadSheet[] = (["first_team", "reserve", "academy"] as SquadSheet[]).filter(
    (sheet) => {
      if (sheet === here) return false;
      if (sheet === "academy" && Number(player?.age) > 21) return false;
      return true;
    },
  );

  const quickSell = async (event: React.MouseEvent) => {
    event.stopPropagation();
    if (!clubId || !player?.id) return;
    const filedValue = Number(player?.value_coin);
    if (!Number.isFinite(filedValue) || filedValue <= 0) {
      toast.error(`${player.name} does not have a filed squad value yet.`);
      return;
    }
    const estPrice = Math.max(50, Math.round(filedValue));
    if (
      !window.confirm(
        `Sell ${player.name} now for ${fmt(estPrice)} GTX (80% net added to club cash)?`,
      )
    )
      return;
    setActionBusy("sell");
    try {
      const { data } = await api.post(`/owner/clubs/${clubId}/squad/${player.id}/sell`, {
        mode: "instant",
      });
      toast.success(
        `Sold ${player.name} to ${data.buyer_club} for ${fmt(data.gross_gtex)} GTX (${fmt(data.net_gtex)} GTX net).`,
      );
      await refresh();
    } catch (error) {
      toast.error(errMsg(error));
    } finally {
      setActionBusy("");
    }
  };

  const quickLoan = async (event: React.MouseEvent) => {
    event.stopPropagation();
    if (!clubId || !player?.id) return;
    setActionBusy("loan");
    try {
      const { data } = await api.post(`/owner/clubs/${clubId}/squad/${player.id}/loan`, {
        action: isLoaned ? "recall" : "loan_out",
      });
      if (isLoaned) {
        toast.success(`Recalled ${player.name} from ${data.recalled_from}.`);
      } else {
        toast.success(
          `Loaned ${player.name} to ${data.destination_club} (+${fmt(data.loan_fee_gtex)} GTX loan fee).`,
        );
      }
      await refresh();
    } catch (error) {
      toast.error(errMsg(error));
    } finally {
      setActionBusy("");
    }
  };

  const quickRelease = async (event: React.MouseEvent) => {
    event.stopPropagation();
    if (!clubId || !player?.id) return;
    if (!window.confirm(`Release ${player.name} from your club roster?`)) return;
    setActionBusy("release");
    try {
      const { data } = await api.post(`/owner/clubs/${clubId}/squad/${player.id}/release`);
      const refundNote =
        Number(data?.refund_amount || 0) > 0 ? ` (+${fmt(data.refund_amount)} GTX refund)` : "";
      toast.success(`Released ${player.name}${refundNote}.`);
      await refresh();
    } catch (error) {
      toast.error(errMsg(error));
    } finally {
      setActionBusy("");
    }
  };

  const isBusy = moving || Boolean(actionBusy);
  return (
    <span className="mt-1 flex flex-wrap gap-1" data-testid={`sheet-moves-${player.id}`}>
      {moves.map((sheet) => (
        <button
          key={sheet}
          type="button"
          disabled={isBusy}
          data-testid={`move-${player.id}-to-${sheet}`}
          onClick={(event) => {
            event.stopPropagation();
            onPlace(player, sheet);
          }}
          className="rounded-sm border border-[#2E4A73] bg-[#050B14] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-200 hover:border-[#22C58B]/60 hover:text-white"
        >
          {SHEET_LABEL[sheet]}
        </button>
      ))}
      {clubId && (
        <>
          <button
            type="button"
            disabled={isBusy}
            data-testid={`sell-${player.id}`}
            onClick={(event) => void quickSell(event)}
            className="rounded-sm border border-[#22C58B]/40 bg-[#22C58B]/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#22C58B] hover:bg-[#22C58B]/20"
          >
            {actionBusy === "sell" ? "Selling…" : "Sell"}
          </button>
          <button
            type="button"
            disabled={isBusy}
            data-testid={`loan-${player.id}`}
            onClick={(event) => void quickLoan(event)}
            className="rounded-sm border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#D4AF37] hover:bg-[#D4AF37]/20"
          >
            {actionBusy === "loan" ? "…" : isLoaned ? "Recall" : "Loan"}
          </button>
          <button
            type="button"
            disabled={isBusy}
            data-testid={`release-${player.id}`}
            onClick={(event) => void quickRelease(event)}
            className="rounded-sm border border-rose-400/40 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-300 hover:bg-rose-500/20"
          >
            {actionBusy === "release" ? "…" : "Release"}
          </button>
        </>
      )}
    </span>
  );
}

function ManagerSheet({ club }: any) {
  const m = {
    ...(club.executive_staff?.first_team_manager || {}),
    ...(club.manager_profile || {}),
  };
  const tactics = club.tactics || {};
  const tacticalVision =
    m.tactics_stat ?? tactics.tactical_flexibility ?? m.tactical_flexibility ?? m.tactical_quality;
  const youthDev = m.youth_dev ?? tactics.youth_development ?? m.youth_development;
  const styleLabel =
    tactics.style ||
    m.style ||
    m.tactical_preference ||
    tactics.mentality ||
    m.mentality ||
    "Balanced";
  const philosophyText = tactics.philosophy_summary || m.philosophy_summary || m.philosophy;
  const nationLabel = m.nationality || m.nation || tactics.nation;
  const sonName = m.son_player_name || tactics.son_player_name;
  const familyRel = m.family_relationship || tactics.family_relationship;
  const formationPlan = Array.isArray(tactics.formations)
    ? tactics.formations
    : Array.isArray(m.preferred_formations)
      ? m.preferred_formations
      : [];
  const refresh = useRefreshOwner();
  const fire = async () => {
    if (
      !window.confirm(
        "Dismissing the manager triggers compensation and unsettles the squad. Continue?",
      )
    )
      return;
    try {
      const { data } = await api.post(`/owner/clubs/${club.club_id}/manager/fire`);
      toast.warning(`Paid ${fmt(data.compensation)} GTX compensation. ${data.why}`);
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  return (
    <Panel
      eyebrow="Manager realism engine"
      title={m.name || tactics.manager_name || "No manager appointed"}
      testid="manager-sheet"
      className="lg:col-span-5"
      action={
        <Btn variant="danger" onClick={fire} data-testid="fire-manager-button">
          Dismiss
        </Btn>
      }
    >
      <div className="mb-4">
        <VogueStaffStill
          scene="manager_arrival"
          kicker="First-Team Manager"
          clubName={club.club_name || "Your club"}
          person={{
            name: m.name || tactics.manager_name || "First-Team Manager",
            role: `${styleLabel} · ${tactics.formation || m.preferred_formation || "3-4-3"}`,
            detail:
              philosophyText ||
              `${club.club_name} · ${styleLabel} · Temperament: ${m.temperament || "Composed"}`,
            portraitUrl: m.portrait_url || m.photo_url || null,
            rating: m.rating ?? m.gsi ?? tacticalVision ?? null,
          }}
          quote={familyRel || philosophyText}
          ratingLabel="OVR"
        />
      </div>
      <div className="mb-5 flex flex-wrap gap-2">
        {tactics.formation && <Chip tone="emerald">Shape: {tactics.formation}</Chip>}
        {formationPlan.length > 1 && <Chip tone="emerald">Plan: {formationPlan.join(" · ")}</Chip>}
        {tactics.tactical_match_bonus != null && (
          <Chip tone="cyan">Match +{tactics.tactical_match_bonus}</Chip>
        )}
        {styleLabel && <Chip tone="cyan">{styleLabel}</Chip>}
        {nationLabel && <Chip tone="gold">{nationLabel}</Chip>}
        {sonName && <Chip tone="purple">Father of {sonName}</Chip>}
        {m.temperament && <Chip tone="gold">Temperament: {m.temperament}</Chip>}
        {m.rarity && <Chip tone="purple">{m.rarity}</Chip>}
      </div>
      <div className="space-y-3">
        <TraitBar label="Tactical Flexibility" value={tacticalVision} />
        <TraitBar label="Discipline" value={m.discipline} />
        <TraitBar label="Youth Development" value={youthDev} />
        <TraitBar label="Player Loyalty" value={m.loyalty} />
      </div>
      {familyRel ? <p className="mt-3 text-xs font-semibold text-amber-200">{familyRel}</p> : null}
      {philosophyText ? (
        <p className="mt-4 text-xs italic text-slate-400">"{philosophyText}"</p>
      ) : null}
    </Panel>
  );
}

function HireManager({ club }: any) {
  const refresh = useRefreshOwner();
  const [busy, setBusy] = useState<string | null>(null);
  const { data: catalog = [] } = useQuery({
    queryKey: ["mgr-catalog-6"],
    queryFn: async () => (await api.get("/managers/catalog", { params: { limit: 6 } })).data.items,
  });
  const hire = async (m: any) => {
    setBusy(m.manager_id);
    try {
      await api.post(`/owner/clubs/${club.club_id}/manager`, {
        manager: {
          manager_id: m.manager_id,
          display_name: m.display_name,
          rarity: m.rarity,
          mentality: m.mentality,
          tactics: m.tactics,
          traits: m.traits,
          philosophy_summary: m.philosophy_summary,
        },
      });
      toast.success(`Hired ${m.display_name} as manager.`);
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Panel
      eyebrow="Candidate market"
      title="Available managers"
      testid="hire-manager-panel"
      className="lg:col-span-12"
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {catalog.map((m: any) => (
          <div
            key={m.manager_id}
            className="min-w-0 rounded-sm border border-[#1E3250] bg-[#050B14] p-4 transition-colors hover:border-[#2E4A73]"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-semibold text-white">{m.display_name}</p>
                <p className="text-xs text-slate-400">
                  {m.mentality} · <span className="text-[#D4AF37]">{m.rarity}</span>
                </p>
              </div>
              <Btn variant="secondary" onClick={() => hire(m)} disabled={busy === m.manager_id}>
                {busy === m.manager_id ? "Hiring…" : "Hire"}
              </Btn>
            </div>
            <p className="mt-2 text-xs text-slate-400">{m.philosophy_summary}</p>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function SquadCards({ club, onSelectPlayer, onPlace, movingId }: any) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="squad-cards-grid">
      {club.squad.map((p: any) => (
        <div
          key={p.id}
          className="cursor-pointer"
          onClick={() => onSelectPlayer && onSelectPlayer(p)}
        >
          <PlayerCard
            name={p.name}
            rating={p.rating}
            potential={p.potential}
            position={p.position_display || p.position}
            age={p.age}
            heightCm={p.height_cm}
            foot={p.preferred_foot || p.dominant_foot}
            archetype={p.playstyle || p.archetype}
            traits={p.traits}
            nationality={p.nationality}
            club={club.club_name}
            image={p.image || p.portrait_url || p.image_url}
            regen={Boolean(p.is_regen)}
            variant="compact"
            testid={`squad-player-${p.id}`}
            onClick={() => onSelectPlayer && onSelectPlayer(p)}
          />
          <SheetMove player={p} moving={movingId === p.id} onPlace={onPlace} />
        </div>
      ))}
    </div>
  );
}

function SquadTable({ club, targetPlayerId, onSelectPlayer, onPlace, movingId }: any) {
  const [view, setView] = useState<"table" | "cards">("table");
  const [mentality, setMentality] = useState(club.mentality || "balanced");
  const save = async (m: string) => {
    try {
      const res = await api.put(`/owner/clubs/${club.club_id}/mentality`, { mentality: m });
      const decision = res?.data || {};
      const decisionStatus = String(
        decision.manager_decision_status || decision.decision_status || "",
      );
      const effective = String(decision.effective_matchday_mentality || decision.mentality || m);
      setMentality(decision.owner_requested_mentality || m);
      if (decisionStatus === "rejected") {
        toast.warning(
          decision.manager_decision_reasoning ||
            `Preference '${m}' logged; First-Team Manager retained '${effective}'.`,
        );
      } else if (decisionStatus === "modified") {
        toast.info(
          decision.manager_decision_reasoning ||
            `Preference '${m}' adjusted to '${effective}' by First-Team Manager.`,
        );
      } else {
        toast.success(
          decision.manager_decision_reasoning || `Matchday mentality synced to ${effective}.`,
        );
      }
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  return (
    <Panel
      eyebrow={`${club.squad.length} players`}
      title="Squad"
      testid="squad-table-panel"
      className="lg:col-span-7"
      action={
        <div className="flex flex-wrap gap-1">
          {["cards", "table"].map((v) => (
            <button
              key={v}
              data-testid={`squad-view-${v}`}
              onClick={() => setView(v as any)}
              className={`gx-btn ${view === v ? "gx-btn-primary" : "gx-btn-ghost"}`}
            >
              {v}
            </button>
          ))}
          <span className="mx-1 w-px bg-white/10" />
          {["defensive", "balanced", "attacking"].map((m) => (
            <button
              key={m}
              data-testid={`default-mentality-${m}`}
              onClick={() => save(m)}
              className={`gx-btn ${mentality === m ? "gx-btn-primary" : "gx-btn-secondary"}`}
            >
              {m}
            </button>
          ))}
        </div>
      }
    >
      {club.squad.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-400" data-testid="squad-sheet-empty">
          No players on this sheet.
        </p>
      ) : null}
      {view === "cards" ? (
        <div className="gx-scroll max-h-[640px] overflow-auto pr-1">
          <SquadCards
            club={club}
            onSelectPlayer={onSelectPlayer}
            onPlace={onPlace}
            movingId={movingId}
          />
        </div>
      ) : (
        <div className="gx-scroll max-h-[560px] overflow-auto">
          {/* Mobile-Optimized Player Cards with prominent Reserve / Academy sheet actions */}
          <div className="space-y-2 md:hidden" data-testid="squad-mobile-list">
            {club.squad.map((p: any) => {
              const isTarget =
                targetPlayerId && (p.id === targetPlayerId || p.player_id === targetPlayerId);
              return (
                <div
                  key={p.id}
                  onClick={() => onSelectPlayer && onSelectPlayer(p)}
                  className={`min-w-0 rounded-sm border p-3 transition ${
                    isTarget
                      ? "border-[#22C58B] bg-[#22C58B]/10"
                      : "border-[#1E3250] bg-[#050B14]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {p.portrait_url ? (
                        <img
                          src={p.portrait_url}
                          alt={p.name}
                          className="h-9 w-9 shrink-0 rounded-full border border-[#22C58B]/60 bg-[#0F1C30] object-cover"
                        />
                      ) : null}
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-white">
                          {p.name}{" "}
                          {p.is_regen && (
                            <span className="ml-1 rounded-sm border border-[#22C58B]/40 bg-[#22C58B]/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#22C58B]">
                              Regen
                            </span>
                          )}
                        </p>
                        <p className="gx-mono text-xs tabular-nums text-slate-400">
                          <b className="text-[#22C58B]">{p.position_display || p.position}</b> ·
                          Age {p.age} · Morale {p.morale ?? "—"}
                          {p.mood_state && p.mood_state !== "Not filed" ? ` (${p.mood_state})` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="gx-mono text-sm font-black tabular-nums text-white">
                        {p.rating}
                        <span className="text-xs text-slate-500">/{p.potential}</span>
                      </p>
                      <p className="gx-mono text-[11px] font-semibold tabular-nums text-[#22C58B]">
                        {fmt(p.value_coin)}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-1 border-t border-[#1E3250] pt-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Actions:
                    </span>
                    <SheetMove player={p} moving={movingId === p.id} onPlace={onPlace} />
                  </div>
                </div>
              );
            })}
          </div>
          <table className="gx-table hidden w-full min-w-[620px] md:table">
            <thead>
              <tr>
                <th>Player</th>
                <th>Pos</th>
                <th>Age</th>
                <th>Rtg/Pot</th>
                <th>Morale</th>
                <th>Mins</th>
                <th>Value</th>
              </tr>
            </thead>
            <tbody>
              {club.squad.map((p: any) => {
                const isTarget =
                  targetPlayerId && (p.id === targetPlayerId || p.player_id === targetPlayerId);
                return (
                  <tr
                    key={p.id}
                    data-testid={`squad-row-${p.id}`}
                    onClick={() => onSelectPlayer && onSelectPlayer(p)}
                    className={`cursor-pointer transition-colors hover:bg-[#22C58B]/10 ${isTarget ? "bg-[#22C58B]/10" : ""}`}
                  >
                    <td className="font-medium text-[#F2F5FA]">
                      {p.name}{" "}
                      {(p.real_player_tier === "legend" || p.is_legend) && (
                        <Chip tone="gold">ICON · 1 OF 1</Chip>
                      )}{" "}
                      {p.is_regen && <Chip tone="emerald">Regen</Chip>}{" "}
                      {p.status === "listed" && <Chip tone="gold">Listed</Chip>}{" "}
                      {(p.loan_status === "loaned_out" ||
                        p.personality?.loan_status === "loaned_out") && (
                        <Chip tone="cyan">
                          On Loan · {p.loan_club || p.personality?.loan_club || "Partner Club"}
                        </Chip>
                      )}{" "}
                      {p.injured_days > 0 && <Chip tone="red">Injured</Chip>}
                      {isTarget && <Chip tone="cyan">Target Prospect</Chip>}
                      <SheetMove player={p} moving={movingId === p.id} onPlace={onPlace} />
                    </td>
                    <td className="capitalize">{p.position_display || p.position}</td>
                    <td className="gx-mono tabular-nums">{p.age}</td>
                    <td className="gx-mono tabular-nums">
                      {p.rating}
                      <span className="text-slate-500">/{p.potential}</span>
                    </td>
                    <td className="gx-mono tabular-nums">
                      {p.morale ?? "—"}
                      {p.mood_state && p.mood_state !== "Not filed" ? (
                        <span className="ml-1 font-sans text-[11px] text-slate-400">
                          · {p.mood_state}
                          {p.performance_shift
                            ? ` (${p.performance_shift > 0 ? "+" : ""}${p.performance_shift})`
                            : ""}
                        </span>
                      ) : null}
                    </td>
                    <td className="gx-mono tabular-nums">{p.minutes}</td>
                    <td className="gx-mono font-medium tabular-nums text-[#22C58B]">
                      {fmt(p.value_coin)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function SquadRegistrationPanel({ club, targetPlayerId }: any) {
  const [busy, setBusy] = useState("");
  const registrationQuery = useQuery({
    queryKey: ["squad-registration", club.club_id],
    queryFn: async () =>
      (
        await api.get("/clubs/" + encodeURIComponent(club.club_id) + "/squad-registration", {
          params: { season_label: SQUAD_SEASON_LABEL },
        })
      ).data,
    enabled: Boolean(club?.club_id),
  });
  const registration = registrationQuery.data || null;
  const status = String(registration?.status || "not synced").toLowerCase();
  const endpoint = "/clubs/" + encodeURIComponent(club.club_id) + "/squad-registration";

  const targetInRegistration = Boolean(
    targetPlayerId &&
    (registration?.players || []).some(
      (rp: any) => rp.player_id === targetPlayerId || rp.id === targetPlayerId,
    ),
  );
  const targetInClubSquad = Boolean(
    targetPlayerId &&
    (club.squad || []).some(
      (sp: any) => sp.id === targetPlayerId || sp.player_id === targetPlayerId,
    ),
  );

  const sync = async () => {
    setBusy("sync");
    try {
      const playerIds = (club.squad || []).map((p: any) => String(p.player_ref || p.id));
      await api.post(endpoint, { season_label: SQUAD_SEASON_LABEL, player_ids: playerIds });
      await registrationQuery.refetch();
      toast.success("Club squad synced for registration.");
    } catch (error) {
      toast.error(errMsg(error));
    } finally {
      setBusy("");
    }
  };
  const submit = async () => {
    if (!registration) {
      toast.error("Sync the squad first, then submit registration.");
      return;
    }
    setBusy("submit");
    try {
      await api.post(endpoint + "/submit", undefined, {
        params: { season_label: SQUAD_SEASON_LABEL },
      });
      await registrationQuery.refetch();
      toast.success("Squad registration submitted.");
    } catch (error) {
      toast.error(errMsg(error));
    } finally {
      setBusy("");
    }
  };
  const lock = async () => {
    if (
      !window.confirm(
        "Locking the squad finalizes this competition roster for the current registration window. Continue?",
      )
    )
      return;
    setBusy("lock");
    try {
      await api.post(endpoint + "/lock", undefined, {
        params: { season_label: SQUAD_SEASON_LABEL },
      });
      await registrationQuery.refetch();
      toast.success("Squad registration locked.");
    } catch (error) {
      toast.error(errMsg(error));
    } finally {
      setBusy("");
    }
  };
  const tone =
    status === "locked"
      ? "emerald"
      : status === "submitted"
        ? "cyan"
        : status === "draft"
          ? "gold"
          : "slate";
  const canSync = status !== "locked";
  const canSubmit = Boolean(registration) && status !== "locked";
  const canLock = Boolean(registration) && status !== "locked";

  return (
    <Panel
      eyebrow="Competition readiness"
      title="Lineup & squad registration"
      testid="squad-registration-panel"
      className="mb-6"
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Chip tone={tone}>{status === "not synced" ? "Not synced" : status}</Chip>
          <span className="gx-mono text-xs tabular-nums text-slate-400">
            {registration
              ? String((registration.players || []).length) + " registered players"
              : "No roster registered yet"}
          </span>
          <span className="gx-mono text-xs tabular-nums text-slate-500">
            Season: {registration?.season_label || SQUAD_SEASON_LABEL}
          </span>
        </div>

        {/* Targeted prospect journey status */}
        {targetPlayerId && (
          <div
            className={`flex items-center justify-between gap-2 rounded-sm border p-3 text-xs ${
              targetInRegistration
                ? "border-[#22C58B]/40 bg-[#050B14] text-[#22C58B]"
                : targetInClubSquad
                  ? "border-[#D4AF37]/40 bg-[#050B14] text-[#D4AF37]"
                  : "border-[#1E3250] bg-[#050B14] text-slate-300"
            }`}
            data-testid="target-prospect-registration-status"
          >
            <div className="flex items-center gap-2">
              {targetInRegistration ? (
                <CheckCircle2 size={16} className="shrink-0 text-[#22C58B]" />
              ) : (
                <AlertCircle size={16} className="shrink-0 text-[#D4AF37]" />
              )}
              <span>
                {targetInRegistration
                  ? `Target prospect ${targetPlayerId} is confirmed in this competition registration (${status}).`
                  : targetInClubSquad
                    ? `Target prospect ${targetPlayerId} is in your club squad roster, but not yet included in the competition registration. Click "Sync squad" below to update the roster.`
                    : `Target prospect ${targetPlayerId} is not in this club's squad yet. Verify transfer settlement in the Transfer Hub before registering.`}
              </span>
            </div>
          </div>
        )}

        {registration && Object.keys(registration.position_summary || {}).length > 0 && (
          <div className="flex flex-wrap gap-2" data-testid="squad-registration-position-summary">
            {Object.entries(registration.position_summary || {}).map(
              ([position, count]: [string, any]) => (
                <Chip key={position}>
                  {position}: <span className="gx-mono tabular-nums">{count}</span>
                </Chip>
              ),
            )}
          </div>
        )}
        <p className="max-w-3xl text-sm leading-6 text-slate-400">
          Sync the current club roster, submit it for eligibility checks, then lock it when ready.
          Registration is persisted separately from the tactical starting XI.
        </p>
        {registrationQuery.isError && (
          <p role="alert" className="text-sm text-amber-300">
            Registration status could not be loaded. Sync can retry the registration request.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Btn
            variant="secondary"
            onClick={sync}
            disabled={Boolean(busy) || registrationQuery.isLoading || !canSync}
            data-testid="squad-sync-registration-button"
          >
            {busy === "sync" ? "Syncing…" : "Sync squad"}
          </Btn>
          <Btn
            onClick={submit}
            disabled={Boolean(busy) || registrationQuery.isLoading || !canSubmit}
            data-testid="squad-submit-registration-button"
          >
            {busy === "submit" ? "Submitting…" : "Submit registration"}
          </Btn>
          <Btn
            variant="secondary"
            onClick={lock}
            disabled={Boolean(busy) || registrationQuery.isLoading || !canLock}
            data-testid="squad-lock-registration-button"
          >
            {busy === "lock" ? "Locking…" : "Lock registration"}
          </Btn>
        </div>
        {status === "locked" && (
          <p className="text-xs text-emerald-300">
            This registration is locked. The squad must be reopened through an authorized lifecycle
            flow before it can be changed.
          </p>
        )}
      </div>
    </Panel>
  );
}

const STAFF_ROLES: Array<{
  key: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  color: string;
  badgeTone: "purple" | "cyan" | "emerald" | "gold" | "red";
  effectKey: string;
  effectLabel: string;
}> = [
  {
    key: "general_manager",
    label: "General Manager (GM)",
    icon: Briefcase,
    color: "text-purple-400",
    badgeTone: "purple",
    effectKey: "transfer_fee_discount_pct",
    effectLabel: "Transfer Discount & Sponsorship",
  },
  {
    key: "first_team_manager",
    label: "First-Team Manager",
    icon: Shirt,
    color: "text-sky-400",
    badgeTone: "cyan",
    effectKey: "tactical_match_bonus",
    effectLabel: "Tactics & Matchday Momentum",
  },
  {
    key: "head_of_youth_development",
    label: "Head of Youth Dev (HOYD)",
    icon: Sprout,
    color: "text-emerald-400",
    badgeTone: "emerald",
    effectKey: "academy_potential_bonus",
    effectLabel: "Academy Potential & Regen Growth",
  },
  {
    key: "chief_scout",
    label: "Chief Scout",
    icon: Search,
    color: "text-amber-400",
    badgeTone: "gold",
    effectKey: "scouting_precision_bonus",
    effectLabel: "Scouting Precision & Wonderkid Pull",
  },
  {
    key: "medical_director",
    label: "Medical Director",
    icon: HeartPulse,
    color: "text-rose-400",
    badgeTone: "red",
    effectKey: "injury_recovery_bonus",
    effectLabel: "Injury Recovery & Fatigue Guard",
  },
];

function StaffChatModal({
  clubId,
  initialRole = "general_manager",
  appointedStaff,
  onClose,
}: {
  clubId: string;
  initialRole?: string;
  appointedStaff?: any;
  onClose: () => void;
}) {
  const [activeRole, setActiveRole] = useState(initialRole);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<any[]>([]);

  const { data: chatData, refetch } = useQuery({
    queryKey: ["staff-chat", clubId, activeRole],
    queryFn: async () => {
      try {
        const { data } = await api.get(`/owner/clubs/${clubId}/staff/chat`, {
          params: { role: activeRole },
        });
        return data;
      } catch {
        return { history: [] };
      }
    },
    enabled: Boolean(clubId && activeRole),
  });

  React.useEffect(() => {
    if (chatData?.history) {
      setHistory(chatData.history);
    }
  }, [chatData]);

  const currentRoleConfig = STAFF_ROLES.find((r) => r.key === activeRole) || STAFF_ROLES[0];
  const staffMember = appointedStaff?.[activeRole] || { name: `${currentRoleConfig.label}` };

  const suggestions: Record<string, string[]> = {
    general_manager: [
      "Review our transfer budget and financial runway.",
      "Are there commercial sponsor partnerships on the table?",
      "Recommend priority signings for this window.",
    ],
    first_team_manager: [
      "How sharp is squad morale and readiness for the next match?",
      "Can we adjust to a high pressing tactical shape?",
      "Who deserves more starting minutes in training?",
    ],
    head_of_youth_development: [
      "Which academy prospect has the highest ceiling?",
      "Who is ready for a first-team senior contract?",
      "How are our youth training facilities performing?",
    ],
    chief_scout: [
      "What top-tier regens have we spotted across Africa & Latin America?",
      "Provide a scouting dossier on available wonderkids.",
      "Which positions lack depth in our current pipeline?",
    ],
    medical_director: [
      "Report on current squad fitness and injury recovery timelines.",
      "Are any key players carrying fatigue risks?",
      "What preventive conditioning regimens are active?",
    ],
  };

  const handleSend = async (customText?: string) => {
    const text = (customText || message).trim();
    if (!text || busy) return;
    setBusy(true);

    const userEntry = {
      sender: "Club Owner",
      role: "owner",
      role_label: "Owner",
      message: text,
      timestamp: new Date().toISOString(),
    };
    setHistory((prev) => [...prev, userEntry]);
    setMessage("");

    try {
      const { data } = await api.post(`/owner/clubs/${clubId}/staff/chat`, {
        role: activeRole,
        message: text,
      });
      if (data?.reply) {
        setHistory((prev) => [...prev, data.reply]);
      } else if (data?.history) {
        setHistory(data.history);
      }
      refetch();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#050B14]/90 p-4"
      role="dialog"
      aria-modal="true"
      data-testid="staff-chat-modal"
    >
      <div className="flex h-[600px] w-full max-w-2xl flex-col overflow-hidden rounded-sm border border-[#2E4A73] bg-[#0F1C30]">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-[#1E3250] bg-[#050B14] px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-sm border border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#D4AF37]">
              <MessageSquare size={18} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="gx-display text-lg font-black uppercase text-white">
                  Boardroom AI Staff Chat
                </h3>
                <span className="rounded-sm border border-[#22C58B]/40 bg-[#22C58B]/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-[#22C58B]">
                  Persona Grounded
                </span>
              </div>
              <p className="truncate text-xs text-slate-400">
                Direct council with <b className="text-white">{staffMember.name}</b> ·{" "}
                {currentRoleConfig.label}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-sm p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        {/* Role Selector Tabs */}
        <div className="flex gap-1.5 overflow-x-auto border-b border-[#1E3250] bg-[#050B14] px-4 py-2">
          {STAFF_ROLES.map((r) => {
            const Icon = r.icon;
            const active = r.key === activeRole;
            return (
              <button
                key={r.key}
                onClick={() => setActiveRole(r.key)}
                className={`flex items-center gap-2 whitespace-nowrap rounded-sm border px-3 py-1.5 text-xs font-bold transition-colors ${
                  active
                    ? "border-[#D4AF37]/60 bg-[#D4AF37]/15 text-[#D4AF37]"
                    : "border-transparent text-slate-400 hover:border-[#1E3250] hover:bg-[#0F1C30] hover:text-white"
                }`}
              >
                <Icon size={14} className={r.color} />
                <span>{r.label.split(" (")[0]}</span>
              </button>
            );
          })}
        </div>

        {/* Message Viewport */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {history.length === 0 ? (
            <div className="space-y-2 py-12 text-center">
              <p className="text-sm font-bold text-slate-300">
                Start the council with your {currentRoleConfig.label}
              </p>
              <p className="mx-auto max-w-sm text-xs text-slate-500">
                Ask questions regarding transfers, tactical adjustments, youth contracts, or
                training regimens.
              </p>
            </div>
          ) : (
            history.map((msg, idx) => {
              const isOwner = msg.role === "owner" || msg.sender === "Club Owner";
              return (
                <div key={idx} className={`flex flex-col ${isOwner ? "items-end" : "items-start"}`}>
                  <span className="mb-1 px-1 text-[10px] font-bold text-slate-500">
                    {msg.sender || (isOwner ? "Owner" : currentRoleConfig.label)}
                  </span>
                  <div
                    className={`max-w-[85%] rounded-sm border p-3.5 text-xs leading-relaxed ${
                      isOwner
                        ? "border-[#22C58B]/40 bg-[#22C58B]/15 text-white"
                        : "border-[#1E3250] bg-[#050B14] text-slate-200"
                    }`}
                  >
                    {msg.message}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Quick Suggestion Prompts */}
        <div className="flex flex-wrap gap-1.5 border-t border-[#1E3250] bg-[#050B14] px-4 py-2">
          {(suggestions[activeRole] || []).map((sug, i) => (
            <button
              key={i}
              onClick={() => handleSend(sug)}
              disabled={busy}
              className="rounded-sm border border-[#1E3250] bg-[#0F1C30] px-2.5 py-1 text-[10px] text-slate-300 transition hover:border-[#D4AF37]/50 hover:text-white"
            >
              “{sug}”
            </button>
          ))}
        </div>

        {/* Message Input Box */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="flex items-center gap-2 border-t border-[#1E3250] bg-[#050B14] p-4"
        >
          <input
            type="text"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={`Ask ${staffMember.name || currentRoleConfig.label}...`}
            className="gx-input flex-1 text-xs"
            disabled={busy}
          />
          <button
            type="submit"
            disabled={!message.trim() || busy}
            className="gx-btn gx-btn-primary flex items-center gap-1.5 px-4 text-xs"
          >
            <Send size={13} />
            <span>{busy ? "Thinking…" : "Send"}</span>
          </button>
        </form>
      </div>
    </div>
  );
}

function BoardroomSection({ club }: any) {
  const [chatRole, setChatRole] = useState<string | null>(null);
  const [delegationBusy, setDelegationBusy] = useState(false);

  const { data: staffData, refetch: refetchStaff } = useQuery({
    queryKey: ["club-staff", club.club_id],
    queryFn: async () => {
      try {
        const { data } = await api.get(`/owner/clubs/${club.club_id}/staff`);
        return data;
      } catch {
        return null;
      }
    },
    enabled: Boolean(club?.club_id),
  });

  const appointed = staffData?.appointed_staff || {};
  const effects = staffData?.staff_effects || null;

  const delegation = staffData?.delegation_policy || {
    mode: "balanced",
    gm_transfer_autonomy: false,
    hoyd_youth_contracts: false,
    manager_tactics_autonomy: true,
  };

  const recordedPrestige = staffData?.club_prestige ?? club.health?.prestige;
  const clubPrestige =
    recordedPrestige == null || recordedPrestige === "" ? null : Number(recordedPrestige);
  const prestigeTier =
    staffData?.prestige_tier ??
    (clubPrestige == null
      ? null
      : clubPrestige >= 85
        ? 1
        : clubPrestige >= 70
          ? 2
          : clubPrestige >= 50
            ? 3
            : clubPrestige >= 35
              ? 4
              : 5);
  const handleUpdateDelegation = async (updates: Partial<typeof delegation>) => {
    setDelegationBusy(true);
    const nextPolicy = { ...delegation, ...updates };
    try {
      await api.put(`/owner/clubs/${club.club_id}/delegation`, nextPolicy);
      toast.success("Boardroom delegation policy updated.");
      await refetchStaff();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setDelegationBusy(false);
    }
  };

  return (
    <section className="mb-8 min-w-0 space-y-6" data-testid="executive-boardroom-section">
      {/* 1. Header & Prestige Tier Overview */}
      <div className="min-w-0 rounded-sm border border-[#1E3250] bg-[#0F1C30] p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 border-b border-[#1E3250] pb-5 lg:flex-row lg:items-center">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-2 rounded-sm border border-[#D4AF37]/40 bg-[#050B14] px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-[#D4AF37]">
              <Shield size={12} /> Executive Boardroom & Football Operations
            </div>
            <h2 className="gx-display mt-2 text-2xl font-black uppercase text-white sm:text-3xl">
              Club Executive Leadership
            </h2>
            <p className="mt-1 max-w-2xl text-xs text-slate-300 sm:text-sm">
              Appoint elite executives to amplify transfer fee discounts, academy regens, tactical
              acumen, and medical recovery.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="rounded-sm border border-[#2E4A73] bg-[#050B14] px-4 py-3 text-right">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Club Prestige
              </p>
              <p className="gx-mono text-2xl font-black tabular-nums text-[#D4AF37]">
                {clubPrestige == null ? "Not filed" : `${clubPrestige}/100`}
              </p>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#22C58B]">
                {prestigeTier == null
                  ? "Tier not filed"
                  : /^tier\b/i.test(String(prestigeTier).trim())
                    ? `${prestigeTier} Standing`
                    : `Tier ${prestigeTier} Standing`}
              </span>
            </div>
          </div>
        </div>

        {/* Staff Effects Tabular Ledger Strip */}
        <div className="mt-5 grid grid-cols-2 divide-y divide-[#1E3250] overflow-hidden rounded-sm border border-[#1E3250] bg-[#050B14] sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
          <div className="px-3 py-3 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#9BAAC2]">
              Transfer Discount
            </p>
            <p className="gx-mono mt-0.5 text-lg font-black tabular-nums text-[#D4AF37]">
              {effects ? `-${effects.transfer_fee_discount_pct ?? 0}%` : "—"}
            </p>
            <p className="text-[10px] text-[#6B7E9B]">GM Autonomy</p>
          </div>
          <div className="px-3 py-3 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#9BAAC2]">
              Sponsor Bonus
            </p>
            <p className="gx-mono mt-0.5 text-lg font-black tabular-nums text-[#22C58B]">
              {effects ? `+${effects.sponsor_revenue_bonus_pct ?? 0}%` : "—"}
            </p>
            <p className="text-[10px] text-[#6B7E9B]">Commercial</p>
          </div>
          <div className="px-3 py-3 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#9BAAC2]">
              Academy Potential
            </p>
            <p className="gx-mono mt-0.5 text-lg font-black tabular-nums text-[#22C58B]">
              {effects ? `+${effects.academy_potential_bonus ?? 0} pts` : "—"}
            </p>
            <p className="text-[10px] text-[#6B7E9B]">HOYD Intake</p>
          </div>
          <div className="px-3 py-3 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#9BAAC2]">
              Tactical Match Bonus
            </p>
            <p className="gx-mono mt-0.5 text-lg font-black tabular-nums text-[#D4AF37]">
              {effects ? `+${effects.tactical_match_bonus ?? 0} pts` : "—"}
            </p>
            <p className="text-[10px] text-[#6B7E9B]">Head Coach Tactics</p>
          </div>
          <div className="px-3 py-3 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#9BAAC2]">
              Scouting Precision
            </p>
            <p className="gx-mono mt-0.5 text-lg font-black tabular-nums text-[#F2F5FA]">
              {effects ? `+${effects.scouting_precision_bonus ?? 0}%` : "—"}
            </p>
            <p className="text-[10px] text-[#6B7E9B]">Chief Scout</p>
          </div>
          <div className="px-3 py-3 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#9BAAC2]">
              Injury Recovery
            </p>
            <p className="gx-mono mt-0.5 text-lg font-black tabular-nums text-[#22C58B]">
              {effects ? `+${effects.injury_recovery_bonus ?? 0}%` : "—"}
            </p>
            <p className="text-[10px] text-[#6B7E9B]">Medical Speed</p>
          </div>
        </div>
      </div>

      {/* 2. 5 Appointed Executive Roles */}
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-5" data-testid="appointed-staff-grid">
        {STAFF_ROLES.map((roleDef) => {
          const person = appointed[roleDef.key];
          const Icon = roleDef.icon;
          const isAppointed =
            Boolean(person?.name) &&
            !person?.is_default &&
            person?.manager_id !== "gtex-staff-coach";

          return (
            <div
              key={roleDef.key}
              className="flex min-w-0 flex-col justify-between space-y-3 rounded-sm border border-[#1E3250] bg-[#0F1C30] p-4 transition-colors hover:border-[#2E4A73]"
            >
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2">
                  {isAppointed && person?.portrait_url ? (
                    <img
                      src={person.portrait_url}
                      alt={person.name || roleDef.label}
                      className="size-8 rounded-sm border border-[#2E4A73] bg-[#050B14] object-cover"
                    />
                  ) : (
                    <span
                      className={`flex size-8 items-center justify-center rounded-sm border border-[#1E3250] bg-[#050B14] ${roleDef.color}`}
                    >
                      <Icon size={16} />
                    </span>
                  )}
                  <Chip tone={roleDef.badgeTone}>{isAppointed ? "Appointed" : "Vacant"}</Chip>
                </div>
                <p className="mt-2 text-[10px] font-black uppercase tracking-wider text-slate-400">
                  {roleDef.label}
                </p>
                <h4 className="mt-0.5 truncate text-sm font-bold text-white">
                  {person?.name || "Unassigned"}
                </h4>
                <p className="mt-1 line-clamp-2 text-[11px] text-slate-400">
                  {person?.specialty || person?.philosophy_summary || roleDef.effectLabel}
                </p>
              </div>

              <div className="space-y-2 border-t border-[#1E3250] pt-2">
                <button
                  type="button"
                  onClick={() => setChatRole(roleDef.key)}
                  disabled={!isAppointed}
                  className="flex w-full items-center justify-center gap-1.5 rounded-sm border border-[#D4AF37]/40 bg-[#D4AF37]/10 py-1.5 text-xs font-bold text-[#D4AF37] transition hover:bg-[#D4AF37]/20 disabled:cursor-not-allowed disabled:opacity-40"
                  data-testid={`chat-staff-${roleDef.key}`}
                >
                  <MessageSquare size={13} />
                  <span>{isAppointed ? "Talk to Staff" : "Seat empty"}</span>
                </button>
                {isAppointed && (
                  <Link
                    to={`/app/staff-market?club_id=${encodeURIComponent(club.club_id)}`}
                    className="block w-full py-1 text-center text-[10px] font-bold uppercase text-rose-400 transition hover:text-rose-300"
                  >
                    Replace on the staff market
                  </Link>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* 3. Boardroom Delegation Policy Controls */}
      <Panel
        eyebrow="Strategic Governance"
        title="Boardroom Delegation Policy"
        testid="delegation-policy-panel"
      >
        <p className="mb-4 max-w-2xl text-xs leading-relaxed text-slate-400">
          Decide how much authority to delegate to your General Manager, Head of Youth Development,
          and First-Team Manager.
        </p>

        <div className="mb-5 flex flex-wrap items-center gap-2">
          <span className="mr-2 text-xs font-bold uppercase text-slate-400">Governance Mode:</span>
          {(["hands_on", "balanced", "gm_led"] as const).map((m) => (
            <button
              key={m}
              type="button"
              disabled={delegationBusy}
              onClick={() => handleUpdateDelegation({ mode: m })}
              className={`rounded-sm border px-3 py-1.5 text-xs font-bold uppercase tracking-wider transition ${
                delegation.mode === m
                  ? "border-[#D4AF37] bg-[#D4AF37]/15 text-[#D4AF37]"
                  : "border-[#1E3250] bg-[#050B14] text-slate-400 hover:border-[#2E4A73] hover:text-white"
              }`}
            >
              {m.replace(/_/g, " ")}
            </button>
          ))}
        </div>

        <div className="grid gap-3 border-t border-[#1E3250] pt-3 sm:grid-cols-3">
          <label className="flex cursor-pointer items-start gap-3 rounded-sm border border-[#1E3250] bg-[#050B14] p-3.5 transition hover:border-[#2E4A73]">
            <input
              type="checkbox"
              checked={Boolean(delegation.gm_transfer_autonomy)}
              onChange={(e) => handleUpdateDelegation({ gm_transfer_autonomy: e.target.checked })}
              className="mt-0.5 rounded-sm border-[#2E4A73] bg-[#0F1C30] text-[#D4AF37]"
            />
            <div>
              <p className="text-xs font-bold text-white">GM Transfer Autonomy</p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Allows GM to negotiate fees and submit shortlist targets.
              </p>
            </div>
          </label>

          <label className="flex cursor-pointer items-start gap-3 rounded-sm border border-[#1E3250] bg-[#050B14] p-3.5 transition hover:border-[#2E4A73]">
            <input
              type="checkbox"
              checked={Boolean(delegation.hoyd_youth_contracts)}
              onChange={(e) => handleUpdateDelegation({ hoyd_youth_contracts: e.target.checked })}
              className="mt-0.5 rounded-sm border-[#2E4A73] bg-[#0F1C30] text-[#22C58B]"
            />
            <div>
              <p className="text-xs font-bold text-white">HOYD Youth Autonomy</p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                HOYD automatically signs contracts for top academy gems.
              </p>
            </div>
          </label>

          <label className="flex cursor-pointer items-start gap-3 rounded-sm border border-[#1E3250] bg-[#050B14] p-3.5 transition hover:border-[#2E4A73]">
            <input
              type="checkbox"
              checked={Boolean(delegation.manager_tactics_autonomy)}
              onChange={(e) =>
                handleUpdateDelegation({ manager_tactics_autonomy: e.target.checked })
              }
              className="mt-0.5 rounded-sm border-[#2E4A73] bg-[#0F1C30] text-[#22C58B]"
            />
            <div>
              <p className="text-xs font-bold text-white">Manager Tactical Autonomy</p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Manager commands in-match tactical changes and subs.
              </p>
            </div>
          </label>
        </div>
      </Panel>

      <Panel eyebrow="Talent Acquisition" title="Staff market" testid="staff-candidates-panel">
        <p className="text-sm text-slate-300">
          Later contracts are signed on the staff market. This boardroom shows who holds each seat.
        </p>
        <Link
          to={`/app/staff-market?club_id=${encodeURIComponent(club.club_id)}`}
          className="gx-btn gx-btn-primary mt-4 inline-flex text-xs"
          data-testid="open-staff-market"
        >
          Open the staff market
        </Link>
      </Panel>

      {/* Staff AI Chat Modal */}
      {chatRole && (
        <StaffChatModal
          clubId={club.club_id}
          initialRole={chatRole}
          appointedStaff={appointed}
          onClose={() => setChatRole(null)}
        />
      )}
    </section>
  );
}

export default function Squad() {
  const location = useLocation();
  const navigate = useNavigate();
  const { active } = useActiveClub();
  const refresh = useRefreshOwner();
  const [selectedPlayer, setSelectedPlayer] = useState<any | null>(null);
  const requestedSheet = new URLSearchParams(location.search).get("sheet");
  const [sheet, setSheet] = useState<SquadSheet>(
    requestedSheet === "reserve" || requestedSheet === "academy" ? requestedSheet : "first_team",
  );
  useEffect(() => {
    if (
      requestedSheet === "reserve" ||
      requestedSheet === "academy" ||
      requestedSheet === "first_team"
    ) {
      setSheet(requestedSheet);
    }
  }, [requestedSheet]);
  const [movingId, setMovingId] = useState("");
  const { getModuleView, setModuleView } = useSkin();
  const squadView = getModuleView("squad");

  const journeyParams = useMemo(() => readJourneyParams(location.search), [location.search]);
  const targetPlayerId = journeyParams.player;

  const { data: club, isLoading, isError, refetch } = useClub(active?.club_id);

  const clearTarget = () => {
    const searchParams = new URLSearchParams(location.search);
    searchParams.delete("player");
    const nextSearch = searchParams.toString();
    navigate({ search: nextSearch ? `?${nextSearch}` : "" }, { replace: true });
  };

  if (!active?.club_id) {
    return (
      <div data-testid="squad-no-club" className="min-w-0 space-y-6 overflow-x-hidden">
        <PageHeader
          title="Choose a club to oversee your squad"
          sub="Your GTEX member account is ready. Squad rosters and executive staff appointments become available when you create, join, or take over a club."
        />
        <Panel
          title="Start with the club that is right for you"
        >
          <p className="text-sm leading-6 text-slate-300">
            You can explore GTEX and manage eligible national-team activities without owning a club.
            To open the squad roster, first choose a club for your owner workspace.
          </p>
          <Link
            to="/app/clubs"
            data-testid="squad-choose-club-link"
            className="gx-btn gx-btn-primary mt-4 inline-flex"
          >
            Create or choose a club
          </Link>
        </Panel>
      </div>
    );
  }

  if (isLoading) return <Loading label="Loading your squad..." />;

  if (isError || !club) {
    return (
      <div data-testid="squad-unavailable" className="min-w-0 space-y-6 overflow-x-hidden">
        <PageHeader
          eyebrow="Owner workspace"
          title="Squad temporarily unavailable"
          sub="GTEX could not load this club's squad. Your club data has not been changed."
        />
        <Panel eyebrow="Connection status" title="Unable to load squad details">
          <p className="text-sm leading-6 text-slate-300">
            Retry the request. If the problem continues, return to My Clubs and select the club
            again.
          </p>
          <Btn variant="secondary" className="mt-4" onClick={() => void refetch()}>
            Retry squad
          </Btn>
          <Link to="/app/clubs" className="gx-btn gx-btn-ghost ml-2 mt-4 inline-flex">
            Open My Clubs
          </Link>
        </Panel>
      </div>
    );
  }

  const players = useMemo(() => sortSquadByPosition(club.squad || []), [club.squad]);
  const counts: Record<SquadSheet, number> = {
    first_team: players.filter((player: any) => sheetOf(player) === "first_team").length,
    reserve: players.filter((player: any) => sheetOf(player) === "reserve").length,
    academy: players.filter((player: any) => sheetOf(player) === "academy").length,
  };
  const sheetClub = { ...club, squad: players.filter((player: any) => sheetOf(player) === sheet) };
  const firstTeamClub = {
    ...club,
    squad: players.filter((player: any) => sheetOf(player) === "first_team"),
  };
  const activeFormation = club.matchday_formation || club.tactics?.formation || undefined;
  const activePitchPlayers =
    Array.isArray(club.matchday_xi) && club.matchday_xi.length > 0
      ? club.matchday_xi
      : firstTeamClub.squad;
  const pitchLead = placeFirstTeamOnPitch(activePitchPlayers, activeFormation).find(
    (slot) => slot.player,
  );
  const placeOnSheet = async (player: any, target: SquadSheet) => {
    setMovingId(String(player.id));
    try {
      if (target === "first_team" && sheetOf(player) === "academy") {
        await api.post(`/owner/clubs/${club.club_id}/academy/${player.id}/promote`);
        toast.success(`Youth head filed a first-team recommendation for ${player.name}.`);
      } else {
        await api.post(`/owner/clubs/${club.club_id}/squad/${player.id}/sheet`, { sheet: target });
        toast.success(`${player.name} is on the ${SHEET_LABEL[target].toLowerCase()} sheet.`);
      }
      await refresh();
    } catch (error) {
      toast.error(errMsg(error));
    } finally {
      setMovingId("");
    }
  };

  const bulkMoveYouthToAcademy = async () => {
    const xiIds = new Set((club.matchday_xi || []).map((p: any) => String(p.id)));
    const youthOnFirstTeam = firstTeamClub.squad.filter(
      (p: any) => Number(p.age || 99) <= 17 && !xiIds.has(String(p.id)),
    );
    if (youthOnFirstTeam.length === 0) {
      toast.info("No U17 players outside the starting XI are on the first-team sheet.");
      return;
    }
    setMovingId("bulk-youth");
    try {
      for (const youth of youthOnFirstTeam) {
        await api.post(`/owner/clubs/${club.club_id}/squad/${youth.id}/sheet`, {
          sheet: "academy",
        });
      }
      toast.success(
        `Moved ${youthOnFirstTeam.length} youth player(s) (aged ≤ 17) to the Academy sheet.`,
      );
      await refresh();
    } catch (error) {
      toast.error(errMsg(error));
    } finally {
      setMovingId("");
    }
  };

  return (
    <div data-testid="squad-page" className="min-w-0 overflow-x-hidden">
      <PageHeader
        title="Squad room"
        sub={
          club.club_name +
          " · " +
          club.squad.length +
          " registered players · " +
          staffWageLabel(club.executive_staff)
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            {/* Layer 3: Football Display Mode Switcher */}
            <div
              className="flex items-center gap-1 rounded-sm border border-[#1E3250] bg-[#050B14] p-1"
              data-testid="squad-view-toggle"
            >
              <button
                type="button"
                onClick={() => setModuleView("squad", "table")}
                data-testid="squad-view-table"
                className={`rounded-sm px-2.5 py-1 text-xs font-bold transition ${
                  squadView === "table"
                    ? "bg-[#22C58B] text-[#050B14]"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Roster Table
              </button>
              <button
                type="button"
                onClick={() => setModuleView("squad", "pitch")}
                data-testid="squad-view-pitch"
                className={`rounded-sm px-2.5 py-1 text-xs font-bold transition ${
                  squadView === "pitch"
                    ? "bg-[#22C58B] text-[#050B14]"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Tactical Pitch
              </button>
              <button
                type="button"
                onClick={() => setModuleView("squad", "cards")}
                data-testid="squad-view-cards"
                className={`rounded-sm px-2.5 py-1 text-xs font-bold transition ${
                  squadView === "cards"
                    ? "bg-[#22C58B] text-[#050B14]"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Card Grid
              </button>
            </div>

            <Link
              to="/app/academy"
              data-testid="open-academy-button"
              className="gx-btn gx-btn-secondary inline-flex items-center text-xs"
            >
              <Sprout className="mr-1.5 h-3.5 w-3.5 text-[#22C58B]" />
              Youth Academy
            </Link>
            <Link
              to="/app/build-a-son"
              data-testid="open-build-a-son-button"
              className="gx-btn gx-btn-secondary inline-flex items-center text-xs"
            >
              <Award className="mr-1.5 h-3.5 w-3.5 text-[#D4AF37]" />
              Build-a-Son
            </Link>
            <Link
              to={"/app/lineup?club_id=" + encodeURIComponent(club.club_id)}
              data-testid="open-lineup-tactics-button"
              className="gx-btn gx-btn-primary inline-flex items-center text-xs"
            >
              Lineup & Tactics <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Link>
          </div>
        }
      />

      {targetPlayerId && (
        <div className="mb-4 flex items-center justify-between rounded-sm border border-[#D4AF37]/40 bg-[#0F1C30] p-3 text-xs text-slate-200">
          <span>
            Tracking journey target prospect:{" "}
            <b className="gx-mono text-[#D4AF37]">{targetPlayerId}</b>
          </span>
          <button
            type="button"
            onClick={clearTarget}
            className="rounded-sm p-0.5 text-slate-300 hover:bg-white/10 hover:text-white"
            title="Clear target filter"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <div
        className="mb-4 flex flex-wrap gap-2"
        data-testid="squad-sheets"
        role="tablist"
        aria-label="Squad sheets"
      >
        {(["first_team", "reserve", "academy"] as SquadSheet[]).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={sheet === key}
            data-testid={`squad-sheet-${key}`}
            onClick={() => setSheet(key)}
            className={`rounded-sm border px-3 py-1.5 text-xs font-bold uppercase tracking-wide transition ${
              sheet === key
                ? "border-[#22C58B] bg-[#22C58B]/15 text-white"
                : "border-[#1E3250] bg-[#050B14] text-slate-300 hover:border-[#2E4A73] hover:text-white"
            }`}
          >
            {SHEET_LABEL[key]} · <span className="gx-mono tabular-nums">{counts[key]}</span>
          </button>
        ))}
        {firstTeamClub.squad.some((p: any) => Number(p.age || 99) <= 17) && (
          <button
            type="button"
            disabled={movingId === "bulk-youth"}
            onClick={bulkMoveYouthToAcademy}
            data-testid="squad-bulk-youth-to-academy"
            className="rounded-sm border border-[#D4AF37]/50 bg-[#D4AF37]/10 px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-[#D4AF37] hover:bg-[#D4AF37]/20"
          >
            {movingId === "bulk-youth" ? "Moving Youth…" : "Send U17 Players to Academy"}
          </button>
        )}
      </div>

      {/* 1. Competition Roster Registration */}
      <SquadRegistrationPanel club={club} targetPlayerId={targetPlayerId} />

      {/* 2. Executive & Staff Boardroom */}
      <BoardroomSection club={club} />

      {/* Layer 3: Football Display Modes (Table | Pitch | Card Grid) */}
      {squadView === "cards" ? (
        <div className="mt-6 space-y-6">
          <SquadCardGridView
            squad={sheetClub.squad || []}
            onSelectPlayer={setSelectedPlayer}
            targetPlayerId={targetPlayerId}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            {sheetClub.squad.map((player: any) => (
              <div
                key={player.id}
                className="flex min-w-0 items-center justify-between gap-3 rounded-sm border border-[#1E3250] bg-[#050B14] px-3 py-2"
              >
                <span className="truncate text-sm text-white">{player.name}</span>
                <SheetMove player={player} moving={movingId === player.id} onPlace={placeOnSheet} />
              </div>
            ))}
          </div>
          <div className="grid gap-6 lg:grid-cols-12">
            <ManagerSheet club={club} />
            <HireManager club={club} />
          </div>
        </div>
      ) : squadView === "pitch" ? (
        <div className="mt-6 space-y-6">
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-8">
              <TacticalPitch25D
                formation={activeFormation}
                players={activePitchPlayers}
                onSelectPlayer={setSelectedPlayer}
              />
            </div>
            <div className="min-w-0 lg:col-span-4">
              <HolographicPlayerCard
                name={pitchLead?.player?.name || "First-team sheet"}
                position={pitchLead?.player?.position || "ST"}
                overall={Number(pitchLead?.ovr || 0)}
                potential={Number(pitchLead?.player?.potential || 0)}
                clubName={club.club_name}
                priceGtx={Number(pitchLead?.player?.value_coin || 0)}
                jerseyNumber={pitchLead?.shirt}
                portraitUrl={
                  pitchLead?.player?.portrait_url || (pitchLead?.player as any)?.portraitUrl || null
                }
                badgeLabel="FIRST TEAM"
                actionLabel="Open Dossier →"
                onAction={() => pitchLead?.player && setSelectedPlayer(pitchLead.player)}
              />
            </div>
          </div>
          <div className="grid gap-6 lg:grid-cols-12">
            <ManagerSheet club={club} />
            <HireManager club={club} />
          </div>
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          <div className="grid gap-6 lg:grid-cols-12">
            <ManagerSheet club={club} />
            <SquadTable
              club={sheetClub}
              targetPlayerId={targetPlayerId}
              onSelectPlayer={setSelectedPlayer}
              onPlace={placeOnSheet}
              movingId={movingId}
            />
            <HireManager club={club} />
          </div>
        </div>
      )}

      {/* 4. Universal Player Dossier Drawer */}
      <PlayerDrawer
        playerId={
          selectedPlayer
            ? String(selectedPlayer.player_ref || selectedPlayer.player_id || selectedPlayer.id)
            : null
        }
        player={selectedPlayer}
        onClose={() => setSelectedPlayer(null)}
        extra={
          selectedPlayer ? (
            <div
              className="rounded-sm border border-[#22C58B]/35 bg-[#050B14] p-4"
              data-testid="drawer-sheet-move-card"
            >
              <p className="mb-1 text-xs font-bold text-[#22C58B]">Squad Sheet Assignment</p>
              <p className="mb-2 text-xs text-[#9BAAC2]">
                Current sheet: <b className="text-white">{SHEET_LABEL[sheetOf(selectedPlayer)]}</b>
              </p>
              <SheetMove
                player={selectedPlayer}
                moving={movingId === String(selectedPlayer.id)}
                onPlace={(p, target) => {
                  void placeOnSheet(p, target);
                }}
              />
            </div>
          ) : null
        }
      />
    </div>
  );
}
