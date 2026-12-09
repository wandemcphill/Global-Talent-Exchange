import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Flag, Lock, Plus, ShieldCheck, ShoppingCart, Wand2 } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmt, label, useRefreshOwner } from "@/lib/owner";
import { Btn, Chip, Coin, Empty, Loading, PageHeader, Panel } from "@/components/gtex/ui";
import { PlayerCard } from "@/components/gtex/PlayerCard";

const BASE = "/national-team-engine";
const COUNTRIES = [
  ["NG", "Nigeria"],
  ["GH", "Ghana"],
  ["SN", "Senegal"],
  ["CM", "Cameroon"],
  ["CI", "Côte d'Ivoire"],
  ["EG", "Egypt"],
  ["MA", "Morocco"],
  ["ZA", "South Africa"],
  ["BR", "Brazil"],
  ["AR", "Argentina"],
  ["FR", "France"],
  ["GB", "England"],
  ["ES", "Spain"],
  ["DE", "Germany"],
  ["PT", "Portugal"],
  ["JP", "Japan"],
  ["KR", "South Korea"],
];
const POSITIONS = ["", "goalkeeper", "defender", "midfielder", "forward"];

function EnterForm({ comp, onDone }: any) {
  const [code, setCode] = useState("NG");
  const enter = async () => {
    const name = COUNTRIES.find((c) => c[0] === code)?.[1];
    try {
      await api.post(`${BASE}/competitions/${comp.id}/rental-entry`, { country_code: code, country_name: name });
      toast.success(`You now control ${name} in ${comp.title} (Free Entry via User ID)`);
      onDone();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  return (
    <div className="space-y-4" data-testid="national-enter-form">
      <div className="rounded-[10px] border border-[#22C58B]/35 bg-[#050B14] p-4 text-xs text-[#9BAAC2]">
        <p className="font-semibold text-[#22C58B]">
          Free Competition Entry · Open to All User IDs (0–3 Clubs Supported) · GTEX-Funded Prizes
        </p>
        <p className="mt-1 leading-relaxed text-[#9BAAC2]">
          Entering any GTEX or user-hosted national tournament is free. The squad rental in GTEX Coin (GTX) is the only
          cost, and the tournament head coach is appointed with no fee. If several users select the same nation, a
          pre-qualifier crowns the country representative for the finals.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <p className="gx-label mb-1">Nation</p>
          <select
            data-testid="national-country-select"
            className="gx-input"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          >
            {COUNTRIES.map(([c, n]) => (
              <option key={c} value={c}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <Btn onClick={enter} data-testid="national-enter-button">
          <Flag size={14} />
          Take charge of the national team (Free Entry)
        </Btn>
      </div>
    </div>
  );
}

function RentCard({ p, entry, onRented, inBasket, onToggleBasket }: any) {
  const [busy, setBusy] = useState(false);
  const ok = p.eligibility?.eligible !== false;
  const rent = async () => {
    setBusy(true);
    try {
      await api.post(`${BASE}/entries/${entry.id}/rentals`, { player_id: p.player_id });
      toast.success(`${p.player_name} rented for the tournament`);
      onRented();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const isLegend = !p.is_regen && String(p.real_player_tier || "").toLowerCase() === "legend";
  return (
    <PlayerCard
      testid={`rental-card-${p.player_id}`}
      name={p.player_name}
      rating={p.overall_rating}
      position={p.primary_position}
      age={p.age}
      nationality={p.nationality}
      club={p.current_club_name}
      image={p.image_url || p.portrait_url}
      regen={p.is_regen}
      tier={isLegend ? "legendary" : undefined}
      badge={isLegend ? "ICON · 1 OF 1" : p.tier_label}
      stats={[
        { k: "Loan", v: fmt(p.loan_price_coin, 1) },
        { k: "GSI", v: p.gsi },
        { k: "Value", v: fmt(p.base_value_coin, 0) },
      ]}
      footer={
        <div className="flex w-full flex-col gap-1.5">
          <Btn
            className="w-full justify-center"
            variant="secondary"
            disabled={busy || !ok}
            title={ok ? "" : (p.eligibility?.reasons || []).join(", ")}
            onClick={rent}
            data-testid={`rent-player-${p.player_id}`}
          >
            {!ok ? (
              label(p.eligibility?.reasons?.[0] || "not eligible")
            ) : busy ? (
              "Renting…"
            ) : (
              <>
                Rent · <Coin amount={p.loan_price_coin} />
              </>
            )}
          </Btn>
          {ok && onToggleBasket && (
            <button
              type="button"
              onClick={() => onToggleBasket(p)}
              data-testid={`shortlist-player-${p.player_id}`}
              className={`rounded-[8px] border px-2 py-1 text-[11px] font-semibold transition-colors ${
                inBasket
                  ? "border-[#D4AF37]/60 bg-[#D4AF37]/15 text-[#E8C766]"
                  : "border-[#1E3250] bg-[#050B14] text-[#9BAAC2] hover:border-[#2E4A73] hover:text-[#F2F5FA]"
              }`}
            >
              {inBasket ? "✓ In Shortlist Basket" : "+ Add to Shortlist Basket"}
            </button>
          )}
        </div>
      }
    />
  );
}

function RentalPool({ comp, entry, onRented, basket, onToggleBasket }: any) {
  const [position, setPosition] = useState("");
  const [nationOnly, setNationOnly] = useState(true);
  const [limit, setLimit] = useState(12);
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ["rental-pool", comp.id, entry.id, position, nationOnly, limit],
    queryFn: async () =>
      (
        await api.get(`${BASE}/competitions/${comp.id}/rental-pool`, {
          params: {
            limit,
            entry_id: entry.id,
            ...(nationOnly ? { country_code: entry.country_code } : {}),
            ...(position ? { position } : {}),
          },
        })
      ).data,
    placeholderData: (prev: any) => prev,
  });
  const basketIds = new Set((basket || []).map((item: any) => item.player_id));
  return (
    <Panel
      title={`Rental Pool · ${fmt(data?.total)} Players Available`}
      testid="rental-pool-panel"
      action={
        <div className="flex flex-wrap gap-1">
          <button
            data-testid="rental-nation-toggle"
            onClick={() => setNationOnly(!nationOnly)}
            className={`gx-btn ${nationOnly ? "gx-btn-primary" : "gx-btn-secondary"}`}
          >
            {nationOnly ? `${entry.country_name} only` : "All nations"}
          </button>
          {POSITIONS.map((p) => (
            <button
              key={p || "all"}
              data-testid={`rental-filter-${p || "all"}`}
              onClick={() => setPosition(p)}
              className={`gx-btn capitalize ${position === p ? "gx-btn-primary" : "gx-btn-ghost"}`}
            >
              {p || "All"}
            </button>
          ))}
        </div>
      }
    >
      <p className="mb-4 text-xs text-[#9BAAC2]">
        Real players and academy regens priced on fractional tournament loan rates in GTEX Coin (GTX).
      </p>
      {isLoading ? (
        <Loading label="Calling up players" />
      ) : !data?.items?.length ? (
        <Empty title="No players in this pool" body="Try all nations or another position." />
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
          {data.items.map((p: any) => (
            <RentCard
              key={p.player_id}
              p={p}
              entry={entry}
              onRented={onRented}
              inBasket={basketIds.has(p.player_id)}
              onToggleBasket={onToggleBasket}
            />
          ))}
        </div>
      )}
      {data && data.total > data.items.length && (
        <div className="mt-5 text-center">
          <Btn
            variant="secondary"
            disabled={isFetching}
            onClick={() => setLimit(limit + 12)}
            data-testid="rental-load-more"
          >
            {isFetching ? "Scouting…" : "Load more players"}
          </Btn>
        </div>
      )}
    </Panel>
  );
}

function NationalManagerPanel({ entryId, refreshKey, onHired }: any) {
  const { data: managers } = useQuery({
    queryKey: ["national-managers-catalog"],
    queryFn: async () => (await api.get(`${BASE}/managers/catalog`)).data,
  });
  const { data: entryDetail } = useQuery({
    queryKey: ["national-entry", entryId, refreshKey],
    queryFn: async () => (await api.get(`${BASE}/entries/${entryId}`)).data,
  });
  const [hiringId, setHiringId] = useState<string | null>(null);
  const hiredManager = entryDetail?.metadata_json?.hired_manager;

  const hire = async (mgrId: string) => {
    setHiringId(mgrId);
    try {
      const { data } = await api.post(`${BASE}/entries/${entryId}/manager/hire`, { manager_id: mgrId });
      toast.success(`Appointed ${data?.hired_manager?.display_name}. The squad rental is the only cost.`);
      onHired(data?.hired_manager);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setHiringId(null);
    }
  };

  return (
    <Panel
      title="Appoint National Team Head Coach"
      testid="national-manager-panel"
      action={
        hiredManager ? (
          <Chip tone="emerald">
            ✓ Appointed: {hiredManager.display_name} ({hiredManager.preferred_formation} ·{" "}
            {String(hiredManager.tactical_style || "").replace(/_/g, " ")})
          </Chip>
        ) : (
          <Chip tone="gold">Step 1: Select Coach & Tactics</Chip>
        )
      }
    >
      <p className="mb-4 text-xs text-[#9BAAC2]">
        Tournament head coaches are appointed with no fee. Squad rental is the only cost.
      </p>
      <div className="grid gap-3 md:grid-cols-3">
        {(managers || []).map((m: any) => {
          const isCurrent = hiredManager?.manager_id === m.manager_id;
          return (
            <div
              key={m.manager_id}
              data-testid={`national-manager-card-${m.manager_id}`}
              className={`flex flex-col justify-between rounded-[10px] border p-3.5 text-xs ${
                isCurrent
                  ? "border-[#22C58B]/60 bg-[#050B14]"
                  : "border-[#1E3250] bg-[#050B14] hover:border-[#2E4A73]"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-[#F2F5FA]">{m.display_name}</span>
                  <Chip tone="cyan">{m.preferred_formation}</Chip>
                </div>
                <p className="mt-1 text-[11px] font-semibold text-[#D4AF37]">
                  {String(m.tactical_style).replace(/_/g, " ")} ·{" "}
                  <span className="gx-mono tabular-nums">{m.tactical_rating} TAC</span>
                </p>
                <p className="mt-1.5 text-[#9BAAC2]">{m.specialty}</p>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-[#1E3250] pt-2.5">
                <span className="gx-mono font-semibold text-[#22C58B]">No fee</span>
                <Btn
                  variant={isCurrent ? "ghost" : "secondary"}
                  disabled={!!hiringId || isCurrent}
                  onClick={() => hire(m.manager_id)}
                  data-testid={`hire-national-manager-${m.manager_id}`}
                >
                  {isCurrent ? "Active Coach ✓" : hiringId === m.manager_id ? "Appointing…" : "Appoint Coach"}
                </Btn>
              </div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function AutoBuild({ comp, entry, onRented }: any) {
  const [budget, setBudget] = useState("500");
  const [tactic, setTactic] = useState("tiki_taka");
  const [squadSize, setSquadSize] = useState("18");
  const [plan, setPlan] = useState<any>(null);
  const [checkingOut, setCheckingOut] = useState(false);

  const run = async () => {
    try {
      setPlan(
        (
          await api.post(`${BASE}/competitions/${comp.id}/auto-build-squad`, {
            country_code: entry.country_code,
            budget_coin: Number(budget),
            tactic,
            squad_size: Number(squadSize) || 18,
          })
        ).data
      );
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const checkoutPlan = async () => {
    if (!plan?.players?.length) return;
    setCheckingOut(true);
    try {
      const playerIds = plan.players.map((p: any) => p.player_id);
      await api.post(`${BASE}/entries/${entry.id}/rentals/checkout`, {
        player_ids: playerIds,
        tactic: plan.tactic || tactic,
      });
      toast.success(`Checked out ${playerIds.length} auto-picked players for ${entry.country_name}!`);
      onRented();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setCheckingOut(false);
    }
  };

  return (
    <Panel title="Auto-Build Rental Squad" testid="auto-build-panel" className="lg:col-span-5">
      <p className="mb-3 text-xs text-[#9BAAC2]">
        Generate a budget-balanced international squad tailored to your tactical system.
      </p>
      <div className="mb-3 grid grid-cols-3 gap-2">
        <div>
          <span className="gx-label">Budget (GTX)</span>
          <input
            data-testid="auto-build-budget"
            className="gx-input gx-mono w-full tabular-nums"
            value={budget}
            onChange={(e) => setBudget(e.target.value.replace(/[^\d.]/g, ""))}
          />
        </div>
        <div>
          <span className="gx-label">Tactics</span>
          <select
            data-testid="auto-build-tactic"
            className="gx-input w-full"
            value={tactic}
            onChange={(e) => setTactic(e.target.value)}
          >
            <option value="tiki_taka">Tiki-Taka (4-3-3)</option>
            <option value="gegenpress">Gegenpress (4-2-3-1)</option>
            <option value="possession">Possession (4-3-3)</option>
            <option value="counter">Counter (4-2-3-1)</option>
            <option value="direct">Direct (4-4-2)</option>
            <option value="low_block">Low Block (5-4-1)</option>
          </select>
        </div>
        <div>
          <span className="gx-label">Size (18–30)</span>
          <input
            type="number"
            min={18}
            max={30}
            data-testid="auto-build-size"
            className="gx-input gx-mono w-full tabular-nums"
            value={squadSize}
            onChange={(e) => setSquadSize(e.target.value)}
          />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Btn variant="secondary" onClick={run} data-testid="auto-build-button">
          <Wand2 size={14} />
          Suggest squad
        </Btn>
        {plan?.players?.length > 0 && (
          <Btn
            variant="primary"
            disabled={checkingOut}
            onClick={checkoutPlan}
            data-testid="auto-build-checkout-button"
          >
            <ShoppingCart size={14} />
            {checkingOut ? "Checking out…" : `Rent All ${plan.players.length} Players`}
          </Btn>
        )}
      </div>
      {plan && (
        <div className="mt-4 text-sm" data-testid="auto-build-result">
          <p className="text-xs text-[#9BAAC2]">
            {plan.formation} ({String(plan.tactic).replace(/_/g, " ")}) ·{" "}
            <span className="gx-mono tabular-nums text-[#F2F5FA]">
              {plan.selected_count}/{plan.squad_size}
            </span>{" "}
            picked · cost <Coin amount={plan.total_cost_coin} /> · left <Coin amount={plan.remaining_budget_coin} />
          </p>
          <ul className="gx-scroll mt-3 max-h-64 divide-y divide-[#1E3250] overflow-auto rounded-[8px] border border-[#1E3250] bg-[#050B14] px-3">
            {plan.players.map((p: any) => (
              <li key={p.player_id} className="flex justify-between py-1.5 text-xs">
                <span className="text-[#F2F5FA]">
                  <span className="gx-mono text-[#6B7E9B]">{p.assigned_slot}</span> · {p.player_name}
                </span>
                <span className="gx-mono tabular-nums text-[#9BAAC2]">
                  {p.overall_rating} · <span className="text-[#22C58B]">{fmt(p.loan_price_coin, 1)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

function EntryRoster({ comp, entryId, refreshKey, basket, onClearBasket, onRented }: any) {
  const { data: e, refetch } = useQuery({
    queryKey: ["national-entry", entryId, refreshKey],
    queryFn: async () => (await api.get(`${BASE}/entries/${entryId}`)).data,
  });
  const [submitting, setSubmitting] = useState(false);
  const [checkingOutBasket, setCheckingOutBasket] = useState(false);

  if (!e) return <Loading />;
  const roster = e.rental_squad_members || [];
  const minSize = e.minimum_squad_size || 18;
  const maxSize = e.maximum_squad_size || 30;

  const claim = async () => {
    try {
      await api.post(`${BASE}/entries/${entryId}/free-players/claim`);
      toast.success("Free players claimed");
      refetch();
      onRented();
    } catch (err) {
      toast.error(errMsg(err));
    }
  };

  const checkoutShortlist = async () => {
    if (!basket?.length) return;
    setCheckingOutBasket(true);
    try {
      await api.post(`${BASE}/entries/${entryId}/rentals/checkout`, {
        player_ids: basket.map((p: any) => p.player_id),
      });
      toast.success(`Checked out ${basket.length} shortlisted player(s)!`);
      onClearBasket();
      refetch();
      onRented();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setCheckingOutBasket(false);
    }
  };

  const submitTournamentSquad = async (isFinalsUpdate = false) => {
    if (roster.length === 0) {
      toast.error("Rent or claim players into your national squad before submitting.");
      return;
    }
    setSubmitting(true);
    try {
      const endpoint = isFinalsUpdate
        ? `${BASE}/competitions/${comp.id}/finals-squad`
        : `${BASE}/competitions/${comp.id}/entries`;
      await api.post(endpoint, {
        country_code: e.country_code,
        country_name: e.country_name,
        squad: roster.map((m: any) => ({
          player_id: m.player_id,
          player_name: m.player_name,
          overall_rating: m.overall_rating,
          position: m.primary_position || "CM",
          age: 24,
        })),
      });
      toast.success(
        isFinalsUpdate
          ? `Updated ${e.country_name} World Cup Finals squad while keeping your representative spot!`
          : `Submitted ${e.country_name} squad (${roster.length} players) to ${comp.title}!`
      );
      refetch();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSubmitting(false);
    }
  };

  const basketTotal = (basket || []).reduce((sum: number, p: any) => sum + Number(p.loan_price_coin || 0), 0);

  return (
    <Panel
      title={`${e.country_name} National Squad (${roster.length}/${minSize} min · ${maxSize} max)`}
      testid="national-roster-panel"
      className="lg:col-span-7"
      action={
        <div className="flex flex-wrap gap-2">
          {e.free_players_remaining > 0 && (
            <Btn variant="gold" onClick={claim} data-testid="claim-free-players">
              Claim {e.free_players_remaining} free players
            </Btn>
          )}
          <Btn
            variant="primary"
            disabled={submitting || roster.length === 0}
            onClick={() => submitTournamentSquad(false)}
            data-testid="submit-national-entry-button"
          >
            <Lock size={13} />
            {submitting ? "Submitting…" : "Submit Squad to Qualifiers"}
          </Btn>
          <Btn
            variant="secondary"
            disabled={submitting || roster.length === 0}
            onClick={() => submitTournamentSquad(true)}
            data-testid="update-finals-squad-button"
            title="Qualified country representatives can update 1–2 players before World Cup Finals lock without re-renting their squad"
          >
            <ShieldCheck size={13} />
            Finals Squad Carryover Update
          </Btn>
        </div>
      }
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#9BAAC2]">
        <span>
          Active Tournament Protection: Your rented pool never expires while {e.country_name} remains active. Once the
          tournament locks, rosters are locked.
        </span>
      </div>
      <div className="mb-4 h-1.5 overflow-hidden rounded-sm bg-[#050B14] border border-[#1E3250]">
        <div
          className="h-full bg-[#22C58B] transition-[width] duration-700"
          style={{ width: `${Math.min(100, (roster.length / minSize) * 100)}%` }}
        />
      </div>

      {/* Shortlist / Basket Checkout Drawer */}
      {basket && basket.length > 0 && (
        <div
          className="mb-4 rounded-[10px] border border-[#D4AF37]/40 bg-[#050B14] p-3.5"
          data-testid="national-basket-panel"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs">
              <p className="font-bold text-[#D4AF37]">
                Shortlist Basket ({basket.length} player{basket.length === 1 ? "" : "s"}) · Total Loan Fee:{" "}
                <span className="gx-mono tabular-nums text-[#22C58B]">{fmt(basketTotal, 1)} GTX</span>
              </p>
              <p className="mt-0.5 text-[#9BAAC2]">{basket.map((p: any) => p.player_name).join(", ")}</p>
            </div>
            <div className="flex gap-2">
              <Btn variant="ghost" onClick={onClearBasket}>
                Clear
              </Btn>
              <Btn
                variant="gold"
                disabled={checkingOutBasket}
                onClick={checkoutShortlist}
                data-testid="checkout-basket-button"
              >
                <ShoppingCart size={13} />
                {checkingOutBasket ? "Checking out…" : `Checkout & Pay (${fmt(basketTotal, 1)} GTX)`}
              </Btn>
            </div>
          </div>
        </div>
      )}

      {roster.length === 0 ? (
        <Empty
          title="No players yet"
          body="Rent players from the pool below, shortlist a basket, or claim your free picks."
        />
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {roster.map((m: any) => (
            <div
              key={m.id}
              data-testid={`roster-${m.player_id}`}
              className="flex items-center justify-between rounded-[8px] border border-[#1E3250] bg-[#050B14] px-3 py-2 text-sm"
            >
              <span className="text-[#F2F5FA]">
                {m.shirt_number ? `#${m.shirt_number} ` : ""}
                {m.player_name}
              </span>
              <span className="flex items-center gap-2">
                <Chip tone={m.source_type === "free" ? "gold" : "cyan"}>{label(m.source_type)}</Chip>
                <span className="gx-mono tabular-nums text-[#22C58B]">{m.overall_rating}</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

function WorldCupPrizeMatrixPanel({ comp }: any) {
  const { data: breakdown } = useQuery({
    queryKey: ["national-reward-breakdown", comp.id],
    queryFn: async () => (await api.get(`${BASE}/competitions/${comp.id}/rewards/breakdown`)).data,
  });
  const rs = breakdown?.reward_structure || comp?.metadata_json?.reward_structure || {
    qualification_guaranteed_coin: "250.0000",
    per_match_coin: { win: "120.0000", draw: "60.0000", loss: "30.0000" },
    stage_progression_coin: {
      group_stage: "100.0000",
      round_of_16: "350.0000",
      quarterfinal: "600.0000",
      semifinal: "1000.0000",
      runner_up: "1500.0000",
      champion: "3000.0000",
    },
  };

  return (
    <Panel title={`${comp.title} · GTEX-Funded Prize Ledger`} testid="world-cup-prize-matrix-panel">
      <p className="mb-4 text-xs text-[#9BAAC2]">
        Competition entry is free. All qualification guarantees, per-match payouts, and stage progression prizes are
        funded directly by GTEX.
      </p>
      <div className="grid divide-y divide-[#1E3250] overflow-hidden rounded-[10px] border border-[#1E3250] bg-[#050B14] text-xs md:grid-cols-4 md:divide-x md:divide-y-0">
        <div className="p-4">
          <p className="text-[11px] font-semibold text-[#22C58B]">1. Finals Qualification Guarantee</p>
          <p className="gx-mono mt-1 text-xl font-bold tabular-nums text-[#22C58B]">
            {fmt(rs.qualification_guaranteed_coin, 0)} GTX
          </p>
          <p className="mt-1 text-[#9BAAC2]">
            Guaranteed minimum paid to every country representative that qualifies for the Finals.
          </p>
        </div>

        <div className="p-4">
          <p className="text-[11px] font-semibold text-[#4E8DF5]">2. Every Match Played Pays Out</p>
          <div className="mt-2 space-y-1.5 text-[#F2F5FA]">
            <div className="flex justify-between">
              <span className="text-[#9BAAC2]">Match Win</span>
              <b className="gx-mono tabular-nums text-[#22C58B]">+{fmt(rs.per_match_coin?.win, 0)} GTX</b>
            </div>
            <div className="flex justify-between">
              <span className="text-[#9BAAC2]">Match Draw</span>
              <b className="gx-mono tabular-nums text-[#D4AF37]">+{fmt(rs.per_match_coin?.draw, 0)} GTX</b>
            </div>
            <div className="flex justify-between">
              <span className="text-[#9BAAC2]">Match Loss</span>
              <b className="gx-mono tabular-nums text-[#4E8DF5]">+{fmt(rs.per_match_coin?.loss, 0)} GTX</b>
            </div>
          </div>
        </div>

        <div className="p-4 md:col-span-2">
          <p className="text-[11px] font-semibold text-[#D4AF37]">3. Stage Progression Escalator (Cumulative)</p>
          <div className="mt-2 grid grid-cols-3 gap-3 text-[#F2F5FA]">
            <div>
              <span className="block text-[11px] text-[#6B7E9B]">Group / R16</span>
              <b className="gx-mono tabular-nums">
                +{fmt(rs.stage_progression_coin?.group_stage, 0)} / +{fmt(rs.stage_progression_coin?.round_of_16, 0)}{" "}
                GTX
              </b>
            </div>
            <div>
              <span className="block text-[11px] text-[#6B7E9B]">QF / Semifinal</span>
              <b className="gx-mono tabular-nums">
                +{fmt(rs.stage_progression_coin?.quarterfinal, 0)} / +{fmt(rs.stage_progression_coin?.semifinal, 0)} GTX
              </b>
            </div>
            <div>
              <span className="block text-[11px] text-[#6B7E9B]">Runner-Up / Champion</span>
              <b className="gx-mono tabular-nums text-[#D4AF37]">
                +{fmt(rs.stage_progression_coin?.runner_up, 0)} / +{fmt(rs.stage_progression_coin?.champion, 0)} GTX
              </b>
            </div>
          </div>
        </div>
      </div>
    </Panel>
  );
}

export default function NationalTeam() {
  const { user } = useAuth();
  const isAdmin = ["admin", "super_admin"].includes(String(user?.role).toLowerCase());
  const [selected, setSelected] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [basket, setBasket] = useState<any[]>([]);
  const [showHostForm, setShowHostForm] = useState(false);
  const [hostTitle, setHostTitle] = useState("");
  const [hostFamily, setHostFamily] = useState("world_cup");
  const qc = useQueryClient();
  const refreshOwner = useRefreshOwner();

  const onRented = () => {
    setTick((t) => t + 1);
    refreshOwner();
    qc.invalidateQueries({ queryKey: ["rental-pool"] });
  };

  const toggleBasketPlayer = (p: any) => {
    setBasket((prev) =>
      prev.some((item) => item.player_id === p.player_id)
        ? prev.filter((item) => item.player_id !== p.player_id)
        : [...prev, p]
    );
  };

  const comps = useQuery({
    queryKey: ["national-comps", tick],
    queryFn: async () => (await api.get(`${BASE}/competitions`)).data,
  });
  const history = useQuery({
    queryKey: ["national-history", tick],
    queryFn: async () => (await api.get(`${BASE}/me/history`)).data,
  });
  const list: any[] = comps.data || [];
  const managed: any[] = history.data?.managed_entries || [];
  const comp =
    list.find((c) => c.id === selected) ||
    list.find((c) => managed.some((e) => e.competition_id === c.id)) ||
    list[0];
  const entry = managed.find((e: any) => e.competition_id === comp?.id);

  const seed = async () => {
    try {
      await api.post(`/admin${BASE}/competitions/seed-defaults`);
      toast.success("Default national tournaments seeded (World Cup, AFCON, Euros, Copa, Asian Cup)");
      comps.refetch();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const hostUserTournament = async () => {
    if (hostTitle.trim().length < 3) {
      toast.error("Enter a tournament title of at least 3 characters.");
      return;
    }
    try {
      const { data } = await api.post(`${BASE}/competitions/host`, {
        title: hostTitle.trim(),
        season_label: "2026",
        competition_family: hostFamily,
        region_type: hostFamily === "world_cup" ? "global" : hostFamily,
      });
      toast.success(`Hosted ${data.title}! Free entry is now open to all users.`);
      setHostTitle("");
      setShowHostForm(false);
      setSelected(data.id);
      setTick((t) => t + 1);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <div data-testid="national-team-page" className="space-y-6">
      <PageHeader
        title="National Squad Rental Desk"
        sub="Free competition entry across World Cup, AFCON, Euros, Copa America & Asian Cup. Rent the squad in GTEX Coin (GTX), appoint a tournament coach with no fee, and compete for GTEX-funded prizes."
        action={
          <div className="flex flex-wrap gap-2">
            <Btn
              variant="secondary"
              onClick={() => setShowHostForm(!showHostForm)}
              data-testid="host-national-comp-button"
            >
              <Plus size={14} />
              Host National Tournament
            </Btn>
            {isAdmin && (
              <Btn variant="secondary" onClick={seed} data-testid="seed-national-competitions">
                Seed default tournaments
              </Btn>
            )}
          </div>
        }
      />

      {showHostForm && (
        <Panel title="Host a Custom National Team Tournament" testid="host-national-comp-modal">
          <p className="mb-3 text-xs text-[#9BAAC2]">
            User-hosted national tournaments are free to enter; participants only pay for their squad rentals.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1">
              <p className="gx-label mb-1">Tournament Name</p>
              <input
                className="gx-input w-full"
                placeholder="e.g. Lagos Invitational Nations Cup"
                value={hostTitle}
                onChange={(e) => setHostTitle(e.target.value)}
                data-testid="host-national-comp-title"
              />
            </div>
            <div>
              <p className="gx-label mb-1">Regional Template</p>
              <select
                className="gx-input"
                value={hostFamily}
                onChange={(e) => setHostFamily(e.target.value)}
                data-testid="host-national-comp-family"
              >
                <option value="world_cup">Global World Cup</option>
                <option value="afcon">AFCON (CAF)</option>
                <option value="euros">European Championship (UEFA)</option>
                <option value="copa">Copa America (CONMEBOL)</option>
                <option value="asian_cup">Asian Cup (AFC)</option>
              </select>
            </div>
            <Btn onClick={hostUserTournament} data-testid="host-national-comp-submit">
              Create Tournament
            </Btn>
          </div>
        </Panel>
      )}

      {comps.isLoading ? (
        <Loading />
      ) : list.length === 0 ? (
        <Empty
          testid="national-empty"
          title="No national tournaments open"
          body={
            isAdmin
              ? "Seed the default tournaments to open rentals."
              : "Click 'Host National Tournament' above or wait for an official GTEX World Cup cycle."
          }
        />
      ) : (
        <>
          <div
            className="gx-scroll flex gap-2 overflow-x-auto rounded-[10px] border border-[#1E3250] bg-[#050B14] p-1.5"
            data-testid="national-comp-tabs"
          >
            {list.map((c) => (
              <button
                key={c.id}
                data-testid={`national-comp-${c.key}`}
                onClick={() => setSelected(c.id)}
                className={`gx-btn whitespace-nowrap ${
                  comp?.id === c.id ? "gx-btn-primary" : "gx-btn-secondary"
                }`}
              >
                {c.title}
                <span className="ml-1 text-[10px] opacity-75">{label(c.status)}</span>
              </button>
            ))}
          </div>

          {comp && <WorldCupPrizeMatrixPanel comp={comp} />}

          {comp && !entry && (
            <Panel
              title={`${comp.title} · ${comp.season_label} (${label(comp.format_type)} · ${label(comp.age_band)})`}
              testid="national-comp-panel"
            >
              <EnterForm comp={comp} onDone={() => setTick(tick + 1)} />
            </Panel>
          )}

          {comp && entry && (
            <>
              <NationalManagerPanel
                entryId={entry.id}
                refreshKey={tick}
                onHired={() => setTick((t) => t + 1)}
              />
              <div className="grid gap-6 lg:grid-cols-12">
                <EntryRoster
                  comp={comp}
                  entryId={entry.id}
                  refreshKey={tick}
                  basket={basket}
                  onClearBasket={() => setBasket([])}
                  onRented={onRented}
                />
                <AutoBuild comp={comp} entry={entry} onRented={onRented} />
              </div>
              <RentalPool
                comp={comp}
                entry={entry}
                onRented={onRented}
                basket={basket}
                onToggleBasket={toggleBasketPlayer}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
