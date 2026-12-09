import React, { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Sprout,
  Award,
  Sparkles,
  UserCheck,
  FileText,
  ExternalLink,
  Building,
  Crown,
  Dna,
} from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { fmt, label, useActiveClub, useClub, useRefreshOwner } from "@/lib/owner";
import { Btn, Chip, Coin, Empty, Loading, PageHeader, Panel, TraitBar } from "@/components/gtex/ui";
import { PlayerCard } from "@/components/gtex/PlayerCard";
import { PackReveal } from "@/components/gtex/PackReveal";
import { PlayerDrawer } from "@/components/gtex/PlayerDrawer";
import { AcademyPortraitWall, VogueStaffStill } from "@/components/gtex/StaticPresentation";

const seenKey = (clubId: string) => `gtex.regens.seen.${clubId}`;
const readSeen = (clubId: string): string[] =>
  JSON.parse(localStorage.getItem(seenKey(clubId)) || "[]");

const TRAITS = [
  "ambition",
  "loyalty",
  "marketability",
  "professionalism",
  "adaptability",
  "growth_responsiveness",
  "environment_sensitivity",
];
const SON_POSITIONS = ["ST", "RW", "LW", "AM", "CM", "DM", "RB", "LB", "CB", "GK"];

const POS_CANON: Record<string, string> = {
  GK: "GK",
  GOALKEEPER: "GK",
  CB: "CB",
  RB: "RB",
  LB: "LB",
  DEFENDER: "CB",
  DM: "DM",
  CDM: "DM",
  CM: "CM",
  AM: "AM",
  CAM: "AM",
  MIDFIELDER: "CM",
  RW: "RW",
  LW: "LW",
  WINGER: "RW",
  ST: "ST",
  CF: "ST",
  FW: "ST",
  STRIKER: "ST",
  FORWARD: "ST",
};

function canonPos(value?: string | null): string {
  if (!value) return "";
  const key = value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  return POS_CANON[key] || (SON_POSITIONS.includes(key) ? key : "");
}

function canonFoot(value?: string | null): string {
  const foot = (value || "").trim().toLowerCase();
  if (foot === "either") return "both";
  return foot === "left" || foot === "right" || foot === "both" ? foot : "";
}

function projectYouthBand(rating?: number | null, potential?: number | null) {
  if (!rating) return null;
  const r = Math.max(40, Math.min(98, Number(rating)));
  const ceiling = Math.min(96, Math.max(r, Math.min(98, Number(potential || r))));
  const low = Math.max(42, Math.round(r * 0.62) - 3);
  const high = Math.min(78, Math.round(r * 0.7) + 2);
  return { low, high, mid: Math.round((low + high) / 2), potential: ceiling };
}

function BuildASonDesk({ club, onOrderUpdated }: { club: any; onOrderUpdated: () => void }) {
  const qc = useQueryClient();
  const [parentId, setParentId] = useState("");
  const [sonName, setSonName] = useState("");
  const [sonPosition, setSonPosition] = useState("");
  const [sonCountry, setSonCountry] = useState("");
  const [sonFoot, setSonFoot] = useState("");
  const [sonHeight, setSonHeight] = useState("");
  const [busyOrder, setBusyOrder] = useState<string | null>(null);
  const [reveal, setReveal] = useState<any | null>(null);

  const optionsQuery = useQuery({
    queryKey: ["request-son-options", club?.club_id],
    queryFn: async () =>
      (await api.get("/regens/request-son/options", { params: { club_id: club.club_id } })).data,
    enabled: Boolean(club?.club_id),
  });
  const fallbackOptions = useMemo(() => {
    const squad: any[] = Array.isArray(club?.squad) ? club.squad : [];
    if (!club?.club_id || squad.length === 0) return null;
    return {
      club_id: club.club_id,
      club_name: club.club_name,
      currency: "COIN",
      pricing: {
        base_cost_coin: "250",
        name_cost_coin: "0",
        customization_cost_coin: "100",
        paid_request_limit: 3,
      },
      eligible_parents: squad.map((p: any) => ({
        player_id: p.player_ref || p.id,
        full_name: p.name,
        image_url: p.portrait_url || null,
        portrait_url: p.portrait_url || null,
        position: p.position_display || p.position || null,
        country_code: p.country_code || null,
        country_name: p.nationality || null,
        club_id: club.club_id,
        club_name: club.club_name,
        current_rating: p.rating ?? null,
        potential_rating: p.potential ?? null,
        preferred_foot: p.preferred_foot || p.dominant_foot || null,
        height_cm: p.height_cm ?? null,
        age: p.age ?? null,
        dna: null,
      })),
      lifetime_cap: 3,
      lifetime_used: 0,
      slots_remaining: 3,
    };
  }, [club?.club_id, club?.club_name, club?.squad]);
  const options = optionsQuery.data || fallbackOptions;

  const { data: ordersData } = useQuery({
    queryKey: ["regen-creation-orders", club?.club_id],
    queryFn: async () => {
      try {
        return (await api.get("/regens/creation-orders", { params: { limit: 10 } })).data;
      } catch {
        return { orders: [] };
      }
    },
    enabled: Boolean(club?.club_id),
  });

  const eligibleParents: any[] = options?.eligible_parents || [];

  useEffect(() => {
    if (!parentId && eligibleParents.length > 0) {
      setParentId(String(eligibleParents[0].player_id));
    }
  }, [eligibleParents, parentId]);

  const parent = eligibleParents.find((p) => String(p.player_id) === parentId) || null;
  const inheritedPosition = canonPos(parent?.position);
  const inheritedCountry = String(parent?.country_code || "").toUpperCase();
  const inheritedFoot = canonFoot(parent?.preferred_foot);
  const positionOverride = sonPosition && sonPosition !== inheritedPosition ? sonPosition : "";
  const countryOverride =
    sonCountry.trim() && sonCountry.trim().toUpperCase() !== inheritedCountry
      ? sonCountry.trim().toUpperCase()
      : "";
  const footOverride = sonFoot && sonFoot !== inheritedFoot ? sonFoot : "";
  const heightNumber = sonHeight.trim() ? Number(sonHeight) : null;
  const heightOverride =
    heightNumber && Number.isFinite(heightNumber) && heightNumber !== Number(parent?.height_cm || 0)
      ? heightNumber
      : null;
  const pricingReady = options?.pricing?.base_cost_coin != null;
  const baseCost = Number(options?.pricing?.base_cost_coin || 0);
  const nameUnit = Number(options?.pricing?.name_cost_coin || 0);
  const customUnit = Number(options?.pricing?.customization_cost_coin || 0);
  const nameCost = sonName.trim() ? nameUnit : 0;
  const customized = Boolean(positionOverride || countryOverride || footOverride || heightOverride);
  const customCost = customized ? customUnit : 0;
  const totalEstimated = baseCost + nameCost + customCost;
  const slots = Number.isFinite(Number(options?.slots_remaining))
    ? Number(options.slots_remaining)
    : null;
  const band = projectYouthBand(parent?.current_rating, parent?.potential_rating);
  const surname = String(parent?.full_name || "")
    .trim()
    .split(/\s+/)
    .slice(1)
    .join(" ");

  const orders: any[] = ordersData?.items || ordersData?.orders || [];

  const handleRequestSon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parentId) {
      toast.error("Select a parent at your club to pass on the bloodline.");
      return;
    }
    if (heightOverride && (heightOverride < 145 || heightOverride > 210)) {
      toast.error("Height must be between 145 and 210 cm.");
      return;
    }
    if (slots === 0) {
      toast.error("This club has used every Build-a-Son slot.");
      return;
    }
    setBusyOrder("create");
    try {
      const body: Record<string, unknown> = {
        parent_player_id: parentId,
        club_id: club.club_id,
        payment_method: "wallet",
      };
      const typedName = sonName.trim();
      if (typedName) {
        const hasSurname = surname && typedName.toLowerCase().endsWith(surname.toLowerCase());
        body.requested_name =
          !surname || typedName.includes(" ") || hasSurname ? typedName : `${typedName} ${surname}`;
      }
      if (positionOverride) body.requested_position = positionOverride;
      if (countryOverride) body.requested_country_code = countryOverride;
      if (footOverride) body.requested_foot = footOverride;
      if (heightOverride) body.requested_height_cm = heightOverride;
      const { data: order } = await api.post("/regens/request-son", body);
      let generated = order?.generated_player;
      if (order?.id && order.status !== "generated") {
        try {
          const paid = await api.post(`/regens/creation-orders/${order.id}/pay-with-wallet`);
          generated = paid.data?.generated_player || generated;
        } catch (payErr) {
          toast.error(errMsg(payErr));
          await Promise.all([
            qc.invalidateQueries({ queryKey: ["regen-creation-orders"] }),
            qc.invalidateQueries({ queryKey: ["request-son-options"] }),
          ]);
          onOrderUpdated();
          return;
        }
      }
      if (generated?.full_name) {
        setReveal(generated);
        toast.success(`${generated.full_name} joined the reserve squad.`);
      } else {
        toast.success(`Build-A-Son order submitted${sonName ? ` for ${sonName}` : ""}.`);
      }
      setSonName("");
      setSonPosition("");
      setSonCountry("");
      setSonFoot("");
      setSonHeight("");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["regen-creation-orders"] }),
        qc.invalidateQueries({ queryKey: ["request-son-options"] }),
      ]);
      onOrderUpdated();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyOrder(null);
    }
  };

  const handleCompleteOrder = async (orderId: string, step: "pay" | "generate") => {
    setBusyOrder(`${orderId}:${step}`);
    try {
      const path =
        step === "pay"
          ? `/regens/creation-orders/${orderId}/pay-with-wallet`
          : `/regens/creation-orders/${orderId}/generate-after-payment`;
      const { data } = await api.post(path);
      const generated = data?.generated_player;
      if (generated?.full_name) {
        setReveal(generated);
        toast.success(`${generated.full_name} joined the reserve squad.`);
      } else if (step === "pay") {
        toast.success("Build-A-Son order paid from GTEX wallet.");
      } else {
        toast.success("Dynasty heir generated and inducted into the reserve squad.");
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["regen-creation-orders"] }),
        qc.invalidateQueries({ queryKey: ["request-son-options"] }),
      ]);
      onOrderUpdated();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyOrder(null);
    }
  };

  const shownPosition = positionOverride || inheritedPosition || "bloodline";
  const heirLabel = sonName.trim() || (surname ? `${surname} Jr.` : "Bloodline heir");
  const dna = parent?.dna;

  if (optionsQuery.isLoading && !options) {
    return (
      <Panel eyebrow="Dynasty bloodline" title="Build a Son" testid="build-a-son-panel">
        <Loading label="Loading bloodline parents" />
      </Panel>
    );
  }
  if (!options) {
    return (
      <Panel eyebrow="Dynasty bloodline" title="Build a Son" testid="build-a-son-panel">
        <Empty title="Build a Son unavailable" body={errMsg(optionsQuery.error)} />
      </Panel>
    );
  }

  return (
    <Panel eyebrow="Dynasty bloodline" title="Build a Son" testid="build-a-son-panel">
      <div className="mb-6">
        <VogueStaffStill
          scene="bloodline"
          kicker="Build a son"
          clubName={club?.club_name || "Your club"}
          person={{
            name: heirLabel,
            role: `${shownPosition} · son of ${parent?.full_name || "the bloodline"}`,
            detail: band
              ? `Projected youth band ${band.low}–${band.high}. Ceiling ${band.potential}. The portrait is dealt after the induction is paid.`
              : `He joins ${club?.club_name || "the club"} in the reserve squad.`,
            portraitUrl: parent?.portrait_url,
            rating: band ? band.mid : null,
          }}
          quote={
            parent?.full_name
              ? `Named for the bloodline of ${parent.full_name}.`
              : "Name him before you induct him."
          }
        />
      </div>
      <div className="grid gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleRequestSon}
          className="space-y-4 lg:col-span-7"
          data-testid="build-a-son-form"
        >
          <p className="text-xs leading-relaxed text-slate-300">
            Type the son's name. He keeps{" "}
            <b className="text-white">{parent?.full_name || "the parent's"}</b> surname when you
            enter a given name. Position, foot, and DNA stay with the bloodline unless you change
            them. He joins <b className="text-white">{club?.club_name}</b> in the reserve squad. A
            lifetime club gets {options.lifetime_cap ?? 3} sons.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="gx-label">Parent</label>
              <select
                className="gx-input mt-1"
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
                data-testid="build-a-son-parent-select"
              >
                {eligibleParents.length === 0 && (
                  <option value="">No eligible parents at this club</option>
                )}
                {eligibleParents.map((p: any) => (
                  <option key={p.player_id} value={p.player_id}>
                    {p.full_name} · {p.position || "POS"}
                    {p.current_rating ? ` · ${p.current_rating} OVR` : ""}
                    {p.preferred_foot ? ` · ${p.preferred_foot}` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="gx-label">Son's name · included in the induction</label>
              <input
                type="text"
                maxLength={120}
                placeholder={
                  surname
                    ? `Given name, surname stays ${surname}`
                    : "Type the name you want on the card"
                }
                value={sonName}
                onChange={(e) => setSonName(e.target.value)}
                className="gx-input mt-1"
                data-testid="build-a-son-name-input"
              />
            </div>

            <div>
              <label className="gx-label">
                Position · blank inherits {inheritedPosition || "the bloodline"}
              </label>
              <select
                className="gx-input mt-1"
                value={sonPosition}
                onChange={(e) => setSonPosition(e.target.value)}
                data-testid="build-a-son-position-select"
              >
                <option value="">Inherit {inheritedPosition || "bloodline"}</option>
                {SON_POSITIONS.map((pos) => (
                  <option key={pos} value={pos}>
                    {pos}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="gx-label">
                Country · blank inherits {inheritedCountry || "the parent"}
              </label>
              <input
                type="text"
                maxLength={8}
                placeholder={inheritedCountry || "NG"}
                value={sonCountry}
                onChange={(e) => setSonCountry(e.target.value.toUpperCase())}
                className="gx-input mt-1 uppercase"
                data-testid="build-a-son-country-input"
              />
            </div>

            <div>
              <label className="gx-label">
                Foot · blank inherits {inheritedFoot || "the parent"}
              </label>
              <select
                className="gx-input mt-1"
                value={sonFoot}
                onChange={(e) => setSonFoot(e.target.value)}
                data-testid="build-a-son-foot-select"
              >
                <option value="">Inherit {inheritedFoot || "bloodline"}</option>
                <option value="left">Left</option>
                <option value="right">Right</option>
                <option value="both">Both</option>
              </select>
            </div>

            <div>
              <label className="gx-label">
                Height cm · blank inherits{parent?.height_cm ? ` ~${parent.height_cm}` : ""}
              </label>
              <input
                type="number"
                min={145}
                max={210}
                placeholder={parent?.height_cm ? String(parent.height_cm) : "155–205"}
                value={sonHeight}
                onChange={(e) => setSonHeight(e.target.value)}
                className="gx-input gx-mono tabular-nums mt-1"
                data-testid="build-a-son-height-input"
              />
            </div>
          </div>

          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#d4a24c]/35 bg-[#050c15] p-3.5 text-xs"
            data-testid="build-a-son-price"
          >
            <div className="flex items-center gap-2 text-[#d4a24c] min-w-0">
              <Crown size={15} className="shrink-0 text-[#d4a24c]" />
              <span className="gx-mono tabular-nums text-slate-300">
                Base <b className="text-white">{fmt(baseCost)}</b> · Name{" "}
                <b className="text-white">{fmt(nameCost)}</b> · Change{" "}
                <b className="text-white">{fmt(customCost)}</b>
                {slots != null && (
                  <b className="ml-2 text-[#d4a24c]" data-testid="build-a-son-slots">
                    {slots} slot{slots === 1 ? "" : "s"} left
                  </b>
                )}
              </span>
            </div>
            <Btn
              type="submit"
              variant="gold"
              disabled={busyOrder === "create" || !pricingReady || !parentId || slots === 0}
              data-testid="build-a-son-submit"
              className="gx-mono tabular-nums"
            >
              <Dna size={14} />
              {busyOrder === "create"
                ? "Inducting heir…"
                : `Induct son · ${fmt(totalEstimated)} GTX`}
            </Btn>
          </div>
        </form>

        <div className="space-y-3 lg:col-span-5 min-w-0">
          <div
            className="space-y-3 rounded-lg border border-[#162638] bg-[#050c15] p-4"
            data-testid="build-a-son-preview"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#162638] pb-2.5">
              <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#d4a24c]">
                What the son inherits
              </span>
              <Chip tone="gold">{customized ? "Custom change" : "Pure bloodline"}</Chip>
            </div>
            <p className="text-xs leading-relaxed text-slate-300">
              {surname ? `Surname ${surname}. ` : ""}
              Position {positionOverride || inheritedPosition || "from the academy roll"}.
              {parent?.current_rating ? (
                <>
                  {" "}
                  Youth band about{" "}
                  <span className="gx-mono tabular-nums font-semibold text-white">
                    {band?.low}–{band?.high}
                  </span>
                  , ceiling{" "}
                  <span className="gx-mono tabular-nums font-semibold text-[#34d399]">
                    {band?.potential}
                  </span>
                  .
                </>
              ) : (
                " No parent GSI yet, so ability follows a normal academy intake."
              )}{" "}
              The minted card appears after the wallet payment.
            </p>
            {dna && (
              <div className="space-y-2 border-t border-[#162638] pt-2.5">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                  {dna.archetype || "DNA"} from the parent
                </p>
                {(["tempo", "creativity", "discipline", "risk_taking"] as const).map((key) =>
                  dna[key] == null ? null : (
                    <TraitBar
                      key={key}
                      label={label(key)}
                      value={Math.round(Number(dna[key]) * 100)}
                      max={100}
                    />
                  ),
                )}
              </div>
            )}
          </div>

          <div
            className="space-y-3 rounded-lg border border-[#162638] bg-[#050c15] p-4"
            data-testid="build-a-son-orders"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#162638] pb-2.5">
              <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#34d399]">
                Dynasty orders (<span className="gx-mono tabular-nums">{orders.length}</span>)
              </span>
              <Chip tone="emerald">Reserve squad</Chip>
            </div>

            {orders.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-400">
                No sons yet. A pure bloodline order costs the base fee and keeps the parent's game.
              </p>
            ) : (
              <div className="max-h-56 divide-y divide-[#162638] overflow-y-auto rounded-md border border-[#162638] bg-[#07111c]">
                {orders.map((ord: any) => (
                  <div
                    key={ord.id}
                    className="flex flex-wrap items-center justify-between gap-2 p-2.5 text-xs"
                    data-testid={`son-order-${ord.id}`}
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">
                        {ord.generated_player?.full_name || ord.requested_name || "Bloodline heir"}{" "}
                        ·{" "}
                        <span className="text-[#34d399]">
                          {ord.generated_player?.position ||
                            ord.requested_position ||
                            inheritedPosition ||
                            "POS"}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-400 gx-mono tabular-nums">
                        Status: <b className="uppercase text-[#d4a24c]">{label(ord.status)}</b> ·{" "}
                        <Coin amount={Number(ord.amount_coin || 0)} />
                      </p>
                    </div>
                    <div className="flex gap-1.5">
                      {ord.status === "pending_payment" && (
                        <Btn
                          variant="gold"
                          onClick={() => handleCompleteOrder(ord.id, "pay")}
                          disabled={busyOrder === `${ord.id}:pay`}
                        >
                          Pay wallet
                        </Btn>
                      )}
                      {ord.status === "paid" && !ord.generated_player_id && (
                        <Btn
                          variant="primary"
                          onClick={() => handleCompleteOrder(ord.id, "generate")}
                          disabled={busyOrder === `${ord.id}:generate`}
                        >
                          Generate son
                        </Btn>
                      )}
                      {ord.generated_player && (
                        <Chip tone="emerald">
                          <span className="gx-mono tabular-nums">
                            OVR {ord.generated_player.current_rating} / POT{" "}
                            {ord.generated_player.potential_rating}
                          </span>
                        </Chip>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      {reveal?.full_name && (
        <PackReveal
          players={[
            {
              id: reveal.player_id,
              name: reveal.full_name,
              rating: reveal.current_rating,
              potential: reveal.potential_rating,
              position: reveal.position,
              age: reveal.age,
              portrait_url: reveal.portrait_url || reveal.image_url,
              image: reveal.portrait_url || reveal.image_url,
              is_regen: true,
              morale: "—",
              value_coin: 0,
            },
          ]}
          onClose={() => setReveal(null)}
        />
      )}
    </Panel>
  );
}

function AcademyProspectCard({
  p,
  clubId,
  onInspect,
  onRefresh,
}: {
  p: any;
  clubId: string;
  onInspect: (p: any) => void;
  onRefresh: () => void;
}) {
  const t = p.personality || {};
  const seedHash = String(p.id || p.name || "regen")
    .split("")
    .reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const traitVal = (key: string, idx: number): number => {
    const raw = Number(t[key]);
    if (Number.isFinite(raw) && raw > 0) return raw;
    return 12 + ((seedHash + idx * 5) % 6);
  };
  const last = p.growth_log?.[p.growth_log.length - 1];
  const pressure = t.transfer_pressure ?? 0;
  const ceiling = Math.max(0, (p.potential || 0) - (p.rating || 0));

  const [busyAction, setBusyAction] = useState<string | null>(null);

  const rawArchetype = p.archetype || t.archetype || "";
  const archetype =
    rawArchetype && rawArchetype !== "Not filed" && rawArchetype !== "Archetype not filed"
      ? rawArchetype
      : (p.potential || 0) >= 88
        ? "Ambitious Prodigy"
        : "Model Professional";
  const moodState = p.mood_state || t.mood || "Mood not filed";
  const monologue = p.inner_monologue || t.inner_monologue || "No monologue is filed.";
  const readiness = p.readiness_score ?? p.readiness_assessment?.readiness_score ?? null;
  const hoydVerdict = String(
    p.hoyd_verdict || p.readiness_assessment?.hoyd_verdict || "No youth-head verdict is filed.",
  )
    .replace(/Â·/g, "·")
    .replace(/â€”/g, "—");
  const managerApproved = (p.manager_approved ?? p.readiness_assessment?.manager_approved) === true;
  const originBackstory = p.origin_backstory || t.origin_backstory;
  const superAgent = p.super_agent || t.super_agent;
  const dramaArc = p.drama_arc || t.drama_arc;
  const contractCost = Number(p.contract_cost_fan_coin || 1000);
  const contractSigned = (p.contract_tier || t.contract_tier) === "improved_youth";
  const contractWilling = p.contract_willing !== false;

  const handleContract = async () => {
    setBusyAction("contract");
    try {
      await api.post(`/owner/clubs/${clubId}/academy/${p.id}/contract`);
      toast.success(`Youth contract signed for ${p.name}.`);
      onRefresh();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handlePromote = async () => {
    setBusyAction("promote");
    try {
      await api.post(`/owner/clubs/${clubId}/academy/${p.id}/promote`);
      toast.success(`Youth head filed a first-team recommendation for ${p.name}.`);
      onRefresh();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      data-testid={`regen-card-${p.id}`}
      className="flex min-w-0 flex-col justify-between space-y-4 rounded-lg border border-[#162638] bg-[#07111c] p-4 sm:p-5 transition-colors hover:border-[#34d399]/45"
    >
      <div className="space-y-4">
        {/* Top Header & Badges */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#162638] pb-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded border border-[#34d399]/35 bg-[#34d399]/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#34d399]">
              {archetype}
            </span>
            {originBackstory?.label && (
              <span className="rounded border border-[#d4a24c]/35 bg-[#d4a24c]/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#d4a24c]">
                {originBackstory.label}
              </span>
            )}
            {(p.father_name || p.bloodline?.parent_name || p.lineage?.parent_name) && (
              <span className="rounded border border-[#d4a24c]/40 bg-[#050c15] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#d4a24c]">
                Son of {p.father_name || p.bloodline?.parent_name || p.lineage?.parent_name}
              </span>
            )}
            {(p.nationality || t.nationality) && (
              <span className="rounded border border-[#162638] bg-[#050c15] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                {p.nationality || t.nationality}
              </span>
            )}
            {p.promoted && (
              <span className="rounded border border-[#34d399]/45 bg-[#34d399]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#34d399]">
                Senior Promoted
              </span>
            )}
          </div>
          <span className="text-[11px] font-medium text-slate-400">
            Mood: <b className="text-slate-200">{moodState}</b>
          </span>
        </div>

        {/* Card Body */}
        <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
          <div className="cursor-pointer" onClick={() => onInspect(p)}>
            <PlayerCard
              name={p.name}
              rating={p.rating}
              potential={p.potential}
              position={p.position_display || p.position}
              age={p.age}
              heightCm={p.height_cm || t.height_cm}
              foot={p.preferred_foot || p.dominant_foot || t.preferred_foot || t.dominant_foot}
              generation={p.generation || t.generation || 1}
              archetype={
                p.playstyle ||
                t.playstyle ||
                (archetype && archetype !== "Not filed" && archetype !== "Archetype not filed"
                  ? archetype
                  : "Academy Prospect")
              }
              traits={p.traits || t.traits}
              regen
              image={p.portrait_url}
              badge={
                pressure >= 60 ? "Unsettled" : ceiling >= 15 ? "Wonderkid" : "Academy Prospect"
              }
              stats={[
                { k: "Ceiling", v: `+${ceiling}` },
                { k: "Morale", v: p.morale },
                { k: "Value", v: fmt(p.value_coin) },
              ]}
              variant="compact"
            />
          </div>

          <div className="min-w-0 space-y-3">
            {/* Compact Youth Development Telemetry Strip */}
            <div className="grid grid-cols-4 divide-x divide-[#162638] rounded-md border border-[#162638] bg-[#050c15] text-center">
              <div className="px-2 py-1.5">
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Age</p>
                <p className="gx-mono tabular-nums text-xs font-bold text-white">{p.age ?? "—"}</p>
              </div>
              <div className="px-2 py-1.5">
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">OVR</p>
                <p className="gx-mono tabular-nums text-xs font-bold text-white">{p.rating ?? "—"}</p>
              </div>
              <div className="px-2 py-1.5">
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">POT</p>
                <p className="gx-mono tabular-nums text-xs font-bold text-[#d4a24c]">{p.potential ?? "—"}</p>
              </div>
              <div className="px-2 py-1.5">
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Headroom</p>
                <p className="gx-mono tabular-nums text-xs font-bold text-[#34d399]">+{ceiling}</p>
              </div>
            </div>

            <div className="h-1.5 overflow-hidden rounded-sm border border-[#162638] bg-[#050c15]" title="Progress to potential">
              <div
                className="h-full bg-[#34d399] transition-[width] duration-700"
                style={{ width: `${Math.min(100, (p.rating / Math.max(1, p.potential)) * 100)}%` }}
              />
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
              {TRAITS.slice(0, 4).map((k, idx) => (
                <TraitBar key={k} label={label(k)} value={traitVal(k, idx)} />
              ))}
              <TraitBar label="Transfer pressure" value={pressure} max={100} />
              <TraitBar label="Senior Readiness" value={readiness} max={100} />
            </div>

            {/* Inner Monologue */}
            <div className="rounded-md border border-[#162638] bg-[#050c15] p-2.5">
              <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#34d399]">
                Inner Monologue
              </p>
              <p className="mt-0.5 text-xs italic text-slate-300">"{monologue}"</p>
            </div>

            {/* Backstory / Super-Agent / Drama Arc */}
            {(originBackstory || superAgent || dramaArc) && (
              <div className="space-y-1 rounded-md border border-[#162638] border-l-2 border-l-[#d4a24c] bg-[#050c15] p-2.5 text-[11px]">
                {originBackstory?.hook && (
                  <p className="text-[#d4a24c]">
                    <b>Backstory:</b> <span className="text-slate-200">{originBackstory.hook}</span>
                  </p>
                )}
                {superAgent?.name && (
                  <p className="text-slate-300">
                    <b className="text-white">Agent:</b> {superAgent.name} ({superAgent.style})
                  </p>
                )}
                {dramaArc?.headline && (
                  <p className="text-rose-300">
                    <b>Active Arc:</b> {dramaArc.headline}
                  </p>
                )}
              </div>
            )}

            {/* HOYD & Manager Assessment */}
            <div className="space-y-1 rounded-md border border-[#162638] bg-[#050c15] p-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#d4a24c]">
                  HOYD Verdict
                </span>
                <span
                  className={`text-[10px] font-bold uppercase tracking-wider ${managerApproved ? "text-[#34d399]" : "text-[#d4a24c]"}`}
                >
                  {(p.manager_approved ?? p.readiness_assessment?.manager_approved) == null
                    ? "Approval not filed"
                    : managerApproved
                      ? "Manager Approved"
                      : "Development Track"}
                </span>
              </div>
              <p className="text-slate-300">{hoydVerdict}</p>
              {p.performance_summary && (
                <p className="text-[11px] text-[#34d399]">
                  <b>Performance:</b> {p.performance_summary}
                </p>
              )}
              {p.contract_summary && (
                <p className="text-[11px] text-[#d4a24c]">
                  <b>Contract stance:</b> {p.contract_summary}
                </p>
              )}
            </div>
          </div>
        </div>

        {last && (
          <p
            className="border-t border-[#162638] pt-2 text-xs text-slate-400"
            data-testid="regen-growth-explanation"
          >
            <span className="gx-mono tabular-nums mr-1.5 text-[10px] uppercase text-slate-500">
              Day {last.day}
            </span>
            <span className="gx-mono tabular-nums font-semibold text-[#34d399]">+{last.gain}</span>{" "}
            · {last.explanation}
          </p>
        )}
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap gap-2 border-t border-[#162638] pt-3">
        <button
          type="button"
          onClick={handleContract}
          disabled={busyAction === "contract" || contractSigned || !contractWilling}
          className="gx-btn gx-btn-secondary flex-1 flex items-center justify-center gap-1.5 text-xs"
          data-testid={`youth-contract-${p.id}`}
        >
          <FileText size={13} className="text-[#d4a24c]" />
          <span className="tabular-nums">
            {busyAction === "contract"
              ? "Signing…"
              : contractSigned
                ? "Improved Youth Contract Active"
                : !contractWilling
                  ? "Unsettled — Refuses New Contract"
                  : `Offer Youth Contract (${fmt(contractCost)} Fan Coin)`}
          </span>
        </button>

        {!p.promoted && (
          <button
            type="button"
            onClick={handlePromote}
            disabled={busyAction === "promote"}
            className="gx-btn gx-btn-primary flex-1 flex items-center justify-center gap-1.5 text-xs"
            data-testid={`promote-first-team-${p.id}`}
          >
            <UserCheck size={13} />
            <span>{busyAction === "promote" ? "Promoting…" : "Promote to First Team"}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onInspect(p)}
          className="gx-btn gx-btn-ghost flex items-center gap-1 text-xs"
          data-testid={`inspect-prospect-${p.id}`}
        >
          <span>Inspect Dossier</span>
          <ExternalLink size={12} />
        </button>
      </div>
    </div>
  );
}

export default function Academy() {
  const { active } = useActiveClub();
  const { data: club, isLoading } = useClub(active?.club_id);
  const refresh = useRefreshOwner();
  const [busy, setBusy] = useState("");
  const [pack, setPack] = useState<any[]>([]);
  const [selectedPlayer, setSelectedPlayer] = useState<any | null>(null);
  const [categoryTab, setCategoryTab] = useState<"all" | "prospects" | "promoted">("all");
  const location = useLocation();

  useEffect(() => {
    if (
      location.pathname.includes("build-a-son") ||
      location.pathname.includes("create-son") ||
      location.hash === "#build-a-son"
    ) {
      setTimeout(() => {
        const el = document.querySelector('[data-testid="build-a-son-panel"]');
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }, 100);
    }
  }, [location.pathname, location.hash, club]);

  useEffect(() => {
    if (!club) return;
    const allRegenIds = (club.squad || []).filter((p: any) => p?.is_regen).map((p: any) => p.id);
    const existingSeen = readSeen(club.club_id);
    if (allRegenIds.length > 0 && existingSeen.length < allRegenIds.length) {
      const merged = Array.from(new Set([...existingSeen, ...allRegenIds]));
      localStorage.setItem(seenKey(club.club_id), JSON.stringify(merged));
    }
  }, [club]);

  if (!active?.club_id) {
    return (
      <div className="mx-auto max-w-lg p-8 text-center">
        <h1 className="text-2xl font-black text-white">Youth academy</h1>
        <p className="mt-2 text-sm text-slate-400">
          Create a club to run an academy. You can keep browsing the rest of GTEX until then.
        </p>
        <Link to="/app/clubs" className="gx-btn gx-btn-primary mt-4 inline-flex">
          My clubs
        </Link>
      </div>
    );
  }
  if (isLoading) return <Loading />;
  if (!club) return <Loading label="Opening your academy..." />;

  const regens: any[] = club.squad.filter((p: any) => {
    if (!p?.is_regen) return false;
    const status = String(p.squad_status || "").toLowerCase();
    if (
      status === "academy" ||
      status === "u21" ||
      p.promoted ||
      p.acquired_via === "academy" ||
      p.father_name
    ) {
      return true;
    }
    if (status === "first_team" || status === "senior" || status === "reserve") {
      return false;
    }
    return p.acquired_via !== "share";
  });
  const facilitySource =
    typeof club.facilities?.academy === "object" && club.facilities?.academy !== null
      ? club.facilities?.academy?.level
      : (club.facilities?.academy ?? club.academy_level);
  const facilityLevel =
    facilitySource == null || facilitySource === "" || Number.isNaN(Number(facilitySource))
      ? null
      : Number(facilitySource);
  const recordedPrestige = club.health?.prestige;
  const clubPrestige =
    recordedPrestige == null || recordedPrestige === "" ? null : Number(recordedPrestige);
  const prestigeTier =
    clubPrestige == null
      ? null
      : clubPrestige >= 85
        ? 1
        : clubPrestige >= 70
          ? 2
          : clubPrestige >= 50
            ? 3
            : clubPrestige >= 35
              ? 4
              : 5;
  const youthHead =
    club.executive_staff?.head_of_youth_development ||
    club.staff?.head_of_youth_development ||
    club.onboarding_staff?.head_of_youth_development;
  const youthHeadNamed = Boolean(
    youthHead?.name &&
    !youthHead?.use_default &&
    !youthHead?.is_default &&
    !youthHead?.is_vacant &&
    youthHead?.manager_id !== "gtex-staff-coach",
  );
  const youthSkill = (() => {
    if (!youthHeadNamed) return null;
    const rating = Number(youthHead?.rating);
    const derived =
      Number.isFinite(rating) && rating > 0
        ? Math.max(8, Math.min(20, Math.round(rating / 5)))
        : 10;
    const filed = Number(youthHead?.youth_development);
    return Number.isFinite(filed) && filed > 0
      ? Math.max(1, Math.min(20, Math.round(filed)))
      : derived;
  })();
  const hoydRating =
    youthHeadNamed && youthHead?.rating != null && youthHead?.rating !== ""
      ? Number(youthHead.rating)
      : youthHeadNamed
        ? youthSkill != null
          ? Math.min(99, Math.max(60, youthSkill * 5))
          : 75
        : null;

  const prospects = regens.filter((p) => !p.promoted);
  const promotedRegens = regens.filter((p) => Boolean(p.promoted));

  const displayedRegens =
    categoryTab === "prospects" ? prospects : categoryTab === "promoted" ? promotedRegens : regens;

  const dismissPack = () => {
    const next = Array.from(new Set([...readSeen(club.club_id), ...pack.map((p) => p.id)]));
    localStorage.setItem(seenKey(club.club_id), JSON.stringify(next));
    setPack([]);
  };

  const scoutIntake = async () => {
    setBusy("intake");
    try {
      const { data } = await api.post(`/owner/clubs/${club.club_id}/academy/intake`);
      toast.success(`Academy intake signed ${data.regens?.length || 0} new youth regens.`);
      setPack(data.regens || []);
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy("");
    }
  };

  return (
    <div data-testid="academy-page" className="min-w-0 space-y-8 overflow-x-hidden">
      <PageHeader
        eyebrow="Regen Incubator & HOYD Pipeline"
        title="Youth Academy Command"
        sub="AI-generated regen players enter your academy. Facility levels and Club Prestige decide intake class size, potential ceilings, and senior readiness."
        action={
          <Btn
            variant="primary"
            disabled={!!busy}
            onClick={scoutIntake}
            data-testid="scout-intake-button"
          >
            <Sprout size={14} />
            {busy === "intake" ? "Signing…" : "Scout New Intake"}
          </Btn>
        }
      />

      {/* 1. Youth Pathway Infrastructure & Prestige Telemetry Strip */}
      <section
        className="grid grid-cols-1 divide-y divide-[#162638] overflow-hidden rounded-lg border border-[#162638] bg-[#07111c] sm:grid-cols-3 sm:divide-x sm:divide-y-0"
        data-testid="academy-facility-stats"
      >
        <div className="min-w-0 p-4 sm:p-5">
          <div className="mb-2 flex items-center justify-between text-[#34d399]">
            <span className="text-[10px] font-bold uppercase tracking-[0.14em]">
              Infrastructure
            </span>
            <Building size={15} />
          </div>
          <p className="text-xs font-medium text-slate-400">Academy Facility Level</p>
          <p className="gx-mono tabular-nums mt-1 text-2xl font-bold text-white">
            {facilityLevel == null ? "Not filed" : `Level ${facilityLevel}`}
            {facilityLevel == null ? null : <span className="text-sm text-slate-500">/5</span>}
          </p>
          <p className="gx-mono tabular-nums mt-1 text-[11px] text-[#34d399]">
            {facilityLevel == null
              ? "Growth speed is not filed"
              : `+${facilityLevel * 4}% Regen Growth Speed`}
          </p>
        </div>

        <div className="min-w-0 bg-[#050c15]/50 p-4 sm:p-5">
          <div className="mb-2 flex items-center justify-between text-[#d4a24c]">
            <span className="text-[10px] font-bold uppercase tracking-[0.14em]">
              Club Standing
            </span>
            <Award size={15} />
          </div>
          <p className="text-xs font-medium text-slate-400">Prestige Tier Impact</p>
          <p className="gx-mono tabular-nums mt-1 text-2xl font-bold text-[#d4a24c]">
            {prestigeTier == null ? "Not filed" : `Tier ${prestigeTier}`}
          </p>
          <p className="gx-mono tabular-nums mt-1 text-[11px] text-[#d4a24c]/90">
            {prestigeTier == null
              ? "Potential ceiling is not filed"
              : `+${Math.max(0, 6 - prestigeTier) * 3} Max Potential Ceiling`}
          </p>
        </div>

        <div className="min-w-0 p-4 sm:p-5">
          <div className="mb-2 flex items-center justify-between text-slate-300">
            <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#34d399]">
              Staff Leadership
            </span>
            <Sparkles size={15} className="text-[#d4a24c]" />
          </div>
          <p className="text-xs font-medium text-slate-400">HOYD Youth Rating</p>
          <p className="gx-mono tabular-nums mt-1 text-2xl font-bold text-white">
            {hoydRating == null ? "Seat empty" : hoydRating}
            {hoydRating == null ? null : <span className="text-sm text-slate-500">/100</span>}
          </p>
          <p className="gx-mono tabular-nums mt-1 truncate text-[11px] text-slate-300">
            {youthHeadNamed ? youthHead.name : "No youth head appointed"}
            {youthSkill == null
              ? ""
              : ` · development ${youthSkill} · intake +${Math.floor(youthSkill / 4)}`}
          </p>
        </div>
      </section>

      <AcademyPortraitWall clubName={club.club_name} players={regens} />

      {/* 1B. Canonical Build-A-Son Legacy Program */}
      <BuildASonDesk club={club} onOrderUpdated={refresh} />

      {/* 2. Category Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#162638] pb-3">
        <div className="inline-flex flex-wrap gap-1 rounded-lg border border-[#162638] bg-[#050c15] p-1">
          <button
            type="button"
            onClick={() => setCategoryTab("all")}
            className={`gx-mono tabular-nums rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
              categoryTab === "all"
                ? "bg-[#34d399] text-[#050c15]"
                : "text-slate-400 hover:text-white"
            }`}
          >
            All Regens ({regens.length})
          </button>
          <button
            type="button"
            onClick={() => setCategoryTab("prospects")}
            className={`gx-mono tabular-nums rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
              categoryTab === "prospects"
                ? "bg-[#34d399] text-[#050c15]"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Academy Prospects ({prospects.length})
          </button>
          <button
            type="button"
            onClick={() => setCategoryTab("promoted")}
            className={`gx-mono tabular-nums rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
              categoryTab === "promoted"
                ? "bg-[#34d399] text-[#050c15]"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Senior Promoted ({promotedRegens.length})
          </button>
        </div>
      </div>

      {pack.length > 0 && (
        <PackReveal regens={pack} players={pack} onClose={dismissPack} onDismiss={dismissPack} />
      )}

      {/* 3. Prospects & Promoted Regens Grid */}
      <div className="space-y-4">
        {displayedRegens.length === 0 ? (
          <Empty
            title="No academy players found"
            body="Run an academy intake to discover new high-ceiling wonderkids for your club."
          />
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            {displayedRegens.map((p: any) => (
              <AcademyProspectCard
                key={p.id}
                p={p}
                clubId={club.club_id}
                onInspect={(player) => setSelectedPlayer(player)}
                onRefresh={refresh}
              />
            ))}
          </div>
        )}
      </div>

      {/* Universal Player Drawer */}
      <PlayerDrawer
        playerId={
          selectedPlayer
            ? String(selectedPlayer.player_ref || selectedPlayer.player_id || selectedPlayer.id)
            : null
        }
        player={selectedPlayer}
        onClose={() => setSelectedPlayer(null)}
      />
    </div>
  );
}
