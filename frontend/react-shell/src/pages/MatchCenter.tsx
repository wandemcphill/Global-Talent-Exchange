import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Activity,
  Award,
  Camera,
  CheckCircle2,
  ChevronRight,
  Coins,
  Compass,
  Eye,
  Flame,
  Layers,
  Lightbulb,
  Megaphone,
  Mic,
  Radio,
  Shield,
  Sliders,
  Sparkles,
  Target,
  Tv,
  Users,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import { API, api, errMsg, tokens } from "@/lib/api";
import { useActiveClub, useRefreshOwner } from "@/lib/owner";
import { Btn, Chip, Loading, Panel } from "@/components/gtex/ui";
import { GtexSceneViewport } from "@/lib/3d/GtexSceneViewport";
import { PressRoomStage } from "@/components/gtex/PressRoomStage";
import { useMatchSpectatorStream } from "@/lib/3d/broadcast/useMatchSpectatorStream";
import {
  buildSpectatorFrameFromLiveSnapshot,
  buildSpectatorWsUrl,
} from "@/lib/3d/broadcast/spectatorContract";
import { useMatchFullTimeGovernance } from "@/lib/3d/broadcast/useMatchFullTimeGovernance";
import { loadFiveMinuteShowcaseFixture } from "@/lib/3d/broadcast/showcaseLoader";
import { HolographicPlayerCard } from "@/components/gtex/ApexWidgets";
import { MatchdayLineupBroadcast, type MatchdaySquadMember } from "@/components/gtex/MatchdayLineupBroadcast";
import { ClassicMatchFacts } from "@/pages/match-center/ClassicMatchBar";
import {
  highlightPictureKey,
  highlightPlaySeconds,
  highlightReel,
  isMatchHighlight,
  rememberPitchSample,
  serverHighlightSamples,
  type HighlightSample,
} from "@/pages/match-center/highlightPicture";
import { ClassicTouchline } from "@/pages/match-center/ClassicTouchline";
import { PrematchClassicFlow } from "@/pages/match-center/PrematchClassicFlow";
import { mapAuthoritativeTactics } from "@/lib/3d/broadcast/authoritativeTactics";
import {
  canonicalBroadcastPhase,
  canonicalStatus,
  isActiveCanonicalBroadcast,
  shouldPollMatchState,
} from "@/pages/match-center/broadcastLifecycle";
import { useSkin } from "@/lib/skin-engine";
import {
  MatchSponsorIdentificationBadge,
  SilentMatchBroadcastPanel,
  useMatchCommercialInventory,
} from "@/components/advertising/GtexMatchBroadcastAds";
import type { PublicBrandAd } from "@/lib/commercial/api";
import { CinematicGiftingEngine, type CinematicGiftEvent } from "@/lib/3d/gifting/CinematicGiftingEngine";
import {
  computeLiveXgTotals,
  deriveTouchlineNudge,
  deriveUniversalBroadcastPosition,
  extractShotMarkers,
  metricText,
  momentumAt,
  pitchSource,
  seekTime,
  stepReplayClock,
  suppliedCrest,
  type CardDetailSummary,
  type OffsideSnapshot,
  type PitchPlayer,
  type VarReviewSummary,
} from "@/match2d/matchStateAdapter";
import type { KitPattern } from "@/match2d/playerRig";
import { sharedMatchAudio } from "@/match2d/matchAudio";
import { MatchTimelineScrubber, buildTimelineModel } from "./match-center/MatchTimelineScrubber";
import { MatchXgTimelineChart } from "./match-center/MatchXgTimelineChart";
import { MatchCentreHub } from "@/pages/match-center/MatchCentreHub";
import {
  buildHighlightWindows,
  buildMatchAnalysisNarrative,
  deriveLiveLineupRows,
  deriveLiveMatchCentreStats,
  resolveHalftimeTimeSeconds,
  resolvePresentationStage,
  type HighlightLevel,
} from "@/pages/match-center/matchHighlightPresentation";
import { Pitch2DView } from "@/pages/match-center/Pitch2DView";
import { MatchPitchLiveScene } from "@/lib/3d/broadcast/MatchPitchLiveScene";
import {
  SimulatedMatchStatsReport,
  type SimulatedMatchReport,
} from "@/components/gtex/SimulatedMatchStatsReport";

const GIFTS = [
  { code: "fan_chant", name: "Stadium Roar", cost: 2, rarity: "common", anim: "fan_chant", animation_key: "fan_chant", sound_key: "crowd_roar", duration_ms: 4200 },
  { code: "goal_celebration", name: "Goal Celebration", cost: 10, rarity: "rare", anim: "goal_celebration", animation_key: "goal_celebration", sound_key: "goal_roar", duration_ms: 5200 },
  { code: "last_minute_winner", name: "Last-Minute Winner", cost: 350, rarity: "epic", anim: "last_minute_winner", animation_key: "last_minute_winner", sound_key: "golden_goal_explosion", duration_ms: 6400 },
  { code: "golden_boot_king", name: "Golden Boot", cost: 900, rarity: "legendary", anim: "golden_boot_spark", animation_key: "golden_boot_spark", sound_key: "net_ripple_roar", duration_ms: 6400 },
  { code: "paris_skyline", name: "Eiffel Tower Paris", cost: 750, rarity: "legendary", anim: "paris_skyline", animation_key: "city_paris", sound_key: "paris_lights_twinkle", duration_ms: 7000 },
  { code: "wembley_stadium", name: "Wembley Stadium", cost: 2500, rarity: "legendary", anim: "wembley_stadium", animation_key: "stadium_wembley", sound_key: "wembley_arch_roar", duration_ms: 7600 },
  { code: "private_jet", name: "Private Jet Flyby", cost: 3500, rarity: "mythic", anim: "private_jet", animation_key: "luxury_private_jet", sound_key: "jet_turbine_flyby", duration_ms: 8000 },
  { code: "ballon_dor", name: "Golden Ballon d'Or", cost: 10000, rarity: "mythic", anim: "ballon_dor", animation_key: "world_best_award", sound_key: "stadium_award_roar", duration_ms: 8000 },
  { code: "super_eagle", name: "Super Eagle", cost: 500, rarity: "legendary", anim: "super_eagle", animation_key: "super_eagle", sound_key: "eagle_scream", duration_ms: 8000 },
  { code: "black_jaguar", name: "Black Jaguar", cost: 700, rarity: "legendary", anim: "black_jaguar", animation_key: "black_jaguar", sound_key: "jaguar_roar", duration_ms: 8000 },
  { code: "white_tiger", name: "White Tiger", cost: 800, rarity: "legendary", anim: "white_tiger", animation_key: "white_tiger", sound_key: "white_tiger_roar", duration_ms: 8000 },
  { code: "polar_bear", name: "Polar Bear", cost: 900, rarity: "legendary", anim: "polar_bear", animation_key: "polar_bear", sound_key: "polar_bear_roar", duration_ms: 8000 },
];

function absentGiftRoute(err: { response?: { status?: number; data?: { detail?: unknown } } }): boolean {
  const status = err?.response?.status;
  if (status !== 404 && status !== 405) return false;
  const detail = err?.response?.data?.detail;
  if (typeof detail === "string") {
    return detail === "Not Found" || detail === "Method Not Allowed";
  }
  return detail == null;
}

// Tactical Style Presets
const TACTICAL_PRESETS = [
  {
    name: "GEGENPRESS",
    tagline: "Heavy Metal High Press",
    press: 88,
    line: 82,
    tempo: 84,
    risk: 80,
    formation: "4-2-4",
    mentality: "Attacking",
    color: "#00E87A",
  },
  {
    name: "TIKI-TAKA",
    tagline: "Total Positional Control",
    press: 65,
    line: 68,
    tempo: 52,
    risk: 45,
    formation: "4-3-3",
    mentality: "Balanced",
    color: "#60A5FA",
  },
  {
    name: "COUNTER",
    tagline: "Direct Vertical Breaks",
    press: 42,
    line: 38,
    tempo: 92,
    risk: 72,
    formation: "3-4-3",
    mentality: "Counter",
    color: "#FFB800",
  },
  {
    name: "LOW BLOCK",
    tagline: "Impenetrable Defensive Wall",
    press: 25,
    line: 22,
    tempo: 40,
    risk: 20,
    formation: "5-3-2",
    mentality: "Ultra Defensive",
    color: "#94A3B8",
  },
  {
    name: "BALANCED",
    tagline: "Dynamic Fluid Neutral",
    press: 50,
    line: 50,
    tempo: 50,
    risk: 50,
    formation: "4-3-3",
    mentality: "Balanced",
    color: "#10B981",
  },
];

function GiftRail({ match, clubId, onGiftSent }: any) {
  const refresh = useRefreshOwner();
  const [feed, setFeed] = useState<string[]>([]);
  const targets = [match.home_club_id, match.away_club_id].filter(
    (c: string | undefined): c is string => Boolean(c) && !String(c).startsWith("ai:"),
  );
  const [target, setTarget] = useState(targets.includes(clubId) ? clubId : targets[0]);
  const [catalog, setCatalog] = useState<any[]>(GIFTS);
  const [sendingCode, setSendingCode] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get("/gifts/catalog")
      .then((res) => {
        if (!cancelled && Array.isArray(res.data) && res.data.length > 0) {
          const items = res.data.map((item: any) => ({
            code: item.gift_key || item.key || item.code,
            name: item.display_name || item.name,
            cost: Number(item.cost_amount ?? item.fancoin_price ?? item.amount_fancoin ?? item.cost) || 10,
            rarity: item.rarity || "common",
            anim: item.animation_key,
            animation_key: item.animation_key,
            sound_key: item.sound_key,
            duration_ms: item.duration_ms,
          }));
          setCatalog(items);
        }
      })
      .catch(() => {
        // Fallback to static catalog on offline / error
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!targets.length) return null;

  const send = async (g: any) => {
    if (sendingCode) return;
    setSendingCode(g.code);
    const idempotencyKey =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `gift-${match.id}-${g.code}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      const recipientName = target === match.home_club_id ? match.home_name : match.away_name;
      let data: any;
      try {
        const res = await api.post("/gifts/send", {
          recipient_club_id: target,
          gift_key: g.code,
          match_id: match.id || match.match_id,
          quantity: 1,
          source_scope: "gtex_competition",
          idempotency_key: idempotencyKey,
        });
        data = res.data;
      } catch (err: any) {
        if (!absentGiftRoute(err)) throw err;
        // Older servers only exposed the owner-console gift route.
        const res = await api.post("/owner/gifts/send", {
          club_id: target,
          gift_code: g.code,
          match_id: match.id || match.match_id,
          idempotency_key: idempotencyKey,
        });
        data = res.data;
      }

      const senderName = data.sender_display_name || data.sender || "You";
      const txId = data.id || data.transaction_id || idempotencyKey;
      setFeed((f) => [`${senderName} sent ${g.name}`, ...f].slice(0, 5));
      refresh();
      const broadcast = data.broadcast || data.animation_payload || {};
      onGiftSent?.({
        id: txId,
        sender: senderName,
        recipient: data.recipient_display_name || recipientName || "the club",
        name: g.name,
        gift_name: g.name,
        code: g.code,
        gift_code: g.code,
        amount: g.cost,
        rarity: data.rarity || broadcast.rarity || g.rarity || "common",
        anim: data.animation_key || broadcast.animation_key || g.anim || g.code,
        animation_key: data.animation_key || broadcast.animation_key || g.animation_key || g.anim || g.code,
        sound_key: data.sound_key || broadcast.sound_key || g.sound_key,
        duration_ms: data.duration_ms || broadcast.duration_ms || g.duration_ms,
        combo_count: data.combo_count || broadcast.combo_count || 1,
      });
      toast.success(`Gift sent: ${g.name}`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSendingCode(null);
    }
  };

  return (
    <Panel eyebrow="Gift rail · Fan Coin" title="Back your club" testid="gift-rail">
      {targets.length > 1 && (
        <select data-testid="gift-target-select" className="gx-input mb-3" value={target} onChange={(e) => setTarget(e.target.value)}>
          {targets.map((t: string) => (
            <option key={t} value={t}>
              {t === match.home_club_id ? match.home_name : match.away_name}
            </option>
          ))}
        </select>
      )}
      <div className="grid grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-1">
        {catalog.map((g) => (
          <button
            key={g.code}
            data-testid={`gift-${g.code}`}
            onClick={() => send(g)}
            className="rounded-sm border border-amber-500/20 bg-amber-500/[0.04] px-3 py-2 text-left text-xs transition-colors hover:border-amber-400/60 hover:bg-amber-500/10"
          >
            <span className="block font-semibold text-amber-200 truncate">{g.name}</span>
            <span className="gx-mono text-[10px] text-slate-400">{g.cost} FAN</span>
          </button>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-slate-500">70% goes to the club, 30% platform. Gifts never interrupt the match feed.</p>
      {feed.map((f, i) => (
        <p key={i} className="mt-1 text-xs text-amber-300">
          {f}
        </p>
      ))}
    </Panel>
  );
}

function Momentum({ values, upto }: any) {
  return (
    <div className="flex h-16 items-end gap-0.5" data-testid="momentum-bar">
      {values.map((v: number, i: number) => (
        <div key={i} className="flex flex-1 flex-col justify-end">
          <div
            className={`rounded-t-[1px] transition-[height] duration-500 ${
              i * 5 <= upto ? (v >= 50 ? "bg-emerald-400" : "bg-cyan-500") : "bg-white/5"
            }`}
            style={{ height: `${i * 5 <= upto ? Math.abs(v - 50) * 1.8 + 6 : 6}%` }}
          />
        </div>
      ))}
    </div>
  );
}

function OwnerView({ view }: any) {
  if (!view) return null;
  return (
    <Panel eyebrow="Post-match · owner view" title={view.headline} testid="post-match-narrative">
      <p className="mb-4 flex items-start gap-2 text-sm italic text-slate-300">
        <Megaphone size={16} className="mt-0.5 shrink-0 text-emerald-400" />
        {view.manager_reaction}
      </p>
      <p className="gx-label">Why it happened</p>
      <div className="mb-4 grid grid-cols-2 gap-2">
        {view.why.map((w: any) => (
          <div key={w.factor} className="rounded-sm border border-white/5 p-2 text-xs">
            <p className="text-slate-500">{w.factor}</p>
            <p
              className={`gx-mono font-semibold ${
                w.impact === "positive" ? "text-emerald-300" : w.impact === "negative" ? "text-red-300" : "text-slate-200"
              }`}
            >
              {w.value}
            </p>
          </div>
        ))}
      </div>
      <p className="gx-label">What you can do next</p>
      <ul className="space-y-1 text-sm text-slate-300">
        {view.next_actions.map((a: string) => (
          <li key={a} className="flex gap-2">
            <Lightbulb size={14} className="mt-0.5 text-amber-400" />
            {a}
          </li>
        ))}
      </ul>
      {view.revenue_notes?.length > 0 && (
        <p className="mt-3 text-xs text-slate-500">Revenue: {view.revenue_notes.join(" · ")}. Sponsor income is split 70/30.</p>
      )}
    </Panel>
  );
}

// Touchline & Dugout Broadcast Monitor (Read-Only for Club Owner — Section 11 & 12)
function TacticalHUD({
  formation,
  mentality = "balanced",
  press,
  line,
  tempo,
  risk,
  instructions = [],
  minute,
  homeScore,
  awayScore,
  side,
  bench = [],
  starters = [],
  canEditTactics = false,
  matchId,
  completed = false,
  executionRevision = null,
  pendingEffectiveMinute = null,
  substitutionCount = 0,
  maxSubstitutions = 5,
  onTacticsApplied,
  onSyncRequired,
}: {
  formation: string;
  mentality?: string;
  press: number;
  line: number;
  tempo: number;
  risk: number;
  instructions?: string[];
  matchId: string;
  minute: number;
  homeScore: number;
  awayScore: number;
  side: "home" | "away";
  bench?: Array<{ player_id?: string; name?: string; shirt_number?: number }>;
  starters?: Array<{ player_id?: string; name?: string; shirt_number?: number }>;
  /** True only for the authenticated appointed First-Team Manager of `side` (server-resolved). */
  canEditTactics?: boolean;
  completed?: boolean;
  executionRevision?: number | null;
  pendingEffectiveMinute?: number | null;
  substitutionCount?: number;
  maxSubstitutions?: number;
  onTacticsApplied?: () => void;
  onSyncRequired?: () => void;
}) {
  const myScore = side === "away" ? awayScore : homeScore;
  const theirScore = side === "away" ? homeScore : awayScore;
  const editable = canEditTactics && !completed;
  const subsRemaining = Math.max(0, maxSubstitutions - substitutionCount);
  const [draftFormation, setDraftFormation] = useState(formation);
  const [draftMentality, setDraftMentality] = useState(mentality);
  const [draftPress, setDraftPress] = useState(press);
  const [draftLine, setDraftLine] = useState(line);
  const [draftTempo, setDraftTempo] = useState(tempo);
  const [draftRisk, setDraftRisk] = useState(risk);
  const [draftInstructions, setDraftInstructions] = useState<string[]>(instructions);
  const [subOut, setSubOut] = useState("");
  const [subIn, setSubIn] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [tacticsError, setTacticsError] = useState<string | null>(null);
  const [lastOrderReceipt, setLastOrderReceipt] = useState<{
    revision: number | null;
    effectiveMinute: number | null;
    appliedImmediately: boolean;
  } | null>(null);

  const instructionKey = instructions.join("|");
  useEffect(() => {
    setDraftFormation(formation);
    setDraftMentality(mentality);
    setDraftPress(press);
    setDraftLine(line);
    setDraftTempo(tempo);
    setDraftRisk(risk);
    setDraftInstructions(instructions);
  }, [executionRevision, formation, mentality, press, line, tempo, risk, instructionKey]);

  const toggleInstruction = (code: string) => {
    setDraftInstructions((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code],
    );
  };

  const submitTactics = async (payload: Record<string, unknown>): Promise<boolean> => {
    setSubmitting(true);
    setTacticsError(null);
    const generatedKey =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${matchId}-${side}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const requestBody: Record<string, unknown> = {
      side,
      idempotency_key: generatedKey,
      ...(executionRevision != null ? { expected_revision: executionRevision } : {}),
      ...payload,
    };
    try {
      const response = await api.post(`/matches/${matchId}/tactics`, requestBody);
      const data = response?.data || {};
      const nextRevision =
        typeof data.execution_revision === "number" ? data.execution_revision : executionRevision;
      const effectiveMin =
        typeof data.effective_minute === "number" ? data.effective_minute : null;
      const appliedImmediately = Boolean(data.applied_immediately);
      setLastOrderReceipt({
        revision: nextRevision ?? null,
        effectiveMinute: effectiveMin,
        appliedImmediately,
      });
      toast.success(
        effectiveMin !== null
          ? `Touchline order accepted · effective ${effectiveMin}'`
          : "Touchline order issued",
      );
      onTacticsApplied?.();
      return true;
    } catch (err: any) {
      const statusCode = Number(err?.response?.status ?? 0);
      const detail = err?.response?.data?.detail;
      const message =
        typeof detail === "string"
          ? detail
          : statusCode === 409
            ? "Canonical match revision changed; refreshed latest match state."
            : "Tactics update rejected by the match server.";
      setTacticsError(message);
      toast.error(message);
      if (statusCode === 409) {
        onSyncRequired?.();
      }
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const submitSubstitution = async () => {
    const outgoing = starters.find((p) => p.player_id === subOut);
    const incoming = bench.find((p) => p.player_id === subIn);
    if (!outgoing || !incoming || subsRemaining <= 0) return;
    const ok = await submitTactics({
      substitutions: [
        {
          out_player_id: outgoing.player_id,
          in_player_id: incoming.player_id,
          out_player_name: outgoing.name,
          in_player_name: incoming.name,
          shirt_number: incoming.shirt_number,
        },
      ],
    });
    if (ok) {
      setSubOut("");
      setSubIn("");
    }
  };

  // Autonomous Dugout Technical Area Telemetry (First-Team Manager + Assistant Coaches)
  const dugoutTelemetry = useMemo(() => {
    if (minute >= 75 && myScore > theirScore) {
      return {
        situation: `Lead Protection (${myScore}-${theirScore} · ${minute}')`,
        managerNote:
          "First-Team Manager and Defensive Organisation Coach are compacting the block and managing late-game rest-defence spacing autonomously.",
        activeApproach: "COMPACT MID-LOW BLOCK · GAME MANAGEMENT",
        color: "text-blue-400",
      };
    } else if (minute >= 60 && myScore < theirScore) {
      return {
        situation: `Chasing Equaliser (${myScore}-${theirScore} · ${minute}')`,
        managerNote:
          "First-Team Manager and Attacking Development Coach have pushed the full-backs higher and increased counter-pressing intensity from the touchline.",
        activeApproach: "HIGH-PRESS OVERLOAD · FRONT-FOOT TRANSITION",
        color: "text-rose-400",
      };
    } else if (myScore < theirScore) {
      return {
        situation: `Trailing (${myScore}-${theirScore} · ${minute}')`,
        managerNote:
          "Tactical Analysis Coach flagged space behind the opponent's line; First-Team Manager is directing vertical half-space progressions.",
        activeApproach: "VERTICAL TRANSITION · HALF-SPACE RUNS",
        color: "text-amber-400",
      };
    } else {
      return {
        situation: `Tactical Parity (${myScore}-${theirScore} · ${minute}')`,
        managerNote:
          "First-Team Manager is maintaining positional structure from the technical area while monitoring player biometric load for second-half substitutions.",
        activeApproach: "POSITIONAL CONTROL · AUTONOMOUS DUGOUT",
        color: "text-emerald-400",
      };
    }
  }, [minute, myScore, theirScore]);

  return (
    <Panel eyebrow="Touchline & Dugout Telemetry" title="Autonomous Manager Matchday Monitor" testid="tactics-panel">
      {/* Non-Negotiable Club Owner Governance Banner */}
      <div
        data-testid="manager-matchday-authority-banner"
        className="mb-4 rounded-md border border-amber-400/35 bg-amber-500/10 p-3 text-xs text-amber-100"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-black uppercase tracking-wider text-amber-300">
            <Shield size={13} /> Club Owner Broadcast Mode · Touchline Authority Belongs to First-Team Manager
          </span>
          <span className="rounded border border-amber-400/40 bg-black/30 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-200">
            {editable ? "FIRST-TEAM MANAGER · LIVE TACTICS AUTHORITY" : "READ-ONLY DUGOUT TELEMETRY"}
          </span>
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-slate-200">
          As Club Owner, you govern from the Directors&apos; Box and watch the live match broadcast. Starting XI selection,
          formation adjustments, pressing intensity, tempo, and in-match substitutions are executed autonomously by your
          appointed First-Team Manager and specialist Assistant Coaches.
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <Link
            to="/app/inbox"
            data-testid="discuss-with-manager-inbox-link"
            className="inline-flex items-center gap-1.5 rounded border border-emerald-400/50 bg-emerald-500/20 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-emerald-200 hover:bg-emerald-500/30"
          >
            Discuss Sporting Direction in Owner Inbox <ChevronRight size={12} />
          </Link>
        </div>
      </div>

      {/* Autonomous Coaching Staff Live Assessment */}
      <div className="mb-5 rounded-md border border-white/10 bg-slate-900/90 p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
              <Zap size={12} />
            </span>
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-300">
              TECHNICAL AREA · MANAGER & SPECIALIST COACHES
            </span>
          </div>
          <span className={`text-[10px] font-bold ${dugoutTelemetry.color}`}>{dugoutTelemetry.situation}</span>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-300">{dugoutTelemetry.managerNote}</p>
        <div className="mt-3 flex items-center justify-between rounded-sm border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-emerald-300">
          <span>Active Dugout State: {dugoutTelemetry.activeApproach}</span>
          <span className="gx-mono text-white">{formation}</span>
        </div>
      </div>

      {/* Read-Only Manager Tactical Parameters */}
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-sm border border-white/10 bg-white/[0.02] p-2.5">
          <span className="block text-[10px] text-slate-400">Manager Formation</span>
          <span className="gx-mono text-sm font-black text-emerald-300">{formation}</span>
        </div>
        <div className="rounded-sm border border-white/10 bg-white/[0.02] p-2.5">
          <span className="block text-[10px] text-slate-400">Pressing Trigger</span>
          <span className="gx-mono text-sm font-black text-cyan-300">{press}%</span>
        </div>
        <div className="rounded-sm border border-white/10 bg-white/[0.02] p-2.5">
          <span className="block text-[10px] text-slate-400">Defensive Line</span>
          <span className="gx-mono text-sm font-black text-amber-300">{line}%</span>
        </div>
        <div className="rounded-sm border border-white/10 bg-white/[0.02] p-2.5">
          <span className="block text-[10px] text-slate-400">Tempo / Verticality</span>
          <span className="gx-mono text-sm font-black text-rose-300">{tempo}% · {risk}%</span>
        </div>
      </div>

      {/* Read-Only Matchday Squad & Substitutes Available to Manager */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-sm border border-white/10 bg-slate-950/60 p-3">
          <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
            On-Pitch XI ({starters.length})
          </span>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {starters.slice(0, 11).map((player) => (
              <span
                key={player.player_id || player.name}
                className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-200"
              >
                #{player.shirt_number} {player.name}
              </span>
            ))}
          </div>
        </div>
        <div className="rounded-sm border border-white/10 bg-slate-950/60 p-3">
          <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Manager&apos;s Substitutes Bench ({bench.length})
          </span>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {bench.map((player) => (
              <span
                key={player.player_id || player.name}
                className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300"
              >
                #{player.shirt_number} {player.name}
              </span>
            ))}
          </div>
        </div>
      </div>

      {editable && (
        <div data-testid="manager-tactics-editor" className="mt-4 rounded-sm border border-emerald-500/30 bg-emerald-500/5 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-300">
              Issue Live Touchline Orders ({side.toUpperCase()})
            </span>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
              {executionRevision != null && (
                <span
                  data-testid="tactics-execution-revision"
                  className="rounded border border-emerald-400/30 bg-slate-900 px-1.5 py-0.5 font-bold text-emerald-200"
                >
                  Rev #{executionRevision}
                </span>
              )}
              {(pendingEffectiveMinute != null || lastOrderReceipt?.effectiveMinute != null) && (
                <span
                  data-testid="tactics-effective-minute"
                  className="rounded border border-cyan-400/30 bg-cyan-500/10 px-1.5 py-0.5 font-bold text-cyan-200"
                >
                  Effective {pendingEffectiveMinute ?? lastOrderReceipt?.effectiveMinute}&apos;
                </span>
              )}
              <span
                data-testid="tactics-subs-remaining"
                className="rounded border border-white/15 bg-slate-900 px-1.5 py-0.5 font-bold text-slate-200"
              >
                Subs: {substitutionCount}/{maxSubstitutions}
              </span>
            </div>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-6">
            <select
              data-testid="tactics-formation-select"
              value={draftFormation}
              onChange={(e) => setDraftFormation(e.target.value)}
              className="rounded border border-white/15 bg-slate-900 px-2 py-1 text-xs text-white"
            >
              {Array.from(new Set([formation, "5-3-2", "4-4-2", "4-2-3-1", "4-1-2-1-2", "3-4-3", "3-5-2", "4-3-3"])).map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>
            <select
              data-testid="tactics-mentality-select"
              value={draftMentality}
              onChange={(e) => setDraftMentality(e.target.value)}
              className="rounded border border-white/15 bg-slate-900 px-2 py-1 text-xs text-white"
            >
              {[
                ["balanced", "Balanced"],
                ["attacking", "Attacking"],
                ["defensive", "Defensive"],
                ["ultra_attacking", "Ultra Attacking"],
                ["ultra_defensive", "Ultra Defensive"],
                ["cautious", "Cautious"],
              ].map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            {([
              ["Press", draftPress, setDraftPress, "tactics-press-input"],
              ["Line", draftLine, setDraftLine, "tactics-line-input"],
              ["Tempo", draftTempo, setDraftTempo, "tactics-tempo-input"],
              ["Risk", draftRisk, setDraftRisk, "tactics-risk-input"],
            ] as const).map(([label, value, setter, tid]) => (
              <label key={label} className="text-[10px] text-slate-400">
                {label} {value}%
                <input
                  type="range"
                  min={0}
                  max={100}
                  data-testid={tid}
                  value={value}
                  onChange={(e) => setter(Number(e.target.value))}
                  className="w-full"
                />
              </label>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {[
              ["high_press", "High Press"],
              ["counter_attack", "Counter Attack"],
              ["play_from_back", "Play From Back"],
              ["slow_down_tempo", "Slow Down Tempo"],
              ["protect_lead", "Protect Lead"],
            ].map(([code, label]) => {
              const active = draftInstructions.includes(code);
              return (
                <button
                  key={code}
                  type="button"
                  data-testid={`tactics-instruction-${code}`}
                  aria-pressed={active}
                  onClick={() => toggleInstruction(code)}
                  className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    active
                      ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
                      : "border-white/10 bg-slate-900 text-slate-400 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            data-testid="apply-tactics-btn"
            disabled={submitting}
            onClick={() =>
              void submitTactics({
                formation: draftFormation,
                mentality: draftMentality,
                press_intensity: draftPress,
                defensive_line: draftLine,
                tempo: draftTempo,
                risk_level: draftRisk,
                instructions: draftInstructions,
              })
            }
            className="mt-2 rounded bg-emerald-500 px-3 py-1 text-[10px] font-black uppercase tracking-wider text-slate-950 disabled:opacity-50"
          >
            Apply Tactics
          </button>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <select
              data-testid="sub-out-select"
              value={subOut}
              onChange={(e) => setSubOut(e.target.value)}
              className="rounded border border-white/15 bg-slate-900 px-2 py-1 text-xs text-white"
            >
              <option value="">Player off…</option>
              {starters.map((p) => (
                <option key={p.player_id} value={p.player_id}>#{p.shirt_number} {p.name}</option>
              ))}
            </select>
            <select
              data-testid="sub-in-select"
              value={subIn}
              onChange={(e) => setSubIn(e.target.value)}
              className="rounded border border-white/15 bg-slate-900 px-2 py-1 text-xs text-white"
            >
              <option value="">Player on…</option>
              {bench.map((p) => (
                <option key={p.player_id} value={p.player_id}>#{p.shirt_number} {p.name}</option>
              ))}
            </select>
            <button
              type="button"
              data-testid="apply-substitution-btn"
              disabled={submitting || !subOut || !subIn || subsRemaining <= 0}
              onClick={() => {
                void submitSubstitution();
              }}
              className="rounded bg-sky-400 px-3 py-1 text-[10px] font-black uppercase tracking-wider text-slate-950 disabled:opacity-50"
            >
              Make Substitution
            </button>
          </div>
          {tacticsError && (
            <p data-testid="tactics-error" className="mt-2 text-[11px] font-bold text-rose-300">{tacticsError}</p>
          )}
        </div>
      )}
    </Panel>
  );
}

// Pre-Match Briefing Component with Strategic 3D Stadium & Walkout Stage
function PreMatchBriefing({
  match,
  preMatch,
  matchId,
  presentation,
  onKickOff,
}: {
  match: any;
  preMatch?: any;
  matchId: string;
  presentation?: any;
  onKickOff?: () => void;
}) {
  const [pollVote, setPollVote] = useState<string | null>(null);
  const [predictionData, setPredictionData] = useState<any>(preMatch?.fan_predictions);
  const [preMatch3DScene, setPreMatch3DScene] = useState("facility_upgrade");

  const { data: initialPreds } = useQuery({
    queryKey: ["predictions", matchId],
    queryFn: async () => (await api.get(`/matches/${matchId}/predictions`)).data,
    initialData: preMatch?.fan_predictions,
    enabled: !!matchId,
  });

  const preds = predictionData || initialPreds || preMatch?.fan_predictions;
  const totalVotes = preds?.total_votes ?? 0;

  const handleVote = async (choiceKey: "home" | "draw" | "away", optLabel: string) => {
    try {
      const res = await api.post(`/matches/${matchId}/predictions`, { choice: choiceKey });
      setPollVote(optLabel);
      setPredictionData(res.data);
      toast.success(`Vote logged: ${optLabel}`);
    } catch (err: any) {
      if (err?.response?.status === 409) {
        setPollVote(optLabel);
        toast.info("Your vote has already been submitted for this match.");
      } else {
        toast.error(errMsg(err));
      }
    }
  };

  const rawKeyDuel = preMatch?.key_duel;
  const keyDuel =
    rawKeyDuel && rawKeyDuel.available !== false
      ? {
          home_player:
            rawKeyDuel.home_player ??
            (rawKeyDuel.home_player_name
              ? {
                  id: rawKeyDuel.home_player_id,
                  name: rawKeyDuel.home_player_name,
                  role: rawKeyDuel.home_player_role,
                  shirt_number: rawKeyDuel.home_player_shirt_number,
                  rating: rawKeyDuel.home_player_rating,
                }
              : null),
          away_player:
            rawKeyDuel.away_player ??
            (rawKeyDuel.away_player_name
              ? {
                  id: rawKeyDuel.away_player_id,
                  name: rawKeyDuel.away_player_name,
                  role: rawKeyDuel.away_player_role,
                  shirt_number: rawKeyDuel.away_player_shirt_number,
                  rating: rawKeyDuel.away_player_rating,
                }
              : null),
        }
      : null;
  const homeForm: string[] = preMatch?.home_form || [];
  const awayForm: string[] = preMatch?.away_form || [];

  return (
    <div className="space-y-6">
      <PrematchClassicFlow
        homeName={match.home_name}
        awayName={match.away_name}
        homeColor={presentation?.home?.crest?.primary_color || presentation?.home?.primary_color || "#38bdf8"}
        awayColor={presentation?.away?.crest?.primary_color || presentation?.away?.primary_color || "#f43f5e"}
        homePlayers={presentation?.home?.starters || []}
        awayPlayers={presentation?.away?.starters || []}
        homeBench={presentation?.home?.bench || []}
        awayBench={presentation?.away?.bench || []}
        competitionName={presentation?.context?.competition_name}
        venueName={presentation?.context?.venue_name}
        kickoffLabel={presentation?.context?.kickoff_label || presentation?.context?.date_label}
        refereeName={presentation?.context?.referee_name}
        standings={presentation?.context?.standings || []}
        reactions={presentation?.reactions || []}
        storylines={presentation?.context?.storylines || []}
        coachNotes={presentation?.coach_notes || []}
        homeForm={homeForm}
        awayForm={awayForm}
        onKickOff={onKickOff}
      />
      {/* Official Broadcast Starting XIs — kept as the GTEX lineup presentation */}
      <Panel
        eyebrow="Official Matchday Team Sheets"
        title="Confirmed Starting XIs & Lineup Suggestion"
        testid="pre-match-lineups-panel"
      >
        <MatchdayLineupBroadcast
          homeClubId={match.home_club_id}
          homeClubName={match.home_name}
          awayClubId={match.away_club_id}
          awayClubName={match.away_name}
          competitionName="GTEX MATCHDAY LIVE"
          matchdayNumber={match.round || 1}
          defaultView="dual"
        />
      </Panel>

      {/* Strategic Pre-Match 3D Broadcast Showcase: Stadium Flyover / Walkout Tunnel / Trophy Plinth */}
      <Panel eyebrow="3D Broadcast Pre-Match Show" title="Stadium Cathedral & Tunnel Walkout Stage">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-400">
            Interactive 3D pre-match inspection: orbit the stadium bowl, inspect kit liveries in the walkout tunnel, or preview the matchday silverware.
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: "pre_match_warmup", label: "3D PRE-MATCH WARMUPS" },
              { id: "facility_upgrade", label: "3D STADIUM FLYOVER" },
              { id: "signing_walkout", label: "3D TUNNEL WALKOUT" },
              { id: "competition_final", label: "3D TROPHY PLINTH" },
            ].map((s) => (
              <button
                key={s.id}
                onClick={() => setPreMatch3DScene(s.id)}
                className={`rounded-sm px-2.5 py-1 text-[10px] font-black tracking-wider transition-all ${
                  preMatch3DScene === s.id
                    ? "border border-emerald-400 bg-emerald-500/20 text-emerald-300"
                    : "border border-white/10 bg-white/5 text-slate-400 hover:text-white"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <GtexSceneViewport
          sceneId={preMatch3DScene}
          title={
            preMatch3DScene === "pre_match_warmup"
              ? `${match.home_name} ON-PITCH WARMUPS`
              : preMatch3DScene === "facility_upgrade"
              ? `${match.home_name} STADIUM BOWL`
              : preMatch3DScene === "signing_walkout"
              ? `${keyDuel?.home_player?.name || "VICTOR OSIMHEN"} #9`
              : `${match.home_name} VS ${match.away_name}`
          }
          subtitle="Pre-Match 3D Broadcast Inspection · Drag 360° or Toggle Director Cut"
          badgeText="PRE-MATCH 3D STAGE"
          clubName={match.home_name}
          subjectLabel={
            preMatch3DScene === "signing_walkout"
              ? keyDuel?.home_player?.name || match.home_name
              : match.home_name
          }
          qualityTier="medium"
          compact
        />
      </Panel>

      {/* Win Probability & Fan Poll */}
      <Panel eyebrow="Match Intelligence" title="Win Probability & Predictions" testid="pre-match-poll">
        <div className="mb-4 grid grid-cols-3 gap-2 text-center text-xs">
          <div className="rounded-sm border border-emerald-500/20 bg-emerald-500/5 p-3">
            <span className="text-slate-400">{match.home_name}</span>
            <p className="gx-display text-2xl font-black text-emerald-400">
              {totalVotes > 0 ? `${preds.home_win_pct}%` : "—"}
            </p>
          </div>
          <div className="rounded-sm border border-slate-500/20 bg-slate-500/5 p-3">
            <span className="text-slate-400">Draw</span>
            <p className="gx-display text-2xl font-black text-slate-300">
              {totalVotes > 0 ? `${preds.draw_pct}%` : "—"}
            </p>
          </div>
          <div className="rounded-sm border border-amber-500/20 bg-amber-500/5 p-3">
            <span className="text-slate-400">{match.away_name}</span>
            <p className="gx-display text-2xl font-black text-amber-400">
              {totalVotes > 0 ? `${preds.away_win_pct}%` : "—"}
            </p>
          </div>
        </div>

        <div className="mb-2 flex items-center justify-between">
          <p className="gx-label mb-0">Fan Matchday Vote</p>
          <span className="gx-mono text-[10px] text-slate-500">
            {totalVotes > 0 ? `${totalVotes} verified fan votes` : "Awaiting first verified votes"}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[
            { key: "home" as const, label: "HOME WIN" },
            { key: "draw" as const, label: "DRAW" },
            { key: "away" as const, label: "AWAY WIN" },
          ].map(({ key, label }) => (
            <button
              key={key}
              onClick={() => handleVote(key, label)}
              className={`rounded-sm py-2 text-xs font-bold transition-colors ${
                pollVote === label
                  ? "border border-emerald-500 bg-emerald-500/20 text-emerald-300"
                  : "border border-white/10 bg-white/[0.02] text-slate-300 hover:border-white/30"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Real Competition Form */}
        <div className="mt-4 border-t border-white/5 pt-3">
          <p className="gx-label mb-2">Recent Competition Form</p>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-sm border border-white/5 bg-slate-900/40 p-2">
              <span className="text-[10px] text-slate-400">{match.home_name}</span>
              <div className="mt-1 flex gap-1">
                {homeForm.length > 0 ? (
                  homeForm.map((f, i) => (
                    <span
                      key={i}
                      className={`flex h-5 w-5 items-center justify-center rounded-xs text-[10px] font-bold ${
                        f === "W"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : f === "D"
                          ? "bg-slate-500/20 text-slate-300"
                          : "bg-red-500/20 text-red-300"
                      }`}
                    >
                      {f}
                    </span>
                  ))
                ) : (
                  <span className="text-[10px] italic text-slate-500">No prior fixtures recorded</span>
                )}
              </div>
            </div>
            <div className="rounded-sm border border-white/5 bg-slate-900/40 p-2">
              <span className="text-[10px] text-slate-400">{match.away_name}</span>
              <div className="mt-1 flex gap-1">
                {awayForm.length > 0 ? (
                  awayForm.map((f, i) => (
                    <span
                      key={i}
                      className={`flex h-5 w-5 items-center justify-center rounded-xs text-[10px] font-bold ${
                        f === "W"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : f === "D"
                          ? "bg-slate-500/20 text-slate-300"
                          : "bg-red-500/20 text-red-300"
                      }`}
                    >
                      {f}
                    </span>
                  ))
                ) : (
                  <span className="text-[10px] italic text-slate-500">No prior fixtures recorded</span>
                )}
              </div>
            </div>
          </div>
        </div>
      </Panel>

      {/* Key Player Duel */}
      <Panel eyebrow="Scouting Report" title="Key Player Head-to-Head Duel" testid="player-duel">
        {keyDuel?.home_player && keyDuel?.away_player ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <div className="mb-2 rounded-sm border border-emerald-500/30 bg-emerald-500/5 p-3 text-center">
                <span className="inline-block rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                  HOME TALISMAN
                </span>
                <p className="mt-1 text-base font-bold text-white">{keyDuel.home_player.name}</p>
                <p className="text-xs text-slate-400">
                  {keyDuel.home_player.role || "Role unavailable"}
                  {keyDuel.home_player.shirt_number ? ` · #${keyDuel.home_player.shirt_number}` : ""}
                </p>
                <div className="mt-2 flex justify-around text-xs">
                  <div>
                    <span className="block text-[10px] text-slate-500">RATING</span>
                    <span className="gx-mono font-bold text-emerald-300">{keyDuel.home_player.rating ?? "N/A"}</span>
                  </div>
                </div>
              </div>
              <HolographicPlayerCard
                name={keyDuel.home_player.name}
                position={keyDuel.home_player.role || "ST"}
                overall={Number(keyDuel.home_player.rating) || 0}
                clubName={match.home_name}
                tier="diamond"
              />
            </div>

            <div>
              <div className="mb-2 rounded-sm border border-amber-500/30 bg-amber-500/5 p-3 text-center">
                <span className="inline-block rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                  AWAY DANGERMAN
                </span>
                <p className="mt-1 text-base font-bold text-white">{keyDuel.away_player.name}</p>
                <p className="text-xs text-slate-400">
                  {keyDuel.away_player.role || "Role unavailable"}
                  {keyDuel.away_player.shirt_number ? ` · #${keyDuel.away_player.shirt_number}` : ""}
                </p>
                <div className="mt-2 flex justify-around text-xs">
                  <div>
                    <span className="block text-[10px] text-slate-500">RATING</span>
                    <span className="gx-mono font-bold text-amber-300">{keyDuel.away_player.rating ?? "N/A"}</span>
                  </div>
                </div>
              </div>
              <HolographicPlayerCard
                name={keyDuel.away_player.name}
                position={keyDuel.away_player.role || "RW"}
                overall={Number(keyDuel.away_player.rating) || 0}
                clubName={match.away_name}
                tier="gold"
              />
            </div>
          </div>
        ) : (
          <p className="p-3 text-center text-xs italic text-slate-500">
            Player duels and tactical matchups will be evaluated once official lineups are finalized.
          </p>
        )}
      </Panel>
    </div>
  );
}

// Post-Match Analytics & Press Room Component with 3D MOTM Gala & 3D Press Conference Studio
function PostMatchAnalytics({
  match,
  postMatch,
  stats,
  matchId,
  homeScore,
  awayScore,
  clubId,
}: {
  match: any;
  postMatch?: any;
  stats?: any;
  matchId: string;
  homeScore: number;
  awayScore: number;
  clubId?: string;
}) {
  const [pressAnswers, setPressAnswers] = useState<Record<number, number>>({});
  const [submittingPress, setSubmittingPress] = useState(false);
  const [rewardsClaimed, setRewardsClaimed] = useState(false);
  const [claimingRewards, setClaimingRewards] = useState(false);
  const [show3DMotmStage, setShow3DMotmStage] = useState(true);
  const motm = postMatch?.motm;
  const shotMap: Array<{
    minute: number;
    is_home: boolean;
    x: number;
    y: number;
    xg: number;
    outcome: string;
    player_name?: string;
  }> = postMatch?.shot_map || [];

  const homeXgRaw = stats?.home_expected_goals ?? postMatch?.xg?.home;
  const awayXgRaw = stats?.away_expected_goals ?? postMatch?.xg?.away;
  const homeXg = homeXgRaw === null || homeXgRaw === undefined || !Number.isFinite(Number(homeXgRaw)) ? null : Number(homeXgRaw);
  const awayXg = awayXgRaw === null || awayXgRaw === undefined || !Number.isFinite(Number(awayXgRaw)) ? null : Number(awayXgRaw);

  const claimRewards = async () => {
    setClaimingRewards(true);
    try {
      const res = await api.post(`/matches/${matchId}/rewards/claim`);
      setRewardsClaimed(true);
      if (res.data?.status === "already_claimed") {
        toast.info("Matchday settlement rewards were already claimed for this fixture.");
      } else {
        const amount = res.data?.talent_coin ?? res.data?.net_amount;
        toast.success(
          amount === undefined || amount === null
            ? "Match reward was settled to your wallet."
            : `Match reward settled: ${amount} $TALENT.`,
        );
      }
    } catch (err: any) {
      toast.error(errMsg(err));
    } finally {
      setClaimingRewards(false);
    }
  };

  const questions = [
    {
      outlet: "THE ATHLETIC · TACTICAL DESK",
      journalist: "Samir Croft",
      q: "Manager, your side adapted rapidly during high-intensity sequences. What was your key tactical directive?",
      opts: [
        { text: '"We instructed our fullbacks to invert and create central superiority."', effect: "+15 TACTICS · +10 BOARD", tone: "tactical" },
        { text: '"The squad adapted to the tempo flawlessly. Pure collective discipline."', effect: "+20 MORALE · +10 CHEMISTRY", tone: "inspirational" },
        { text: '"We remained pragmatic and exploited defensive transition errors."', effect: "+12 PRAGMATISM", tone: "pragmatic" },
      ],
    },
    {
      outlet: "SKY SPORTS FOOTBALL",
      journalist: "Laura Evans",
      q: "The fans generated a tremendous roar. How crucial was that stadium atmosphere today?",
      opts: [
        { text: '"This result belongs to our supporters. They pushed us across the line."', effect: "+25 FAN APPROVAL", tone: "fan_focused" },
        { text: '"Professional job. We enjoy tonight and resume work at 8 AM tomorrow."', effect: "+15 STANDARDS", tone: "disciplined" },
        { text: '"Every match demands this intensity. We are raising the bar."', effect: "+18 DETERMINATION", tone: "ambitious" },
      ],
    },
  ];

  const submitPressConference = async (qIdx: number, optIdx: number, opt: any) => {
    setPressAnswers((prev) => ({ ...prev, [qIdx]: optIdx }));
    setSubmittingPress(true);
    try {
      if (clubId) {
        await api.post(`/owner/clubs/${clubId}/press-conference`, {
          match_id: matchId,
          statement: opt.text,
          tone: opt.tone || "confident",
        });
        toast.success(`Published to GTEX Wire: ${opt.effect}`);
      } else {
        toast.success(`Statement noted: ${opt.text}`);
      }
    } catch (err: any) {
      toast.error(errMsg(err));
    } finally {
      setSubmittingPress(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* MOTM Celebration + 3D MOTM Trophy Pedestal */}
      <Panel eyebrow="Full-time Honors" title="Player of the Match" testid="motm-card">
        <div className="mb-3 flex justify-end">
          <button
            onClick={() => setShow3DMotmStage(!show3DMotmStage)}
            className="rounded-sm border border-amber-400/40 bg-amber-500/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-amber-300 hover:bg-amber-500/20"
          >
            {show3DMotmStage ? "HIDE 3D MOTM GALA PEDESTAL" : "SHOW 3D MOTM GALA PEDESTAL"}
          </button>
        </div>

        {show3DMotmStage && motm?.available === true && motm?.player_name && (
          <div className="mb-4 overflow-hidden rounded-lg">
            <GtexSceneViewport
              sceneId="world_gala"
              title={motm.player_name}
              subtitle={`${motm.team_name || match.home_name} · Official Man of the Match Honors`}
              badgeText="3D MOTM TROPHY PLINTH"
              subjectName={motm.player_name}
              subjectLabel={motm.player_name}
              overallRating={motm.rating != null ? Number(motm.rating).toFixed(1) : undefined}
              clubName={motm.team_name || match.home_name}
              qualityTier="medium"
              compact
            />
          </div>
        )}

        {motm?.available === true ? (
          <div className="flex items-center justify-between rounded-md border border-amber-500/30 bg-gradient-to-r from-amber-500/10 to-slate-900 p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-amber-400 bg-amber-500 text-lg font-black text-slate-950">
                #{motm.shirt_number ?? "—"}
              </div>
              <div>
                <p className="text-sm font-black text-amber-300">{motm.player_name}</p>
                <p className="text-xs text-slate-400">
                  {motm.team_name || "Team unavailable"} · {motm.goals} Goal{motm.goals === 1 ? "" : "s"} · {motm.assists ?? "N/A"} Assist{motm.assists === 1 ? "" : "s"}
                </p>
                {motm.summary && <p className="mt-1 text-[11px] text-slate-300">{motm.summary}</p>}
              </div>
            </div>
            <div className="text-right">
              <span className="rounded-sm bg-amber-500 px-2 py-0.5 text-xs font-black text-slate-950">
                {motm.rating === null || motm.rating === undefined ? "RATING N/A" : `${Number(motm.rating).toFixed(1)} RATING`}
              </span>
              <p className="mt-1 text-[10px] text-amber-200">{motm.pass_acc === null || motm.pass_acc === undefined ? "Pass accuracy N/A" : `${motm.pass_acc}% Pass Acc`}</p>
            </div>
          </div>
        ) : (
          <p className="p-4 text-center text-xs text-slate-500">Player of the match evaluation pending.</p>
        )}
      </Panel>

      {/* Interactive xG Shot Map with Trajectory Vectors */}
      <Panel eyebrow="Spatial Analytics" title="Expected Goals (xG) Shot Map" testid="shot-map">
        <div className="relative aspect-[16/9] w-full overflow-hidden rounded-md border border-white/10 bg-[#0B2014] p-3">
          <svg className="h-full w-full" viewBox="0 0 1000 560">
            <rect width="1000" height="560" fill="#0D2818" />
            <rect x="20" y="20" width="960" height="520" fill="none" stroke="#FFFFFF" strokeWidth="2" opacity="0.3" />
            <line x1="500" y1="20" x2="500" y2="540" stroke="#FFFFFF" strokeWidth="2" opacity="0.3" />
            <circle cx="500" cy="280" r="70" fill="none" stroke="#FFFFFF" strokeWidth="2" opacity="0.3" />
            <rect x="20" y="130" width="140" height="300" fill="none" stroke="#FFFFFF" strokeWidth="1.5" opacity="0.25" />
            <rect x="840" y="130" width="140" height="300" fill="none" stroke="#FFFFFF" strokeWidth="1.5" opacity="0.25" />

            {/* Shots + Shot Vectors */}
            {shotMap.length > 0 ? (
              shotMap.map((s, idx) => {
                const cx = s.x * 1000;
                const cy = s.y * 560;
                const isGoal = s.outcome === "goal";
                const isSaved = s.outcome === "saved";
                const color = isGoal ? "#00E87A" : isSaved ? "#60A5FA" : "#F87171";
                const r = isGoal ? 14 : Math.max(7, Math.min(13, (s.xg || 0.15) * 20));
                const goalX = s.is_home ? 980 : 20;
                const goalY = 280;
                return (
                  <g key={`shot-${idx}`} className="cursor-pointer">
                    <line
                      x1={cx}
                      y1={cy}
                      x2={goalX}
                      y2={goalY}
                      stroke={color}
                      strokeWidth={isGoal ? "2" : "1.2"}
                      strokeDasharray={isGoal ? "none" : "4 4"}
                      opacity="0.55"
                    />
                    <circle cx={cx} cy={cy} r={r} fill={color} stroke="#FFFFFF" strokeWidth={isGoal ? 2 : 1.5} />
                    {isGoal && (
                      <text x={cx} y={cy + 4} textAnchor="middle" fill="#000" fontSize="11" fontWeight="bold">
                        ⚽
                      </text>
                    )}
                  </g>
                );
              })
            ) : (
              <text x="500" y="280" textAnchor="middle" fill="#94A3B8" fontSize="13" fontStyle="italic">
                No shot events recorded in this match (0.00 xG)
              </text>
            )}
          </svg>
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
            <div className="flex gap-3">
              <span className="flex items-center gap-1 text-emerald-400">● Goal</span>
              <span className="flex items-center gap-1 text-blue-400">● Saved</span>
              <span className="flex items-center gap-1 text-red-400">● Missed</span>
            </div>
            <span className="gx-mono font-bold text-white">
              xG: {homeXg === null ? "N/A" : homeXg.toFixed(2)} vs {awayXg === null ? "N/A" : awayXg.toFixed(2)}
            </span>
          </div>
        </div>
      </Panel>

      {/* Simulated Media Reaction + 3D Press Room Studio Toggle */}
      <Panel eyebrow="AI Simulation · Press Room" title="Simulated Media Reaction (Press Room Briefing)" testid="press-conference">
        <div className="mb-4">
          <PressRoomStage
            clubName={match.home_name}
            scoreLine={`FT ${homeScore} - ${awayScore}`}
          />
        </div>

        <div className="space-y-4">
          {questions.map((q, qIdx) => (
            <div key={qIdx} className="rounded-sm border border-white/10 bg-slate-900/60 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-blue-400">{q.outlet}</span>
                <span className="text-[10px] text-slate-500">{q.journalist}</span>
              </div>
              <p className="mt-1 text-xs italic text-slate-200">{q.q}</p>
              <div className="mt-3 space-y-1.5">
                {q.opts.map((opt, optIdx) => (
                  <button
                    key={optIdx}
                    disabled={submittingPress}
                    onClick={() => submitPressConference(qIdx, optIdx, opt)}
                    className={`flex w-full items-center justify-between rounded-sm px-3 py-2 text-left text-xs transition-colors ${
                      pressAnswers[qIdx] === optIdx
                        ? "border border-emerald-500/50 bg-emerald-500/15 text-white"
                        : "border border-white/5 bg-white/[0.02] text-slate-300 hover:border-white/20"
                    }`}
                  >
                    <span>{opt.text}</span>
                    <span className="gx-mono text-[9px] font-bold text-emerald-400">{opt.effect}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Panel>

      {/* Rewards & Token Settlement */}
      <Panel eyebrow="Progression" title="Matchday XP & Token Settlement" testid="settlement-card">
        <div className="rounded-md border border-amber-500/30 bg-slate-900 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-300">Manager Level 14 (+550 XP)</span>
            <span className="gx-mono font-bold text-amber-400">+25 $TALENT Tokens</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div className={`h-full transition-all duration-500 ${rewardsClaimed ? "w-[95%] bg-emerald-400" : "w-[85%] bg-amber-400"}`} />
          </div>
          <button
            onClick={claimRewards}
            disabled={rewardsClaimed || claimingRewards}
            className={`mt-4 flex w-full items-center justify-center gap-1.5 rounded-sm py-2 text-xs font-black uppercase tracking-wider transition-colors ${
              rewardsClaimed
                ? "border border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            }`}
          >
            {rewardsClaimed ? (
              <>
                <CheckCircle2 size={13} /> REWARDS DEPOSITED TO WALLET
              </>
            ) : claimingRewards ? (
              <>
                <Coins size={13} className="animate-spin" /> CLAIMING SETTLEMENT...
              </>
            ) : (
              <>
                <Coins size={13} /> CLAIM MATCH REWARD
              </>
            )}
          </button>
        </div>
      </Panel>
    </div>
  );
}

export default function MatchCenter() {
  const { active: activeClub } = useActiveClub();
  const refreshOwner = useRefreshOwner();
  const { id } = useParams();
  const [params] = useSearchParams();
  const clubId = params.get("club") || activeClub?.club_id || "";
  const { getModuleView, setModuleView } = useSkin();
  const matchView = getModuleView("match_center");
  const showcaseDurationSec = 300;

  const { data: viewerData, refetch: refetchViewerData } = useQuery({
    queryKey: ["match-viewer", id],
    queryFn: async () => {
      if (id === "u2a-006-showcase") {
        return await loadFiveMinuteShowcaseFixture(showcaseDurationSec);
      }
      try {
        return (await api.get(`/match-viewer/${id}`)).data;
      } catch {
        return null;
      }
    },
    enabled: !!id,
    retry: false,
  });

  const { data: m, isLoading, isError } = useQuery({
    queryKey: ["match", id],
    queryFn: async () => {
      if (id === "u2a-006-showcase") {
        const showcase = await loadFiveMinuteShowcaseFixture(showcaseDurationSec);
        if (!showcase) return null;
        return {
          match_id: showcase.match_id,
          id: showcase.match_id,
          home_club_id: showcase.home_team.team_id,
          away_club_id: showcase.away_team.team_id,
          home_name: showcase.home_team.team_name,
          away_name: showcase.away_team.team_name,
          venue_name: showcase.venue_name,
          status: "LIVE",
          round: 1,
          events: showcase.events,
          frames: showcase.frames,
          home_team: showcase.home_team,
          away_team: showcase.away_team,
          duration_seconds: (showcase as any).duration_seconds ?? showcaseDurationSec,
        };
      }
      try {
        return (await api.get(`/owner/matches/${id}`)).data;
      } catch {
        const viewer = (await api.get(`/match-viewer/${id}`)).data;
        if (viewer && viewer.match_id) {
          const viewerReport = viewer.match_report || null;
          const viewerIsSimulated = Boolean(viewer.is_simulated || viewerReport?.is_simulated);
          return {
            match_id: viewer.match_id,
            id: viewer.match_id,
            home_club_id: viewer.home_team?.team_id || "home-club",
            away_club_id: viewer.away_team?.team_id || "away-club",
            home_name: viewer.home_team?.team_name || viewerReport?.home_team_name || "Home XI",
            away_name: viewer.away_team?.team_name || viewerReport?.away_team_name || "Away XI",
            venue_name: viewer.venue_name || "GTEX National Arena",
            status: viewer.match_status || (viewerIsSimulated ? "completed" : "LIVE"),
            round: 1,
            events: viewer.events || [],
            frames: viewer.frames || [],
            home_team: viewer.home_team,
            away_team: viewer.away_team,
            duration_seconds: viewer.duration_seconds,
            broadcast_session: viewer.broadcast_session,
            stats: viewer.stats || viewerReport?.stats,
            match_report: viewerReport,
            is_simulated: viewerIsSimulated,
            home_goals: viewerReport?.home_score,
            away_goals: viewerReport?.away_score,
          };
        }
        throw new Error("Match not found");
      }
    },
    enabled: !!id,
    retry: false,
  });

  const matchReport = useMemo<SimulatedMatchReport | null>(() => {
    const direct: SimulatedMatchReport | null =
      (m as any)?.match_report ||
      (m as any)?.narrative?.match_report ||
      (viewerData as any)?.match_report ||
      null;
    if (direct) return direct;
    const statusLower = String((m as any)?.status || (viewerData as any)?.match_status || "").toLowerCase();
    const isSim = Boolean(
      (m as any)?.is_simulated ||
        (viewerData as any)?.is_simulated ||
        statusLower === "played" ||
        statusLower === "settled",
    );
    if (!isSim || !m) return null;
    const rawEvents: any[] = Array.isArray((m as any).events)
      ? (m as any).events
      : Array.isArray((viewerData as any)?.events)
        ? (viewerData as any).events
        : [];
    const goals = rawEvents
      .filter((ev) => ["goal", "penalty_goal", "penalty_scored"].includes(String(ev?.type || ev?.event_type || "").toLowerCase()))
      .map((ev) => ({
        minute: Number(ev.minute ?? 0),
        side: (String(ev.team || ev.side || "").toLowerCase() === "away" ? "away" : "home") as "home" | "away",
        scorer_name: String(ev.scorer || ev.scorer_name || ev.primary_player_name || "Scorer"),
        assist_name: ev.assist || ev.assist_name || ev.secondary_player_name || null,
        is_penalty: Boolean(ev.is_penalty || String(ev.type || ev.event_type || "").toLowerCase().includes("penalty")),
        commentary: String(ev.text || ev.commentary || ""),
      }));
    const cards = rawEvents
      .filter((ev) => ["yellow_card", "red_card"].includes(String(ev?.type || ev?.event_type || "").toLowerCase()))
      .map((ev) => ({
        minute: Number(ev.minute ?? 0),
        side: (String(ev.team || ev.side || "").toLowerCase() === "away" ? "away" : "home") as "home" | "away",
        player_name: String(ev.player || ev.player_name || ev.primary_player_name || "Player"),
        card_type: String(ev.type || ev.event_type || "yellow_card").toLowerCase(),
        commentary: String(ev.text || ev.commentary || ""),
      }));
    return {
      match_id: String((m as any).id || id || ""),
      home_team_id: (m as any).home_club_id,
      away_team_id: (m as any).away_club_id,
      home_team_name: String((m as any).home_name || "Home"),
      away_team_name: String((m as any).away_name || "Away"),
      home_score: Number((m as any).home_goals ?? 0),
      away_score: Number((m as any).away_goals ?? 0),
      stats: (m as any).stats || (m as any).narrative?.stats || (viewerData as any)?.stats || null,
      goals,
      cards,
      player_stats: (m as any).player_stats || (m as any).narrative?.player_stats || [],
      motm: (m as any).motm || (m as any).narrative?.motm || { available: false },
      is_simulated: true,
    };
  }, [m, viewerData, id]);

  const rawMatchStatus = String((m as any)?.status || (viewerData as any)?.match_status || "").toLowerCase();
  const isSimulatedBase = Boolean(
    (m as any)?.is_simulated ||
      (viewerData as any)?.is_simulated ||
      rawMatchStatus === "played" ||
      rawMatchStatus === "settled" ||
      (rawMatchStatus === "completed" && Boolean(matchReport)),
  );

  const { data: liveState, refetch: refetchLiveState } = useQuery({
    queryKey: ["match-live-state", id],
    queryFn: async () => {
      try {
        return (await api.get(`/matches/${id}/state`)).data;
      } catch {
        return null;
      }
    },
    refetchInterval: (query) => (isSimulatedBase ? false : shouldPollMatchState(query.state.data) ? 2500 : false),
    enabled: !!id && id !== "u2a-006-showcase" && !isSimulatedBase,
    retry: false,
  });

  const { data: appliedTactics, refetch: refetchAppliedTactics } = useQuery({
    queryKey: ["match-applied-tactics", id],
    queryFn: async () => {
      try {
        return (await api.get(`/matches/${id}/tactics`)).data;
      } catch {
        return null;
      }
    },
    refetchInterval: 5000,
    enabled: !!id && id !== "u2a-006-showcase" && !isSimulatedBase,
    retry: false,
  });
  const authoritativeTactics = useMemo(() => mapAuthoritativeTactics(appliedTactics), [appliedTactics]);
  const isViewerAuthenticated = Boolean(tokens.get());
  const requestSpectatorTicket = useCallback(async (targetMatchId: string): Promise<string | null> => {
    const res = await api.post(`/matches/${encodeURIComponent(targetMatchId)}/spectate-ticket`);
    return res.data?.ticket ?? null;
  }, []);

  // Live Gifting Broadcast Animation Queue (FIFO with Transaction-ID Deduplication)
  const [giftQueue, setGiftQueue] = useState<any[]>([]);
  const seenGiftIdsRef = useRef<Set<string>>(new Set());
  const activeGift = giftQueue[0] ?? null;

  const enqueueGift = useCallback((rawGift: any) => {
    if (!rawGift) return;
    const giftCode = rawGift.gift_code || rawGift.gift_key || rawGift.code || "stadium_roar";
    const sender = rawGift.sender_display_name || rawGift.sender || "Supporter";
    const amount = rawGift.amount ?? rawGift.cost ?? 10;
    const dedupKey = String(
      rawGift.id ||
        rawGift.transaction_id ||
        rawGift.idempotency_key ||
        `${sender}-${giftCode}-${amount}-${rawGift.created_at || ""}`
    );
    if (seenGiftIdsRef.current.has(dedupKey)) {
      return;
    }
    seenGiftIdsRef.current.add(dedupKey);
    if (seenGiftIdsRef.current.size > 200) {
      const oldest = seenGiftIdsRef.current.values().next().value;
      if (oldest) seenGiftIdsRef.current.delete(oldest);
    }
    const normalized = {
      id: dedupKey,
      code: giftCode,
      gift_code: giftCode,
      name: rawGift.gift_name || rawGift.name || "Gift Celebration",
      gift_name: rawGift.gift_name || rawGift.name || "Gift Celebration",
      sender,
      recipient: rawGift.recipient_display_name || rawGift.recipient || "Squad",
      cost: amount,
      amount,
      rarity: rawGift.rarity || "common",
      anim: rawGift.animation_key || rawGift.anim || giftCode,
      animation_key: rawGift.animation_key || rawGift.anim || giftCode,
      sound_key: rawGift.sound_key || rawGift.broadcast?.sound_key || rawGift.animation_payload?.sound_key,
      duration_ms: rawGift.duration_ms || rawGift.broadcast?.duration_ms || rawGift.animation_payload?.duration_ms || 4500,
      combo_count: Number(rawGift.combo_count ?? rawGift.broadcast?.combo_count ?? rawGift.animation_payload?.combo_count ?? 1) || 1,
    };
    setGiftQueue((prev) => [...prev, normalized]);
  }, []);

  const handleGiftAnimationComplete = useCallback(() => {
    setGiftQueue((prev) => prev.slice(1));
  }, []);

  // Shared Universal Broadcast Clock (server-authoritative, non-controllable)
  const [playbackSeconds, setPlaybackSeconds] = useState(0);
  const snapshotVersionRef = useRef(-1);
  const executionRevisionRef = useRef(-1);
  const initializedReplayRef = useRef<string>("");
  const [reconnectToken, setReconnectToken] = useState(0);
  const [acceptedLive, setAcceptedLive] = useState<any>(null);

  const spectatorWsUrl = useMemo(
    () => (id ? buildSpectatorWsUrl(API, id) : undefined),
    [id],
  );

  const spectatorStream = useMatchSpectatorStream({
    matchId: id || "",
    enabled: Boolean(id && id !== "u2a-006-showcase" && !isSimulatedBase),
    wsUrl: spectatorWsUrl || undefined,
    isAuthenticated: isViewerAuthenticated,
    requestTicket: isViewerAuthenticated ? requestSpectatorTicket : undefined,
    onResyncRequired: () => {
      snapshotVersionRef.current = -1;
      executionRevisionRef.current = -1;
      setReconnectToken((value) => value + 1);
      void refetchViewerData();
      void refetchLiveState();
      void refetchAppliedTactics();
    },
    onGiftReceived: (g: any) => {
      enqueueGift(g);
    },
  });
  const isSimulatedMatch = isSimulatedBase && !acceptedLive && !spectatorStream.lastFrame;
  const [audioAtmosphere, setAudioAtmosphere] = useState(false);

  // End-whistle -> Owner Authority governance (backend validates completion, ownership and idempotency).
  const isMatchComplete =
    canonicalBroadcastPhase({
      status: acceptedLive?.status || liveState?.status || spectatorStream.latestScore?.status,
      phase: acceptedLive?.phase || liveState?.phase,
    }) === "full_time";
  useMatchFullTimeGovernance(
    id,
    spectatorStream.recentEvents,
    Boolean(id && id !== "u2a-006-showcase" && isViewerAuthenticated),
    isMatchComplete,
    refreshOwner
  );

  // Active Tab
  const [activeTab, setActiveTab] = useState<"pitch" | "lineups" | "tactics" | "pre_match" | "post_match" | "commentary">("pitch");
  // Never block the live match pitch with an auto-expanded walkout wall; users can open Lineups tab anytime.
  const [showKickoffLineups, setShowKickoffLineups] = useState<boolean>(false);

  // Pitch Overlay & Camera Perspective Toggles
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [showTactics, setShowTactics] = useState(false);
  const [showLanes, setShowLanes] = useState(false);
  const [showVoronoi, setShowVoronoi] = useState(false);
  const [showShotMap, setShowShotMap] = useState(false);
  const [tacticalBanner, setTacticalBanner] = useState<string | null>(null);
  const [dismissedNudgeId, setDismissedNudgeId] = useState<string | null>(null);
  const tacticalFlashTimerRef = useRef<number | null>(null);
  const [cameraMode, setCameraMode] = useState<"2d" | "2.5d" | "zoom" | "webgl">("2d");
  const [highlightLevel, setHighlightLevel] = useState<HighlightLevel>("key");
  const [halftimeCleared, setHalftimeCleared] = useState(false);
  const [selectedPlayer, setSelectedPlayer] = useState<string | null>(null);

  // Lineup preview formation state (tactical parameters below reflect read-only authoritative backend state)
  const [formation, setFormation] = useState("4-3-3");

  useEffect(() => {
    const recent = (liveState as any)?.recent_gifts;
    if (Array.isArray(recent) && recent.length > 0) {
      const latest = recent[recent.length - 1];
      enqueueGift(latest);
    }
  }, [liveState, enqueueGift]);

  useEffect(() => {
    if (!liveState) return;
    const version = Number(liveState.snapshot_version ?? 0);
    const incomingRevision = Number((liveState as any).execution_revision ?? -1);
    if (incomingRevision >= 0 && incomingRevision < executionRevisionRef.current) return;
    if (incomingRevision <= executionRevisionRef.current && version < snapshotVersionRef.current) return;
    const revisionAdvanced = incomingRevision > executionRevisionRef.current;
    if (incomingRevision >= 0) {
      executionRevisionRef.current = incomingRevision;
    }
    snapshotVersionRef.current = version;
    setAcceptedLive(liveState);
    if (revisionAdvanced) {
      void refetchAppliedTactics();
    }
    const sessionPos = deriveUniversalBroadcastPosition(liveState.broadcast_session);
    const candidateTime = sessionPos ?? Number(liveState.time_seconds);
    if (Number.isFinite(candidateTime)) {
      if (isActiveCanonicalBroadcast(canonicalStatus(liveState))) {
        setPlaybackSeconds(candidateTime);
      } else {
        setPlaybackSeconds((prev) => Math.max(prev, candidateTime));
      }
    }
  }, [liveState, refetchAppliedTactics]);

  useEffect(() => {
    if (isActiveCanonicalBroadcast(canonicalStatus(acceptedLive))) return;
    const streamTime = Number(spectatorStream.lastFrame?.time_seconds);
    if (!Number.isFinite(streamTime)) return;
    setPlaybackSeconds((prev) => Math.max(prev, streamTime));
  }, [acceptedLive, spectatorStream.lastFrame?.time_seconds]);

  const broadcastSession =
    acceptedLive?.broadcast_session || viewerData?.broadcast_session || (m as any)?.broadcast_session || null;

  const recordedFrames = useMemo(
    () => (viewerData?.frames?.length ? viewerData.frames : m?.frames || []),
    [viewerData?.frames, m?.frames],
  );
  const timedRecordedFrames = useMemo<Array<Record<string, any> & { timeSeconds: number; clockMinute: number }>>(
    () =>
      recordedFrames.map((frame: any) => ({
        ...frame,
        timeSeconds: Number(frame?.time_seconds ?? frame?.timeSeconds ?? 0),
        clockMinute: Number(frame?.clock_minute ?? frame?.clockMinute ?? 0),
      })),
    [recordedFrames],
  );
  const replayDurationSeconds = useMemo(() => {
    const lastFrameSec =
      timedRecordedFrames.length > 0
        ? timedRecordedFrames[timedRecordedFrames.length - 1].timeSeconds
        : 0;
    return Math.max(
      lastFrameSec,
      Number(
        broadcastSession?.assigned_duration_seconds ||
          viewerData?.duration_seconds ||
          m?.duration_seconds ||
          0,
      ),
    );
  }, [timedRecordedFrames, broadcastSession?.assigned_duration_seconds, viewerData?.duration_seconds, m?.duration_seconds]);

  // Universal shared broadcast (server-authoritative, strictly 1.0x, read-only) vs. recorded replay archive
  // (local inspection only: seek, pause, speed, instant replay never touch shared state).
  const lifecycleStatus = canonicalStatus(acceptedLive || liveState);
  const isSharedLiveBroadcast = lifecycleStatus
    ? isActiveCanonicalBroadcast(lifecycleStatus)
    : Boolean(
        spectatorStream.lastFrame ||
          broadcastSession?.pause_replay_enabled === false ||
          (viewerData as any)?.pause_replay_enabled === false ||
          broadcastSession?.sync_strategy === "canonical_live_execution" ||
          String(broadcastSession?.broadcast_status || broadcastSession?.status || "").toLowerCase() === "live",
      );
  const canLocalReplay = !isSharedLiveBroadcast && !isSimulatedMatch && timedRecordedFrames.length >= 2;
  const [replayPaused, setReplayPaused] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState<0.5 | 1 | 2 | 4>(2);
  const [instantReplayActive, setInstantReplayActive] = useState(false);
  const triggerInstantReplay = useCallback((startSeconds: number) => {
    setPlaybackSeconds(Math.max(0, startSeconds));
    setReplayPaused(false);
    setInstantReplayActive(true);
  }, []);
  const exitInstantReplay = useCallback(() => setInstantReplayActive(false), []);

  // Synchronize late joiners / reconnectors cleanly to shared server-authoritative broadcast position.
  useEffect(() => {
    if (acceptedLive || timedRecordedFrames.length === 0) return;
    if (isSharedLiveBroadcast) {
      const serverPos = deriveUniversalBroadcastPosition(broadcastSession);
      if (serverPos !== null && Number.isFinite(serverPos)) {
        setPlaybackSeconds((prev) => Math.max(prev, serverPos));
        return;
      }
    }
    const key = `${id || ""}:${timedRecordedFrames.length}:${timedRecordedFrames[0].timeSeconds}`;
    if (initializedReplayRef.current === key) return;
    initializedReplayRef.current = key;
    if (timedRecordedFrames[0].timeSeconds > 0) {
      setPlaybackSeconds(timedRecordedFrames[0].timeSeconds);
    }
  }, [id, acceptedLive, timedRecordedFrames, broadcastSession, isSharedLiveBroadcast]);

  const allMatchEvents = useMemo(
    () => (viewerData?.events?.length ? viewerData.events : m?.events || []),
    [viewerData?.events, m?.events],
  );

  const highlightWindows = useMemo(
    () =>
      buildHighlightWindows(
        allMatchEvents as any[],
        replayDurationSeconds,
        highlightLevel,
        String(m?.home_club_id || viewerData?.home_team?.team_id || ""),
        String(m?.away_club_id || viewerData?.away_team?.team_id || ""),
      ),
    [allMatchEvents, replayDurationSeconds, highlightLevel, m?.home_club_id, m?.away_club_id, viewerData?.home_team?.team_id, viewerData?.away_team?.team_id],
  );
  const halftimeTimeSec = useMemo(
    () => resolveHalftimeTimeSeconds(allMatchEvents as any[], timedRecordedFrames as any[], replayDurationSeconds),
    [allMatchEvents, timedRecordedFrames, replayDurationSeconds],
  );
  const highlightClockScaleRef = useRef<number>(1);

  // Monotonic Football Manager-paced wall-clock progression for recorded broadcast timelines.
  useEffect(() => {
    if (isSimulatedMatch || acceptedLive || spectatorStream.lastFrame || timedRecordedFrames.length < 2) {
      return undefined;
    }
    let lastTickMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    const timer = window.setInterval(() => {
      const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
      const deltaMs = Math.max(0, nowMs - lastTickMs);
      lastTickMs = nowMs;
      if (canLocalReplay && replayPaused) return;
      const baseScale = canLocalReplay ? (instantReplayActive ? 0.75 : replaySpeed) : 1;
      const fmScale = highlightClockScaleRef.current;
      if (fmScale <= 0) return;
      const localScale = baseScale * fmScale;
      setPlaybackSeconds((current) => {
        const authoritativePos = canLocalReplay ? null : deriveUniversalBroadcastPosition(broadcastSession, Date.now());
        if (authoritativePos !== null && Number.isFinite(authoritativePos)) {
          return Math.max(current, Math.min(replayDurationSeconds || authoritativePos, authoritativePos));
        }
        const stepped = stepReplayClock({
          currentTimeSeconds: current,
          deltaMs: deltaMs * localScale,
          durationSeconds: replayDurationSeconds,
        });
        if (
          highlightLevel !== "full" &&
          !halftimeCleared &&
          halftimeTimeSec > 0 &&
          current < halftimeTimeSec &&
          stepped >= halftimeTimeSec
        ) {
          return halftimeTimeSec;
        }
        return stepped;
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [
    acceptedLive,
    spectatorStream.lastFrame,
    timedRecordedFrames.length,
    replayDurationSeconds,
    broadcastSession,
    canLocalReplay,
    replayPaused,
    replaySpeed,
    instantReplayActive,
    highlightLevel,
    halftimeCleared,
    halftimeTimeSec,
  ]);

  const replayPair = useMemo(
    () =>
      timedRecordedFrames.length > 0
        ? seekTime(timedRecordedFrames, playbackSeconds)
        : { left: null, right: null, t: 0 },
    [timedRecordedFrames, playbackSeconds],
  );
  const activeReplayFrame = useMemo(
    () => (replayPair.t >= 0.5 && replayPair.right ? replayPair.right : replayPair.left),
    [replayPair],
  );

  const presentationPkg: any =
    (viewerData as any)?.presentation_package || (m as any)?.presentation_package || null;
  const homePresentationTeam: any = presentationPkg?.home || null;
  const awayPresentationTeam: any = presentationPkg?.away || null;

  const playerNameById = useMemo<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    const register = (rawId: unknown, rawName: unknown) => {
      const pid = String(rawId || "").trim();
      const name = String(rawName || "").trim();
      if (!pid || !name) return;
      const lowered = name.toLowerCase();
      if (lowered === "unnamed" || lowered === "unknown" || /^#?\d+$/.test(name)) return;
      if (!map[pid]) map[pid] = name;
    };
    const scanRoster = (rows: any[] | undefined | null) => {
      if (!Array.isArray(rows)) return;
      for (const p of rows) {
        register(p?.player_id || p?.id, p?.player_name || p?.display_name || p?.name);
      }
    };
    scanRoster(homePresentationTeam?.starters);
    scanRoster(homePresentationTeam?.bench);
    scanRoster(awayPresentationTeam?.starters);
    scanRoster(awayPresentationTeam?.bench);
    scanRoster((matchReport as any)?.player_stats);
    scanRoster((viewerData as any)?.home_team?.players);
    scanRoster((viewerData as any)?.away_team?.players);
    for (const ev of allMatchEvents as any[]) {
      register(ev?.primary_player_id || ev?.player_id, ev?.primary_player_name || ev?.player_name);
      register(ev?.secondary_player_id, ev?.secondary_player_name);
    }
    return map;
  }, [homePresentationTeam, awayPresentationTeam, matchReport, viewerData, allMatchEvents]);

  const enrichPitchPlayer = useCallback(
    (p: any) => {
      const pid = String(p?.player_id || p?.id || "");
      const rawName = String(p?.player_name || p?.name || p?.label || "").trim();
      const isBadName = !rawName || /^#?\d+$/.test(rawName) || rawName.toLowerCase() === "unnamed";
      const resolved = (!isBadName ? rawName : "") || (pid ? playerNameById[pid] : "") || "";
      if (!resolved || resolved === p?.name) return p;
      return { ...p, name: resolved, player_name: resolved };
    },
    [playerNameById],
  );

  const isPlayerActiveOnPitch = (p: any) =>
    p?.active !== false && String(p?.state || "").toLowerCase() !== "sent_off";

  const homeLivePitch = useMemo(
    () =>
      (
        spectatorStream.lastFrame?.players ||
        acceptedLive?.pitch_players ||
        liveState?.pitch_players ||
        activeReplayFrame?.players ||
        activeReplayFrame?.pitch_players ||
        []
      )
        .filter((p: any) => isPlayerActiveOnPitch(p) && p.is_home !== false && String(p.side || "home").toLowerCase() !== "away")
        .map(enrichPitchPlayer),
    [spectatorStream.lastFrame, acceptedLive?.pitch_players, liveState?.pitch_players, activeReplayFrame, enrichPitchPlayer],
  );
  const awayLivePitch = useMemo(
    () =>
      (
        spectatorStream.lastFrame?.players ||
        acceptedLive?.pitch_players ||
        liveState?.pitch_players ||
        activeReplayFrame?.players ||
        activeReplayFrame?.pitch_players ||
        []
      )
        .filter((p: any) => isPlayerActiveOnPitch(p) && (p.is_home === false || String(p.side || "").toLowerCase() === "away"))
        .map(enrichPitchPlayer),
    [spectatorStream.lastFrame, acceptedLive?.pitch_players, liveState?.pitch_players, activeReplayFrame, enrichPitchPlayer],
  );

  const minute = useMemo(() => {
    if (isSimulatedMatch) {
      return 90;
    }
    if (
      acceptedLive &&
      isActiveCanonicalBroadcast(canonicalStatus(acceptedLive)) &&
      acceptedLive.minute !== undefined
    ) {
      return Math.max(0, Math.round(Number(acceptedLive.minute)));
    }
    if (spectatorStream.latestScore?.minute !== undefined) {
      return Math.max(0, Math.round(Number(spectatorStream.latestScore.minute)));
    }
    if (spectatorStream.lastFrame?.clock_minute !== undefined) {
      return Math.max(0, Math.round(Number(spectatorStream.lastFrame.clock_minute)));
    }
    if (acceptedLive?.minute !== undefined) {
      return Math.max(0, Math.round(Number(acceptedLive.minute)));
    }
    if (replayPair.left) {
      const leftMin = Number(replayPair.left.clockMinute ?? 0);
      const rightMin = Number(replayPair.right?.clockMinute ?? leftMin);
      return Math.max(0, Math.round(leftMin + (rightMin - leftMin) * replayPair.t));
    }
    return 0;
  }, [isSimulatedMatch, spectatorStream.latestScore?.minute, spectatorStream.lastFrame?.clock_minute, acceptedLive?.minute, replayPair]);

  const phaseName = isSimulatedMatch
    ? "full_time"
    : (acceptedLive || liveState)
      ? canonicalBroadcastPhase(acceptedLive || liveState)
      : String(
          spectatorStream.latestScore?.status ||
            spectatorStream.lastFrame?.phase ||
            activeReplayFrame?.phase ||
            "",
        ).toLowerCase();
  // Only the real half-time break counts; "first_half" / "second_half" merely contain the word "half".
  const isHalftime = /^(half_?time|half_time_break|ht|break)$/.test(phaseName.replace(/[\s-]+/g, "_"));
  const matchAds = useMatchCommercialInventory(id, true);

  const shown = useMemo(() => {
    const baseEvents = acceptedLive?.timeline?.length
      ? acceptedLive.timeline
      : acceptedLive?.events?.length
        ? acceptedLive.events
        : viewerData?.events?.length
          ? viewerData.events
          : m?.events || [];
    const streamEvents = spectatorStream.recentEvents || [];
    const combined = [...baseEvents, ...streamEvents];
    const seen = new Set<string>();
    const filtered: any[] = [];
    const isLiveAuthoritative = Boolean(acceptedLive || spectatorStream.lastFrame);
    for (const ev of combined) {
      if (!ev) continue;
      const evMin = Number(ev.minute ?? ev.clock_minute ?? 0);
      const evSec = ev.time_seconds !== undefined ? Number(ev.time_seconds) : null;
      if (!isLiveAuthoritative && !isSimulatedMatch) {
        if (evSec !== null && Number.isFinite(evSec)) {
          if (evSec > playbackSeconds + 0.05) continue;
        } else if (evMin > minute + 0.2) {
          continue;
        }
      }
      const key = String(
        ev.event_id ||
          ev.id ||
          `${evMin}:${ev.type || ev.event_type || ""}:${ev.team || ev.side || ""}:${ev.text || ev.commentary || ev.banner_text || ev.description || ""}`,
      );
      if (seen.has(key)) continue;
      seen.add(key);
      filtered.push({
        ...ev,
        minute: evMin,
        type: ev.type || ev.event_type,
        team: ev.team || ev.side,
      });
    }
    return filtered;
  }, [isSimulatedMatch, acceptedLive, viewerData?.events, m?.events, spectatorStream.recentEvents, spectatorStream.lastFrame, playbackSeconds, minute]);

  const commentary = useMemo(() => {
    const played = timedRecordedFrames;
    const isLiveAuthoritative = Boolean(acceptedLive || spectatorStream.lastFrame);
    const calls = played
      .filter((frame: { overlay_text?: string; clockMinute?: number; timeSeconds?: number }) => {
        if (!frame.overlay_text) return false;
        if (!isLiveAuthoritative && Number.isFinite(frame.timeSeconds)) {
          return Number(frame.timeSeconds) <= playbackSeconds + 0.05;
        }
        return Number(frame.clockMinute || 0) <= minute + 0.2;
      })
      .map((frame: { overlay_text?: string; clockMinute?: number }) => ({
        minute: Math.max(1, Math.round(Number(frame.clockMinute || 0))),
        text: String(frame.overlay_text),
        type: "open_play",
      }));
    const merged: Array<{ minute: number; text?: string; title?: string; description?: string; type?: string }> = [];
    for (const item of [...shown, ...calls].sort((left: { minute: number }, right: { minute: number }) => Number(left.minute) - Number(right.minute))) {
      const text = String(item.text || item.commentary || item.banner_text || item.title || item.description || "");
      if (!text) continue;
      if (merged.length && String(merged[merged.length - 1].text || merged[merged.length - 1].title || "") === text) continue;
      merged.push(item);
    }
    return merged;
  }, [shown, timedRecordedFrames, acceptedLive, spectatorStream.lastFrame, playbackSeconds, minute]);

  const watchingLive = Boolean(acceptedLive || spectatorStream.lastFrame);
  const liveActionType =
    (spectatorStream.lastFrame as { active_event?: { event_type?: string }; event_type?: string } | null)?.active_event
      ?.event_type ||
    (spectatorStream.lastFrame as { event_type?: string } | null)?.event_type ||
    acceptedLive?.active_event_type ||
    null;
  const latestShown = shown.length ? shown[shown.length - 1] : null;
  const latestHighlight =
    latestShown &&
    isMatchHighlight(latestShown.type) &&
    Math.abs(Number(minute) - Number(latestShown.minute || 0)) <= 1;
  const pictureKey = watchingLive
    ? highlightPictureKey({
        serverEventId: acceptedLive?.highlight_event_id,
        serverFrameCount: Array.isArray(acceptedLive?.highlight_frames) ? acceptedLive.highlight_frames.length : 0,
        liveActionType,
        latestIsHighlight: Boolean(latestHighlight),
        latestEventId: latestShown?.event_id || latestShown?.id,
      })
    : "";
  const [pictureOn, setPictureOn] = useState(false);
  const [highlightClip, setHighlightClip] = useState<HighlightSample[] | null>(null);
  const lastHandledTransitionFrameIdRef = useRef<string | null>(null);

  useEffect(() => {
    const transitionFrameId = spectatorStream.lastEngineTransitionFrame?.frame_id;
    if (!transitionFrameId || transitionFrameId === lastHandledTransitionFrameIdRef.current) {
      return;
    }
    lastHandledTransitionFrameIdRef.current = transitionFrameId;
    setHighlightClip(null);
    if (highlightLevel !== "full") {
      setPictureOn(false);
    }
    void refetchViewerData();
    void refetchLiveState();
  }, [spectatorStream.lastEngineTransitionFrame?.frame_id, highlightLevel, refetchViewerData, refetchLiveState]);
  const [highlightClock, setHighlightClock] = useState(0);
  const pitchMemoryRef = useRef<HighlightSample[]>([]);
  const serverClipRef = useRef<HighlightSample[]>([]);
  serverClipRef.current = serverHighlightSamples(acceptedLive?.highlight_frames);
  useEffect(() => {
    if (!watchingLive) return;
    const frame = spectatorStream.lastFrame;
    const players = (frame?.players?.length ? frame.players : acceptedLive?.pitch_players) as
      | Array<Record<string, unknown>>
      | undefined;
    if (!players?.length) return;
    const matchSeconds = Number(frame?.time_seconds);
    pitchMemoryRef.current = rememberPitchSample(pitchMemoryRef.current, {
      matchSeconds: Number.isFinite(matchSeconds) ? matchSeconds : null,
      players,
      ball: frame?.ball || acceptedLive?.ball,
    });
  }, [watchingLive, spectatorStream.lastFrame, acceptedLive?.pitch_players, acceptedLive?.ball]);
  useEffect(() => {
    if (!watchingLive) {
      setPictureOn(false);
      setHighlightClip(null);
      return undefined;
    }
    if (highlightLevel === "full") {
      setPictureOn(true);
      setHighlightClip(null);
      return undefined;
    }
    if (!pictureKey) {
      const timer = window.setTimeout(() => {
        setPictureOn(false);
        setHighlightClip(null);
      }, 4000);
      return () => window.clearTimeout(timer);
    }
    const served = serverClipRef.current;
    const clip = highlightReel(served.length >= 2 ? served : pitchMemoryRef.current);
    const start = clip[0]?.timeSeconds ?? 0;
    const end = clip[clip.length - 1]?.timeSeconds ?? start;
    setHighlightClip(clip);
    setHighlightClock(start);
    setPictureOn(true);
    const playMs = highlightPlaySeconds(clip) * 1000;
    const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
    const tick = window.setInterval(() => {
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      const t = Math.min(1, (now - startedAt) / playMs);
      setHighlightClock(start + (end - start) * t);
    }, 80);
    const hide = window.setTimeout(() => {
      setPictureOn(false);
      setHighlightClip(null);
    }, playMs + 3000);
    return () => {
      window.clearInterval(tick);
      window.clearTimeout(hide);
    };
  }, [watchingLive, pictureKey, highlightLevel]);
  const playingHighlight = Boolean(watchingLive && pictureOn && highlightClip && highlightClip.length > 0);
  const highlightCaption = useMemo(() => {
    for (let index = shown.length - 1; index >= 0; index -= 1) {
      const event = shown[index];
      if (!isMatchHighlight(event?.type)) continue;
      const text = String(event.text || event.commentary || event.banner_text || event.description || event.title || "").trim();
      if (text) return text;
    }
    return "The move is on.";
  }, [shown]);

  const isRecordedReplay = !isSimulatedMatch && !acceptedLive && !spectatorStream.lastFrame && timedRecordedFrames.length >= 2;
  const timelineModel = useMemo(() => buildTimelineModel(timedRecordedFrames as any, (viewerData?.events?.length ? viewerData.events : m?.events) || [], replayDurationSeconds), [timedRecordedFrames, viewerData?.events, m?.events, replayDurationSeconds]);

  // Authoritative live stats win; otherwise derive only what shown events can honestly support
  // (shot attempts and cards). Possession, xG, etc. stay "—" rather than being invented.
  const liveStats = useMemo(() => {
    if (acceptedLive?.stats) return acceptedLive.stats;
    if (matchReport?.stats) return matchReport.stats;
    if (viewerData?.stats) return viewerData.stats;
    if ((m as any)?.stats) return (m as any).stats;
    if ((m as any)?.narrative?.stats) return (m as any).narrative.stats;
    const homeId = String(viewerData?.home_team?.team_id || "");
    const awayId = String(viewerData?.away_team?.team_id || "");
    const sideOf = (ev: any): "home" | "away" | null => {
      const t = String(ev?.team || ev?.side || ev?.team_id || "").toLowerCase();
      if (t === "home" || (homeId && t === homeId.toLowerCase())) return "home";
      if (t === "away" || (awayId && t === awayId.toLowerCase())) return "away";
      return null;
    };
    const rows: any[] = Array.isArray(shown) ? (shown as any[]) : [];
    if (!rows.length) return undefined;
    const tally = { hs: 0, as: 0, hy: 0, ay: 0, hr: 0, ar: 0, known: 0 };
    for (const ev of rows) {
      const type = String(ev?.type || ev?.event_type || "").toLowerCase();
      const sd = sideOf(ev);
      if (!sd) continue;
      if (["shot", "miss", "save", "goal", "penalty_goal"].includes(type)) {
        tally.known += 1;
        if (sd === "home") tally.hs += 1;
        else tally.as += 1;
      } else if (type === "yellow_card") {
        tally.known += 1;
        if (sd === "home") tally.hy += 1;
        else tally.ay += 1;
      } else if (type === "red_card") {
        tally.known += 1;
        if (sd === "home") tally.hr += 1;
        else tally.ar += 1;
      }
    }
    if (!tally.known) return undefined;
    return {
      home_shots: tally.hs,
      away_shots: tally.as,
      home_yellow_cards: tally.hy,
      away_yellow_cards: tally.ay,
      home_red_cards: tally.hr,
      away_red_cards: tally.ar,
    } as any;
  }, [acceptedLive?.stats, matchReport?.stats, viewerData?.stats, (m as any)?.stats, (m as any)?.narrative?.stats, shown, viewerData?.home_team?.team_id, viewerData?.away_team?.team_id]);

  // Synchronize Procedural Web Audio Engine with stadium audio toggle and active match events
  useEffect(() => {
    sharedMatchAudio.setEnabled(audioAtmosphere);
  }, [audioAtmosphere]);

  useEffect(() => {
    return () => {
      sharedMatchAudio.setEnabled(false);
      if (tacticalFlashTimerRef.current) {
        window.clearTimeout(tacticalFlashTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!audioAtmosphere) return;
    const activeEv =
      (spectatorStream.lastFrame as any)?.active_event?.event_type ||
      (spectatorStream.lastFrame as any)?.event_type ||
      acceptedLive?.active_event_type ||
      activeReplayFrame?.active_event?.event_type ||
      activeReplayFrame?.event_type ||
      null;
    const rawBall =
      spectatorStream.lastFrame?.ball || acceptedLive?.ball || activeReplayFrame?.ball || null;
    const rawBx = Number(rawBall?.position?.x ?? rawBall?.x ?? 50);
    const normBx = Number.isFinite(rawBx) ? (rawBx > 1.5 ? rawBx / 100 : rawBx) : 0.5;
    const rawBy = Number(rawBall?.position?.y ?? rawBall?.y ?? 50);
    const normBy = Number.isFinite(rawBy) ? (rawBy > 1.5 ? rawBy / 100 : rawBy) : 0.5;
    const institutionalAtmosphere = spectatorStream.matchMetadata?.institutional_atmosphere as
      | Record<string, any>
      | undefined;
    const homeAtmosphere = institutionalAtmosphere?.home;
    const awayAtmosphere = institutionalAtmosphere?.away;
    const homeIntensity = Number(homeAtmosphere?.crowd_intensity);
    const awayIntensity = Number(awayAtmosphere?.crowd_intensity);
    const availableIntensities = [homeIntensity, awayIntensity].filter(Number.isFinite);
    const crowdIntensity =
      availableIntensities.length > 0
        ? availableIntensities.reduce((total, value) => total + value, 0) / availableIntensities.length
        : null;
    const momentum = momentumAt(m?.narrative?.momentum, minute);
    const dominantMood =
      momentum >= 0
        ? String(homeAtmosphere?.dominant_mood || awayAtmosphere?.dominant_mood || "")
        : String(awayAtmosphere?.dominant_mood || homeAtmosphere?.dominant_mood || "");
    sharedMatchAudio.updateAtmosphere({
      ballX: normBx,
      ballY: normBy,
      dangerZone: (activeReplayFrame as any)?.danger_zone || null,
      eventType: activeEv,
      minute,
      momentum,
      crowdIntensity,
      dominantMood,
    });
  }, [
    audioAtmosphere,
    spectatorStream.lastFrame,
    acceptedLive,
    activeReplayFrame,
    minute,
    m?.narrative?.momentum,
    spectatorStream.matchMetadata,
  ]);

  const recentSubstitution = useMemo(() => {
    const subs = (Array.isArray(shown) ? shown : []).filter(
      (ev: any) => String(ev?.type || ev?.event_type || "").toLowerCase() === "substitution",
    );
    const latest = subs[subs.length - 1];
    if (!latest) return null;
    const subMin = Number(latest.minute ?? latest.clock_minute ?? 0);
    return Math.abs(minute - subMin) <= 2 ? latest : null;
  }, [shown, minute]);

  const extractedShotMarkers = useMemo(
    () => extractShotMarkers(allMatchEvents as ReadonlyArray<Record<string, any>>),
    [allMatchEvents],
  );
  const authoritativeXgTotals = useMemo(
    () => ({
      home: liveStats?.home_expected_goals ?? null,
      away: liveStats?.away_expected_goals ?? null,
    }),
    [liveStats?.home_expected_goals, liveStats?.away_expected_goals],
  );

  const handleSwitchTo2DCompanion = useCallback(() => {
    setCameraMode("2d");
  }, []);

  const highlightPitchFrames = useMemo(
    () =>
      playingHighlight
        ? (highlightClip || []).map((sample) => ({
            time_seconds: sample.timeSeconds,
            players: sample.players,
            ball: sample.ball,
          }))
        : recordedFrames,
    [playingHighlight, highlightClip, recordedFrames],
  );

  const webglMatchViewState = useMemo(() => {
    const homeMeta: any = (viewerData as any)?.home_team || (m as any)?.home_team;
    const awayMeta: any = (viewerData as any)?.away_team || (m as any)?.away_team;
    const resolvedSourceKind = pitchSource({
      matchId: id,
      hasSnapshot: Boolean(acceptedLive?.pitch_players?.length || spectatorStream.lastFrame?.players?.length),
      hasFrames: recordedFrames.length > 0,
    });
    const hName = String(m?.home_name || homeMeta?.team_name || "Home");
    const aName = String(m?.away_name || awayMeta?.team_name || "Away");
    return {
      match_id: String(id || m?.id || ""),
      canonical_match_id: String(id || m?.id || ""),
      source: resolvedSourceKind === "demo" ? ("demo" as const) : ("canonical" as const),
      match_label: `${hName} vs ${aName}`,
      home_team: {
        team_id: String(m?.home_club_id || homeMeta?.team_id || "home"),
        team_name: hName,
        short_name: hName.slice(0, 3).toUpperCase(),
        formation: acceptedLive?.home?.formation || authoritativeTactics?.homeFormation || formation,
        primary_color: acceptedLive?.home?.primary_color_hex || homeMeta?.primary_color || "#00e87a",
        secondary_color: acceptedLive?.home?.secondary_color_hex || homeMeta?.secondary_color,
        accent_color: acceptedLive?.home?.accent_color_hex || homeMeta?.accent_color,
        goalkeeper_color: acceptedLive?.home?.goalkeeper_color || homeMeta?.goalkeeper_color || "#f8fafc",
      },
      away_team: {
        team_id: String(m?.away_club_id || awayMeta?.team_id || "away"),
        team_name: aName,
        short_name: aName.slice(0, 3).toUpperCase(),
        formation: acceptedLive?.away?.formation || authoritativeTactics?.awayFormation || formation,
        primary_color: acceptedLive?.away?.primary_color_hex || awayMeta?.primary_color || "#ffb800",
        secondary_color: acceptedLive?.away?.secondary_color_hex || awayMeta?.secondary_color,
        accent_color: acceptedLive?.away?.accent_color_hex || awayMeta?.accent_color,
        goalkeeper_color: acceptedLive?.away?.goalkeeper_color || awayMeta?.goalkeeper_color || "#111827",
      },
      frames: highlightPitchFrames as any,
      events: shown,
      is_owner_or_manager: false,
      duration_seconds: replayDurationSeconds,
    };
  }, [
    id,
    m?.id,
    m?.home_name,
    m?.away_name,
    m?.home_club_id,
    m?.away_club_id,
    (m as any)?.home_team,
    (m as any)?.away_team,
    (viewerData as any)?.home_team,
    (viewerData as any)?.away_team,
    acceptedLive?.home?.formation,
    acceptedLive?.home?.primary_color_hex,
    acceptedLive?.home?.secondary_color_hex,
    acceptedLive?.home?.accent_color_hex,
    acceptedLive?.home?.goalkeeper_color,
    acceptedLive?.away?.formation,
    acceptedLive?.away?.primary_color_hex,
    acceptedLive?.away?.secondary_color_hex,
    acceptedLive?.away?.accent_color_hex,
    acceptedLive?.away?.goalkeeper_color,
    acceptedLive?.pitch_players?.length,
    spectatorStream.lastFrame?.players?.length,
    authoritativeTactics?.homeFormation,
    authoritativeTactics?.awayFormation,
    formation,
    highlightPitchFrames,
    recordedFrames.length,
    shown,
    replayDurationSeconds,
  ]);

  const effectiveLive3DFrame = useMemo(() => {
    if (playingHighlight) return null;
    if (spectatorStream.lastFrame) return spectatorStream.lastFrame;
    if (!acceptedLive?.pitch_players?.length) return null;
    const rawTime = Number(
      acceptedLive?.elapsed_broadcast_seconds ??
        acceptedLive?.shared_clock_second ??
        playbackSeconds ??
        0,
    );
    return buildSpectatorFrameFromLiveSnapshot({
      snapshotVersion: Number(acceptedLive?.snapshot_version ?? 0),
      timeSeconds: Number.isFinite(rawTime) ? rawTime : 0,
      clockMinute: Number(acceptedLive?.minute ?? minute ?? 0),
      phase: acceptedLive?.phase ?? phaseName,
      homeScore: Number(acceptedLive?.home?.score ?? 0),
      awayScore: Number(acceptedLive?.away?.score ?? 0),
      homeTeamId: String(m?.home_club_id || (viewerData as any)?.home_team?.team_id || "home"),
      awayTeamId: String(m?.away_club_id || (viewerData as any)?.away_team?.team_id || "away"),
      pitchPlayers: acceptedLive.pitch_players,
      ball: acceptedLive.ball,
      activeEventId: acceptedLive?.active_event_id ?? null,
      eventBanner: acceptedLive?.event_banner ?? null,
    });
  }, [
    playingHighlight,
    spectatorStream.lastFrame,
    acceptedLive,
    playbackSeconds,
    minute,
    phaseName,
    m?.home_club_id,
    m?.away_club_id,
    (viewerData as any)?.home_team?.team_id,
    (viewerData as any)?.away_team?.team_id,
  ]);

  if (isLoading) return <Loading label="Loading match" />;
  if (isError || !m) {
    return (
      <div
        data-testid="match-unavailable"
        className="rounded-2xl border border-white/10 bg-slate-950 p-8 text-white"
      >
        <p className="text-lg font-black">This match is not on the pitch yet.</p>
        <Link to="/app/competitions" className="mt-4 inline-flex text-sm font-black uppercase tracking-wider text-emerald-300">
          Back to matches
        </Link>
      </div>
    );
  }

  const fallbackScore = shown
    .filter((e: any) => e.type === "goal" || e.type === "penalty_goal")
    .reduce((acc: any, e: any) => ({ ...acc, [e.team]: (acc[e.team] || 0) + 1 }), {
      home: 0,
      away: 0,
    });

  const canonicalScore = isActiveCanonicalBroadcast(canonicalStatus(acceptedLive)) ? acceptedLive : null;
  const score = {
    home: isSimulatedMatch
      ? (matchReport?.home_score ?? (m as any).home_goals ?? fallbackScore.home)
      : (canonicalScore?.home?.score ??
          spectatorStream.latestScore?.home_score ??
          spectatorStream.lastFrame?.home_score ??
          acceptedLive?.home?.score ??
          liveState?.home?.score ??
          activeReplayFrame?.home_score ??
          (m as any).home_goals ??
          fallbackScore.home),
    away: isSimulatedMatch
      ? (matchReport?.away_score ?? (m as any).away_goals ?? fallbackScore.away)
      : (canonicalScore?.away?.score ??
          spectatorStream.latestScore?.away_score ??
          spectatorStream.lastFrame?.away_score ??
          acceptedLive?.away?.score ??
          liveState?.away?.score ??
          activeReplayFrame?.away_score ??
          (m as any).away_goals ??
          fallbackScore.away),
  };
  const replayFinished =
    !acceptedLive &&
    !spectatorStream.lastFrame &&
    timedRecordedFrames.length > 1 &&
    replayDurationSeconds > 0 &&
    playbackSeconds >= replayDurationSeconds - 0.001;
  const done =
    isSimulatedMatch ||
    phaseName === "completed" ||
    phaseName === "full_time" ||
    phaseName === "fulltime" ||
    replayFinished;
  const hasAuthoritativeFeed = Boolean(
    isSimulatedMatch || acceptedLive || spectatorStream.lastFrame || timedRecordedFrames.length > 0,
  );
  // Live xG running totals — aligned to authoritative stats when available
  const liveXg = computeLiveXgTotals(
    extractedShotMarkers.filter((s) => done || s.minute <= minute),
    {
      homeXg: liveStats?.home_expected_goals ?? null,
      awayXg: liveStats?.away_expected_goals ?? null,
      homeShots: liveStats?.home_shots ?? null,
      awayShots: liveStats?.away_shots ?? null,
    },
  );
  const isScheduled =
    phaseName === "pre_match" && minute === 0;
  const authorizedTacticalSide: "home" | "away" | null =
    (appliedTactics as any)?.can_edit_tactics === true &&
    ((appliedTactics as any)?.authorized_tactical_side === "home" || (appliedTactics as any)?.authorized_tactical_side === "away")
      ? (appliedTactics as any).authorized_tactical_side
      : null;
  const side: "home" | "away" =
    authorizedTacticalSide ??
    (m.home_club_id === clubId ? "home" : m.away_club_id === clubId ? "away" : m.narrative?.home_owner_view ? "home" : "away");

  const sourceKind = pitchSource({
    matchId: id,
    hasSnapshot: Boolean(acceptedLive?.pitch_players?.length || spectatorStream.lastFrame?.players?.length),
    hasFrames: recordedFrames.length > 0,
  });

  const managerSide = side === "away" ? acceptedLive?.away : acceptedLive?.home;
  const myAppliedTactics = (appliedTactics as any)?.[side];
  const homeDisplayFormation =
    acceptedLive?.home?.formation || authoritativeTactics?.homeFormation || formation || "—";
  const awayDisplayFormation =
    acceptedLive?.away?.formation || authoritativeTactics?.awayFormation || "—";
  const activeFormation =
    myAppliedTactics?.formation ||
    (side === "away" ? acceptedLive?.away?.formation : acceptedLive?.home?.formation) ||
    (side === "away" ? authoritativeTactics?.awayFormation : authoritativeTactics?.homeFormation) ||
    formation;
  const press = Number(
    (side === "away" ? authoritativeTactics?.awayPressing : authoritativeTactics?.homePressing) ??
      myAppliedTactics?.press_intensity ??
      65,
  );
  const line = Number(
    (side === "away" ? authoritativeTactics?.awayDefensiveLine : authoritativeTactics?.homeDefensiveLine) ??
      myAppliedTactics?.defensive_line ??
      68,
  );
  const tempo = Number(
    (side === "away" ? authoritativeTactics?.awayTempo : authoritativeTactics?.homeTempo) ??
      myAppliedTactics?.tempo ??
      52,
  );
  const risk = Number(myAppliedTactics?.risk_level ?? 45);

  const homeTeamMeta: any = (viewerData as any)?.home_team || (m as any)?.home_team;
  const awayTeamMeta: any = (viewerData as any)?.away_team || (m as any)?.away_team;
  const homePrimaryColor = acceptedLive?.home?.primary_color_hex || homeTeamMeta?.primary_color || "#00e87a";
  const awayPrimaryColor = acceptedLive?.away?.primary_color_hex || awayTeamMeta?.primary_color || "#ffb800";
  const homeSecondaryColor = acceptedLive?.home?.secondary_color_hex || homeTeamMeta?.secondary_color;
  const homeAccentColor = acceptedLive?.home?.accent_color_hex || homeTeamMeta?.accent_color;
  const awaySecondaryColor = acceptedLive?.away?.secondary_color_hex || awayTeamMeta?.secondary_color;
  const awayAccentColor = acceptedLive?.away?.accent_color_hex || awayTeamMeta?.accent_color;
  const homeShortsColor = homeTeamMeta?.shorts_color;
  const awayShortsColor = awayTeamMeta?.shorts_color;
  const homeSocksColor = homeTeamMeta?.socks_color;
  const awaySocksColor = awayTeamMeta?.socks_color;
  const homeKitPattern = (homeTeamMeta?.kit_pattern as KitPattern) || undefined;
  const awayKitPattern = (awayTeamMeta?.kit_pattern as KitPattern) || undefined;
  const homeCrestUrl = acceptedLive?.home?.crest_url || homeTeamMeta?.crest_url;
  const awayCrestUrl = acceptedLive?.away?.crest_url || awayTeamMeta?.crest_url;

  const kitSwatchStyle = (primary: string, secondary?: string, pattern?: KitPattern) => {
    const sec = secondary || "#ffffff";
    const norm = String(pattern || "solid").toLowerCase();
    if (norm === "stripes" || norm === "striped") {
      return { background: `repeating-linear-gradient(90deg, ${primary} 0 4px, ${sec} 4px 8px)` };
    }
    if (norm === "hoops") {
      return { background: `repeating-linear-gradient(180deg, ${primary} 0 4px, ${sec} 4px 8px)` };
    }
    if (norm === "halves") {
      return { background: `linear-gradient(90deg, ${primary} 0 50%, ${sec} 50% 100%)` };
    }
    if (norm === "sash") {
      return { background: `linear-gradient(135deg, ${primary} 0 40%, ${sec} 40% 60%, ${primary} 60% 100%)` };
    }
    if (norm === "chevron") {
      return { background: `linear-gradient(120deg, ${primary} 0 35%, ${sec} 35% 50%, ${primary} 50% 100%)` };
    }
    return { backgroundColor: primary };
  };

  const activeRawPlayers: any[] = (
    spectatorStream.lastFrame?.players ||
    (spectatorStream.lastFrame as any)?.pitch_players ||
    acceptedLive?.pitch_players ||
    activeReplayFrame?.players ||
    activeReplayFrame?.pitch_players ||
    []
  ).filter(isPlayerActiveOnPitch);
  const activeNormalizedPlayers: PitchPlayer[] = activeRawPlayers.map((rawP: any) => {
    const p = enrichPitchPlayer(rawP);
    const rawSide = String(p?.side || "").toLowerCase();
    const pSide = p?.is_home === false || rawSide === "away" ? "away" : "home";
    const rawName = String(p?.player_name || p?.name || p?.label || "").trim();
    const displayName = rawName && !/^#?\d+$/.test(rawName) && rawName.toLowerCase() !== "unnamed" ? rawName : "Player";
    return {
      playerId: String(p?.player_id || p?.id || `${pSide}-${p?.shirt_number || 0}`),
      side: pSide,
      x: Number(p?.x ?? p?.position?.x ?? 0.5),
      y: Number(p?.y ?? p?.position?.y ?? 0.5),
      shirtNumber: Number(p?.shirt_number || 0),
      name: displayName,
      role: String(p?.role || p?.line || ""),
      active: isPlayerActiveOnPitch(p),
      staminaPct: p?.stamina_pct ?? null,
    };
  });

  const activeVarReview: VarReviewSummary | null =
    (spectatorStream.lastFrame as any)?.var_review ||
    acceptedLive?.var_review ||
    (activeReplayFrame as any)?.var_review ||
    null;
  const activeOffsideSnapshot: OffsideSnapshot | null =
    (spectatorStream.lastFrame as any)?.offside_snapshot ||
    acceptedLive?.offside_snapshot ||
    (activeReplayFrame as any)?.offside_snapshot ||
    null;
  const activeCardDetail: CardDetailSummary | null =
    (spectatorStream.lastFrame as any)?.card_detail ||
    acceptedLive?.card_detail ||
    (activeReplayFrame as any)?.card_detail ||
    null;
  const rawNudge = deriveTouchlineNudge({
    players: activeNormalizedPlayers,
    events: shown,
    side,
    minute,
    homeScore: score.home,
    awayScore: score.away,
  });
  const activeTouchlineNudge =
    !done && rawNudge && rawNudge.id !== dismissedNudgeId ? rawNudge : null;

  return (
    <div data-testid="match-center-page" className="grid gap-6 max-md:flex max-md:flex-col lg:grid-cols-12">
      <div className="space-y-6 max-md:flex max-md:flex-col lg:col-span-8">
        {/* Main Match Header & Broadcast Scoreboard */}
        <section className="gx-scoreboard-box gx-pitch-grid gx-panel-live relative order-1 overflow-hidden rounded-2xl border border-[#25354B] p-5 sm:p-6 shadow-2xl">
          {/* Top Broadcast Venue & Status Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3.5">
            {/* Layer 3: Football Display Mode Switcher */}
            {isSimulatedMatch ? (
              <div
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-black/40 px-3 py-1.5 text-xs font-black uppercase tracking-wider text-emerald-300"
                data-testid="simulated-match-report-badge"
              >
                <Activity size={13} />
                <span>Simulated Match Report</span>
              </div>
            ) : (
            <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/40 p-1" data-testid="match-center-view-toggle">
              <button
                type="button"
                onClick={() => {
                  setModuleView("match_center", "broadcast");
                  setActiveTab("pitch");
                }}
                data-testid="match-view-broadcast"
                className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  matchView === "broadcast"
                    ? "bg-emerald-500 text-black shadow"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Broadcast View
              </button>
              <button
                type="button"
                onClick={() => {
                  setModuleView("match_center", "tactical");
                  setActiveTab("tactics");
                }}
                data-testid="match-view-tactical"
                className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  matchView === "tactical"
                    ? "bg-emerald-500 text-black shadow"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Tactical Command
              </button>
              <button
                type="button"
                onClick={() => {
                  setModuleView("match_center", "compact");
                  setActiveTab("commentary");
                }}
                data-testid="match-view-compact"
                className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  matchView === "compact"
                    ? "bg-emerald-500 text-black shadow"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Compact Ticker
              </button>
            </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Chip tone={!hasAuthoritativeFeed ? "slate" : done ? "slate" : isScheduled ? "cyan" : "emerald"}>
                {isSimulatedMatch ? (
                  "Simulated · Full time"
                ) : !hasAuthoritativeFeed ? (
                  "Preview · authoritative match feed unavailable"
                ) : done ? (
                  "Full time"
                ) : isScheduled ? (
                  "Pre-Match Briefing"
                ) : isHalftime ? (
                  <>Halftime · {minute}'</>
                ) : phaseName === "paused" ? (
                  <>Paused · {minute}'</>
                ) : phaseName === "halted" ? (
                  "Halted"
                ) : (
                  <>
                    <Radio size={10} className="gx-live-dot" /> Live · {minute}'
                  </>
                )}
              </Chip>

              {/* Broadcast Match Period Capsule */}
              <div className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#080F1C]/70 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-widest text-slate-300">
                <span
                  className={
                    done
                      ? "size-1.5 rounded-full bg-slate-400"
                      : isScheduled
                        ? "size-1.5 rounded-full bg-amber-400"
                        : "size-1.5 rounded-full bg-[#00C991] animate-ping"
                  }
                />
                <span>
                  {done
                    ? "Full Time"
                    : isScheduled
                      ? "Pre-Match"
                      : phaseName === "penalty_shootout"
                        ? "Penalties"
                        : phaseName === "extra_time"
                          ? "Extra Time"
                          : isHalftime
                            ? "Halftime"
                            : minute <= 45
                              ? "1st Half"
                              : "2nd Half"}
                </span>
              </div>

              <MatchSponsorIdentificationBadge ad={matchAds.sponsorAd} />

              {broadcastSession?.competition_category && (
                <span
                  data-testid="broadcast-category-badge"
                  className="gx-mono rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-cyan-200"
                >
                  {String(broadcastSession.competition_category).replace(/_/g, " ")}
                  {broadcastSession.assigned_duration_seconds
                    ? ` · ${Math.round(Number(broadcastSession.assigned_duration_seconds) / 60)}m`
                    : ""}
                </span>
              )}

              {/* Stadium Audio Ambiance Toggle */}
              {!isSimulatedMatch && (
              <button
                type="button"
                data-testid="match-audio-toggle"
                aria-pressed={audioAtmosphere}
                onClick={() => {
                  setAudioAtmosphere(!audioAtmosphere);
                  toast.info(audioAtmosphere ? "Stadium crowd audio muted" : "Synthesized stadium atmosphere active");
                }}
                className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-bold transition-all ${
                  audioAtmosphere
                    ? "border-[#42B9EC]/50 bg-[#42B9EC]/20 text-[#42B9EC] shadow-[0_0_12px_rgba(66,185,236,0.3)]"
                    : "border-white/10 bg-white/5 text-slate-400 hover:text-white"
                }`}
              >
                {audioAtmosphere ? <Volume2 size={12} /> : <VolumeX size={12} />}
                <span className="hidden sm:inline">CROWD SFX</span>
              </button>
              )}
            </div>

          </div>

          {/* Authentic Television Esports Scoreboard Hero */}
          <div className="my-6 grid grid-cols-12 items-center gap-3">
            {/* Home Club Team Card */}
            <div className="col-span-4 flex flex-col items-center sm:items-end text-center sm:text-right">
              <div className="flex items-center gap-2.5 flex-row-reverse sm:flex-row">
                <div>
                  <p className="gx-display text-lg sm:text-2xl font-black uppercase text-white tracking-tight leading-none" title={m.home_name}>
                    {m.home_name}
                  </p>
                  <div className="mt-1 flex items-center justify-center sm:justify-end gap-1.5">
                    <span
                      data-testid="home-kit-swatch"
                      title={`Home kit (${homeKitPattern || "solid"})`}
                      style={kitSwatchStyle(homePrimaryColor, homeSecondaryColor, homeKitPattern)}
                      className="inline-block size-3.5 rounded-sm border border-white/30 shadow-sm"
                    />
                    <span className="gx-mono text-[10px] font-extrabold text-[#00E8A8] bg-[#00C991]/15 px-1.5 py-0.5 rounded border border-[#00C991]/30">
                      {homeDisplayFormation}
                    </span>
                    <span className="text-[10px] font-bold text-slate-400 uppercase hidden sm:inline">HOME</span>
                  </div>
                </div>
                {suppliedCrest(homeCrestUrl) ? (
                  <img src={suppliedCrest(homeCrestUrl) || ""} alt="" className="size-10 shrink-0 rounded-xl object-cover" />
                ) : (
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#00E8A8] to-[#00A677] text-slate-950 font-black text-sm shadow-lg border border-white/20">
                  {m.home_name?.slice(0, 2).toUpperCase() || "HM"}
                </div>
                )}
              </div>
            </div>

            {/* Central Score Digits Display */}
            <div className="col-span-4 flex flex-col items-center justify-center">
              <div className="flex items-center gap-2 sm:gap-3 rounded-2xl border border-white/15 bg-[#080F1C]/90 px-4 sm:px-6 py-2 shadow-2xl backdrop-blur-xl">
                <span className="gx-display text-4xl sm:text-6xl font-black text-white tracking-tight drop-shadow-md">
                  {score.home}
                </span>
                <span className="text-xl sm:text-2xl font-black text-white/30">
                  :
                </span>
                <span className="gx-display text-4xl sm:text-6xl font-black text-white tracking-tight drop-shadow-md">
                  {score.away}
                </span>
              </div>
              <span
                data-testid="match-clock-display"
                className="gx-mono mt-1.5 text-[11px] font-black text-[#00E8A8] tracking-widest uppercase"
              >
                {done ? "FINAL" : phaseName === "penalty_shootout" ? "PENALTIES" : phaseName === "extra_time" ? `${minute}' EXTRA TIME` : phaseName === "full_time" || phaseName === "fulltime" ? "FULL TIME" : `${minute}' MATCHDAY`}
              </span>
              <p className="sr-only" data-testid="match-score">
                {score.home} – {score.away}
              </p>
              {(liveXg.homeShots + liveXg.awayShots > 0 || liveXg.home > 0 || liveXg.away > 0) && (
                <span
                  data-testid="live-xg-totals"
                  className="gx-mono mt-1 rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-bold tracking-wider text-slate-300"
                  title={`Shots: ${liveXg.homeShots} – ${liveXg.awayShots}`}
                >
                  xG {liveXg.home.toFixed(2)} – {liveXg.away.toFixed(2)}
                </span>
              )}
            </div>

            {/* Away Club Team Card */}
            <div className="col-span-4 flex flex-col items-center sm:items-start text-center sm:text-left">
              <div className="flex items-center gap-2.5">
                {suppliedCrest(awayCrestUrl) ? (
                  <img src={suppliedCrest(awayCrestUrl) || ""} alt="" className="size-10 shrink-0 rounded-xl object-cover" />
                ) : (
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F3CA5A] to-[#C79727] text-slate-950 font-black text-sm shadow-lg border border-white/20">
                  {m.away_name?.slice(0, 2).toUpperCase() || "AW"}
                </div>
                )}
                <div>
                  <p className="gx-display text-lg sm:text-2xl font-black uppercase text-white tracking-tight leading-none" title={m.away_name}>
                    {m.away_name}
                  </p>
                  <div className="mt-1 flex items-center justify-center sm:justify-start gap-1.5">
                    <span
                      data-testid="away-kit-swatch"
                      title={`Away kit (${awayKitPattern || "solid"})`}
                      style={kitSwatchStyle(awayPrimaryColor, awaySecondaryColor, awayKitPattern)}
                      className="inline-block size-3.5 rounded-sm border border-white/30 shadow-sm"
                    />
                    <span className="gx-mono text-[10px] font-extrabold text-[#E5B63F] bg-[#E5B63F]/15 px-1.5 py-0.5 rounded border border-[#E5B63F]/30">
                      {awayDisplayFormation}
                    </span>
                    <span className="text-[10px] font-bold text-slate-400 uppercase hidden sm:inline">AWAY</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Tactical Momentum Scrubber with Pitch Zones */}
          <div className="border-t border-white/[0.08] pt-3 mt-4">
            <div className="flex items-center justify-between mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <span className="flex items-center gap-1.5 text-white">
                <Activity size={12} className="text-[#00C991]" />
                Tactical Momentum & Field Dominance
              </span>
              <span className="gx-mono text-slate-300">
                {m.narrative?.mentality?.home || "Balanced"} vs {m.narrative?.mentality?.away || "Balanced"}
              </span>
            </div>
            <Momentum values={m.narrative?.momentum || []} upto={minute} />
          </div>
        </section>

        {/* Match Navigation Tabs */}
        <div className="hidden flex-wrap gap-2 border-b border-[#25354B] pb-3 md:flex">
          {(isSimulatedMatch
            ? [
                { id: "pitch", label: "MATCH STATS & SCORERS", icon: Activity },
                { id: "commentary", label: "MATCH EVENT LOG", icon: Radio },
                { id: "lineups", label: "MATCHDAY LINEUPS", icon: Users },
                { id: "post_match", label: "POST-MATCH + 3D GALA", icon: Award },
              ]
            : [
                { id: "pitch", label: "2D / 2.5D MATCH PITCH", icon: Tv },
                { id: "lineups", label: "MATCHDAY LINEUPS", icon: Users },
                { id: "tactics", label: "TACTICS & ADVISOR", icon: Sliders },
                { id: "pre_match", label: "PRE-MATCH", icon: Target },
                { id: "post_match", label: "POST-MATCH + 3D GALA", icon: Award },
                { id: "commentary", label: "LIVE FEED", icon: Radio },
              ]
          ).map((tab) => {
            const IconComponent = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold uppercase tracking-wider transition-all ${
                  isActive
                    ? "border border-[#00C991]/50 bg-gradient-to-r from-[#00C991]/20 to-[#00C991]/5 text-white shadow-[0_4px_16px_rgba(0,201,145,0.25)]"
                    : "border border-transparent text-slate-400 hover:border-white/10 hover:bg-white/[0.04] hover:text-white"
                }`}
              >
                <IconComponent size={14} className={isActive ? "text-[#00E8A8]" : "text-slate-400"} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab 1: Simulated Match Report (already simulated) OR 2D / 2.5D Match Pitch Board (live/replay) */}
        {isSimulatedMatch ? (
          <div
            className={`${activeTab === "pitch" || activeTab === "post_match" ? "block" : "hidden"} order-2 space-y-4 max-md:block`}
            data-testid="simulated-match-summary-panel"
          >
            <Panel
              eyebrow="Simulated Match · Final Report"
              title={`${m.home_name} ${score.home} – ${score.away} ${m.away_name}`}
              testid="simulated-match-stats-panel"
            >
              <SimulatedMatchStatsReport report={matchReport} />
            </Panel>
          </div>
        ) : (
        <div className={`${activeTab === "pitch" || (activeTab === "post_match" && done) ? "block" : "hidden"} order-2 space-y-4 max-md:block`}>
            {/* Pitch Camera & Tactical Shader Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-white/10 bg-slate-900/85 p-2.5">
              {/* Camera Perspective Switcher */}
              <div className="flex items-center gap-1.5">
                <Camera size={13} className="text-emerald-400" />
                {[
                  { id: "2d" as const, label: "2D CLASSIC" },
                  { id: "2.5d" as const, label: "2.5D TV BROADCAST" },
                  { id: "zoom" as const, label: "DIRECTOR ZOOM" },
                  { id: "webgl" as const, label: "WEBGL" },
                ].map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    data-testid={`cam-mode-${cam.id}`}
                    aria-pressed={cameraMode === cam.id}
                    onClick={() => setCameraMode(cam.id)}
                    className={`rounded-sm px-2 py-1 text-[10px] font-black tracking-wider transition-colors ${
                      cameraMode === cam.id
                        ? "border border-emerald-400/60 bg-emerald-500/20 text-emerald-300"
                        : "bg-white/5 text-slate-400 hover:text-white"
                    }`}
                  >
                    {cam.label}
                  </button>
                ))}
              </div>

              {/* Spatial Broadcast Overlay Toggles */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="toggle-voronoi"
                  aria-pressed={showVoronoi}
                  onClick={() => setShowVoronoi(!showVoronoi)}
                  className={`flex items-center gap-1 rounded-sm px-2 py-1 text-[10px] font-bold transition-colors ${
                    showVoronoi ? "bg-blue-500/20 text-blue-300" : "bg-white/5 text-slate-400"
                  }`}
                >
                  <Compass size={11} /> VORONOI
                </button>
                <button
                  type="button"
                  data-testid="toggle-heatmap"
                  aria-pressed={showHeatmap}
                  onClick={() => setShowHeatmap(!showHeatmap)}
                  className={`flex items-center gap-1 rounded-sm px-2 py-1 text-[10px] font-bold transition-colors ${
                    showHeatmap ? "bg-rose-500/20 text-rose-300" : "bg-white/5 text-slate-400"
                  }`}
                >
                  <Flame size={11} /> HEATMAP
                </button>
                <button
                  type="button"
                  data-testid="toggle-tactics"
                  aria-pressed={showTactics}
                  onClick={() => setShowTactics(!showTactics)}
                  className={`flex items-center gap-1 rounded-sm px-2 py-1 text-[10px] font-bold transition-colors ${
                    showTactics ? "bg-emerald-500/20 text-emerald-300" : "bg-white/5 text-slate-400"
                  }`}
                >
                  <Layers size={11} /> TACTICS
                </button>
                <button
                  type="button"
                  data-testid="toggle-passing-lanes"
                  aria-pressed={showLanes}
                  onClick={() => setShowLanes(!showLanes)}
                  className={`flex items-center gap-1 rounded-sm px-2 py-1 text-[10px] font-bold transition-colors ${
                    showLanes ? "bg-cyan-500/20 text-cyan-300" : "bg-white/5 text-slate-400"
                  }`}
                >
                  <Activity size={11} /> PASSING LANES
                </button>
                <button
                  type="button"
                  data-testid="toggle-shot-map"
                  aria-pressed={showShotMap}
                  onClick={() => setShowShotMap(!showShotMap)}
                  className={`flex items-center gap-1 rounded-sm px-2 py-1 text-[10px] font-bold transition-colors ${
                    showShotMap ? "bg-amber-500/20 text-amber-300" : "bg-white/5 text-slate-400"
                  }`}
                >
                  <Target size={11} /> SHOT MAP
                </button>
              </div>
            </div>

            {/* Kickoff Broadcast Lineup Walkout Sheet (Auto-shown on Kickoff) */}
            {showKickoffLineups && minute <= 10 && (
              <div className="rounded-xl border border-sky-400/25 bg-slate-950/90 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-[11px] font-black uppercase tracking-wider text-sky-300">
                    Official Kickoff Broadcast Team Sheets · {m.home_name} vs {m.away_name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowKickoffLineups(false)}
                    className="rounded border border-white/15 bg-white/5 px-2.5 py-0.5 text-[10px] font-bold uppercase text-slate-300 hover:text-white"
                  >
                    Dismiss Walkout Graphics
                  </button>
                </div>
                <MatchdayLineupBroadcast
                  homeClubId={m.home_club_id}
                  homeClubName={m.home_name}
                  awayClubId={m.away_club_id}
                  awayClubName={m.away_name}
                  editableClubId={clubId}
                  competitionName="GTEX MATCHDAY LIVE"
                  matchdayNumber={m.round || 1}
                  formationOverride={formation}
                  onFormationChange={setFormation}
                  homePitchPlayers={homeLivePitch}
                  awayPitchPlayers={awayLivePitch}
                  homePrimaryColor={homePrimaryColor}
                  awayPrimaryColor={awayPrimaryColor}
                  homePresentationTeam={homePresentationTeam}
                  awayPresentationTeam={awayPresentationTeam}
                  defaultView="dual"
                />
              </div>
            )}

            {/* Unified FM-Style Highlight Presentation & Live Match Centre (Shared across 2D and 3D) */}
            <div className="relative space-y-2">
            {(() => {
              const isHalftimePauseNow =
                !watchingLive &&
                highlightLevel !== "full" &&
                !halftimeCleared &&
                ((halftimeTimeSec > 0 && Math.abs(playbackSeconds - halftimeTimeSec) <= 0.35) || isHalftime);
              const presentation = resolvePresentationStage({
                highlightLevel,
                currentTimeSec: playbackSeconds,
                durationSeconds: replayDurationSeconds,
                currentMinute: minute,
                windows: highlightWindows,
                isFullTime: done,
                isHalftimePause: isHalftime || isHalftimePauseNow,
                liveHighlightActive: watchingLive ? pictureOn : false,
              });
              highlightClockScaleRef.current = presentation.recommendedClockMultiplier;

              const framesUpToNow = timedRecordedFrames.filter(
                (f: any) => Number(f.timeSeconds ?? f.time_seconds ?? 0) <= playbackSeconds + 0.05,
              );
              const centreStats = deriveLiveMatchCentreStats({
                shownEvents: shown as any[],
                framesUpToNow: framesUpToNow as any[],
                authoritativeStats: liveStats as any,
                homeTeamId: String(m.home_club_id || viewerData?.home_team?.team_id || ""),
                awayTeamId: String(m.away_club_id || viewerData?.away_team?.team_id || ""),
              });
              const homeFormationLabel = acceptedLive?.home?.formation || authoritativeTactics?.homeFormation || formation;
              const awayFormationLabel = acceptedLive?.away?.formation || authoritativeTactics?.awayFormation || formation;
              const homeLineupRows = deriveLiveLineupRows({
                players: homeLivePitch as any[],
                side: "home",
                shownEvents: shown as any[],
                minute,
                teamGoalsConceded: score.away,
              });
              const awayLineupRows = deriveLiveLineupRows({
                players: awayLivePitch as any[],
                side: "away",
                shownEvents: shown as any[],
                minute,
                teamGoalsConceded: score.home,
              });
              const analysisNotes = buildMatchAnalysisNarrative({
                homeName: m.home_name,
                awayName: m.away_name,
                homeScore: score.home,
                awayScore: score.away,
                minute,
                stage: presentation.stage,
                stats: centreStats,
                homeFormation: homeFormationLabel,
                awayFormation: awayFormationLabel,
                homeLineup: homeLineupRows,
                awayLineup: awayLineupRows,
              });

              const activePitchTime = playingHighlight ? highlightClock : playbackSeconds;

              return (
                <>
                  {/* Compact Highlight Director Strip while Pitch is Active */}
                  {presentation.showPitch && (
                    <div
                      data-testid="fm-active-highlight-bar"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/30 bg-slate-950/90 px-3 py-1.5"
                    >
                      <div className="flex items-center gap-2 text-xs">
                        <span className="rounded bg-amber-400 px-1.5 py-0.5 font-mono text-[10px] font-black uppercase text-slate-950">
                          {presentation.activeHighlight
                            ? `HIGHLIGHT · ${presentation.activeHighlight.minute}'`
                            : highlightLevel === "full"
                              ? "FULL MATCH"
                              : `LIVE CHANCE · ${minute}'`}
                        </span>
                        <span className="font-semibold text-slate-100">
                          {presentation.activeHighlight?.title || highlightCaption}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {(["key", "extended", "full"] as const).map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => setHighlightLevel(lvl)}
                            className={`rounded px-2 py-0.5 text-[10px] font-black uppercase ${
                              highlightLevel === lvl
                                ? "bg-amber-400 text-slate-950"
                                : "bg-white/5 text-slate-400 hover:text-white"
                            }`}
                          >
                            {lvl === "key" ? "Key" : lvl === "extended" ? "Extended" : "Full"}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {!presentation.showPitch ? (
                    <MatchCentreHub
                      stage={presentation.stage}
                      minute={minute}
                      homeName={m.home_name}
                      awayName={m.away_name}
                      homeScore={score.home}
                      awayScore={score.away}
                      homeFormation={homeFormationLabel}
                      awayFormation={awayFormationLabel}
                      homePrimaryColor={homePrimaryColor}
                      awayPrimaryColor={awayPrimaryColor}
                      highlightLevel={highlightLevel}
                      onHighlightLevelChange={setHighlightLevel}
                      viewMode={cameraMode === "webgl" ? "3d" : "2d"}
                      onViewModeChange={(mode) => setCameraMode(mode === "3d" ? "webgl" : "2d")}
                      stats={centreStats}
                      homeLineup={homeLineupRows}
                      awayLineup={awayLineupRows}
                      analysisNotes={analysisNotes}
                      recentEvents={shown as any[]}
                      nextHighlight={presentation.nextHighlight}
                      allEventsForChart={shown as any[]}
                      isPaused={canLocalReplay ? replayPaused : false}
                      onTogglePause={canLocalReplay ? () => setReplayPaused((v) => !v) : undefined}
                      onStartSecondHalf={
                        presentation.stage === "halftime_hub" && canLocalReplay
                          ? () => {
                              setHalftimeCleared(true);
                              setPlaybackSeconds((prev) => Math.max(prev + 0.6, halftimeTimeSec + 0.6));
                            }
                          : undefined
                      }
                      onJumpToNextHighlight={
                        presentation.nextHighlight && canLocalReplay
                          ? () => setPlaybackSeconds(presentation.nextHighlight!.startSec)
                          : undefined
                      }
                      onReplayMatch={
                        canLocalReplay
                          ? () => {
                              setHalftimeCleared(false);
                              setPlaybackSeconds(0);
                              setReplayPaused(false);
                            }
                          : undefined
                      }
                      homeTeamId={String(m.home_club_id || viewerData?.home_team?.team_id || "")}
                      awayTeamId={String(m.away_club_id || viewerData?.away_team?.team_id || "")}
                    />
                  ) : null}

                  {presentation.showPitch ? (
                    cameraMode === "webgl" ? (
                      <MatchPitchLiveScene
                        matchViewState={webglMatchViewState}
                        isLive={!canLocalReplay && !playingHighlight}
                        liveFrame={effectiveLive3DFrame}
                        engineTransitionFrame={spectatorStream.lastEngineTransitionFrame}
                        liveEvents={spectatorStream.recentEvents}
                        liveScore={spectatorStream.latestScore ?? { home_score: score.home, away_score: score.away, minute }}
                        tacticalConfig={authoritativeTactics}
                        playbackTimeSeconds={activePitchTime}
                        playbackSpeed={canLocalReplay ? replaySpeed : 1}
                        isPaused={canLocalReplay ? replayPaused : false}
                        qualityTier="medium"
                        stadiumTier={2}
                        initialCameraMode="fm_director"
                        bloomEnabled={false}
                        lockServerPositions
                        onToggle2DCompanion={handleSwitchTo2DCompanion}
                        className="h-[640px]"
                        testId="match-webgl-scene"
                      />
                    ) : (
                      <Pitch2DView
                        matchId={id}
                        frames={highlightPitchFrames}
                        timeSeconds={activePitchTime}
                        snapshotVersion={playingHighlight ? 0 : Number(acceptedLive?.snapshot_version ?? 0)}
                        snapshotPlayers={playingHighlight ? undefined : acceptedLive?.pitch_players}
                        snapshotBall={playingHighlight ? undefined : acceptedLive?.ball}
                        socketFrame={playingHighlight ? null : spectatorStream.lastFrame}
                        engineTransitionFrame={spectatorStream.lastEngineTransitionFrame}
                        events={shown}
                        activeEventType={
                          (spectatorStream.lastFrame as any)?.active_event?.event_type ||
                          (spectatorStream.lastFrame as any)?.event_type ||
                          acceptedLive?.active_event_type ||
                          activeReplayFrame?.active_event?.event_type ||
                          activeReplayFrame?.event_type ||
                          null
                        }
                        homeColor={homePrimaryColor}
                        awayColor={awayPrimaryColor}
                        homeSecondaryColor={homeSecondaryColor}
                        homeAccentColor={homeAccentColor}
                        awaySecondaryColor={awaySecondaryColor}
                        awayAccentColor={awayAccentColor}
                        homeShortsColor={homeShortsColor}
                        awayShortsColor={awayShortsColor}
                        homeSocksColor={homeSocksColor}
                        awaySocksColor={awaySocksColor}
                        homeKitPattern={homeKitPattern}
                        awayKitPattern={awayKitPattern}
                        goalkeeperHome={acceptedLive?.home?.goalkeeper_color || homeTeamMeta?.goalkeeper_color || "#f8fafc"}
                        goalkeeperAway={acceptedLive?.away?.goalkeeper_color || awayTeamMeta?.goalkeeper_color || "#111827"}
                        homeScore={score.home}
                        awayScore={score.away}
                        homeName={m.home_name}
                        awayName={m.away_name}
                        homeCrest={homeCrestUrl}
                        awayCrest={awayCrestUrl}
                        selectedKey={selectedPlayer}
                        onSelect={setSelectedPlayer}
                        demo={sourceKind === "demo"}
                        reconnectToken={reconnectToken}
                        connectionStatus={spectatorStream.connectionStatus}
                        matchPhase={phaseName || null}
                        cameraMode={cameraMode}
                        onCameraModeChange={setCameraMode}
                        showVoronoi={showVoronoi}
                        showHeatmap={showHeatmap}
                        showTactics={showTactics}
                        showPassingLanes={showLanes}
                        showShotMap={showShotMap}
                        offsideSnapshot={activeOffsideSnapshot}
                        varReview={activeVarReview}
                        cardDetail={activeCardDetail}
                        isAutoVarReplay={Boolean(activeVarReview)}
                        tacticalBanner={tacticalBanner}
                        onWatchReplay={canLocalReplay ? triggerInstantReplay : undefined}
                        isInstantReplay={canLocalReplay && instantReplayActive}
                        onExitInstantReplay={canLocalReplay ? exitInstantReplay : undefined}
                        isPaused={canLocalReplay ? replayPaused : false}
                        playbackSpeed={canLocalReplay ? (instantReplayActive ? 0.75 : replaySpeed) : 1}
                        durationSeconds={replayDurationSeconds}
                        clockMinute={minute}
                        playerNameById={playerNameById}
                      />
                    )
                  ) : null}
                  {presentation.showPitch && cameraMode === "2d" && <ClassicMatchFacts events={shown} />}
                  {presentation.showPitch && cameraMode === "2d" && (
                    <ClassicTouchline
                      kitColor={String(m.away_club_id) === String(clubId) ? awayPrimaryColor : homePrimaryColor}
                      players={String(m.away_club_id) === String(clubId) ? awayLivePitch : homeLivePitch}
                    />
                  )}
                </>
              );
            })()}
              {recentSubstitution && (
                <div
                  data-testid="substitution-lower-third"
                  className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-400/45 bg-slate-950/90 px-3 py-1.5 text-xs text-sky-100"
                >
                  <span className="font-mono text-[10px] font-black uppercase tracking-widest text-sky-300">
                    SUBSTITUTION · {recentSubstitution.minute}&apos;
                  </span>
                  <span className="truncate font-semibold text-white">
                    {recentSubstitution.text || recentSubstitution.description || recentSubstitution.player_name || "Fresh legs introduced by Manager"}
                  </span>
                </div>
              )}
              {activeTouchlineNudge && (
                <div
                  data-testid="assistant-touchline-nudge"
                  data-nudge-kind={activeTouchlineNudge.kind}
                  className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-400/45 bg-slate-950/90 px-3 py-2 text-xs text-slate-200 shadow-lg"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300">
                      <Zap size={12} />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-black text-emerald-300">{activeTouchlineNudge.title}</p>
                      <p className="truncate text-[11px] text-slate-300">{activeTouchlineNudge.detail}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span
                      data-testid="autonomous-dugout-badge"
                      className="rounded border border-emerald-400/50 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-emerald-200"
                    >
                      Managed by First-Team Manager
                    </span>
                    <button
                      type="button"
                      data-testid="dismiss-touchline-nudge-btn"
                      onClick={() => setDismissedNudgeId(activeTouchlineNudge.id)}
                      className="rounded border border-white/15 bg-white/5 px-2 py-1 text-[10px] font-bold uppercase text-slate-400 hover:text-white"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}
              {isRecordedReplay && (
                <MatchTimelineScrubber
                  model={timelineModel}
                  currentSeconds={playbackSeconds}
                  readOnly={!canLocalReplay}
                  homeColor={homePrimaryColor}
                  awayColor={awayPrimaryColor}
                  onSeek={canLocalReplay ? (s) => { setInstantReplayActive(false); setPlaybackSeconds(s); } : undefined}
                />
              )}
              {canLocalReplay && (
                <div
                  data-testid="recorded-replay-controls"
                  className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-white/10 bg-slate-950/75 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-300"
                >
                  <span className="rounded border border-amber-400/40 bg-amber-500/10 px-1.5 py-0.5 font-black text-amber-300">
                    RECORDED REPLAY ARCHIVE · LOCAL INSPECTION
                  </span>
                  <button
                    type="button"
                    data-testid="match-pause-toggle"
                    onClick={() => setReplayPaused((v) => !v)}
                    className="rounded border border-white/20 bg-slate-800 px-2 py-0.5 hover:bg-slate-700"
                  >
                    {replayPaused ? "PLAY" : "PAUSE"}
                  </button>
                  <button
                    type="button"
                    data-testid="match-speed-toggle"
                    onClick={() => setReplaySpeed((v) => (v === 1 ? 2 : v === 2 ? 4 : v === 4 ? 0.5 : 1))}
                    className="rounded border border-white/20 bg-slate-800 px-2 py-0.5 hover:bg-slate-700"
                  >
                    {replaySpeed.toFixed(1)}x
                  </button>
                </div>
              )}
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    ["Shots", `${metricText(liveStats?.home_shots)} – ${metricText(liveStats?.away_shots)}`],
                    ["Possession", `${metricText(liveStats?.home_possession)} – ${metricText(liveStats?.away_possession)}`],
                    ["xG", `${metricText(liveStats?.home_expected_goals)} – ${metricText(liveStats?.away_expected_goals)}`],
                    ["Cards", `${metricText(liveStats?.home_yellow_cards)}/${metricText(liveStats?.home_red_cards)} – ${metricText(liveStats?.away_yellow_cards)}/${metricText(liveStats?.away_red_cards)}`],
                    ["Pass accuracy", `${metricText(liveStats?.home_pass_accuracy)} – ${metricText(liveStats?.away_pass_accuracy)}`],
                    ["xT", `${metricText(liveStats?.home_expected_threat)} – ${metricText(liveStats?.away_expected_threat)}`],
                    ["PPDA", `${metricText(liveStats?.home_ppda)} – ${metricText(liveStats?.away_ppda)}`],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-md border border-white/10 bg-slate-950/75 px-3 py-2">
                      <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">{label}</span>
                      <span className="gx-mono text-xs font-black text-white">{value}</span>
                    </div>
                  ))}
                </div>
                <MatchXgTimelineChart
                  homeLabel={String((m as any).home_short_name || homeTeamMeta?.short_name || m.home_name || "HOME")}
                  awayLabel={String((m as any).away_short_name || awayTeamMeta?.short_name || m.away_name || "AWAY")}
                  shots={extractedShotMarkers}
                  events={allMatchEvents as ReadonlyArray<Record<string, any>>}
                  narrativeMomentum={m?.narrative?.momentum}
                  frameMomentum={timelineModel.momentum}
                  currentMinute={minute}
                  durationSeconds={replayDurationSeconds}
                  isComplete={done}
                  authoritativeXg={authoritativeXgTotals}
                  onSeekSeconds={
                    canLocalReplay
                      ? (s) => {
                          setInstantReplayActive(false);
                          setPlaybackSeconds(s);
                        }
                      : undefined
                  }
                />
                {activeGift && (
                  <CinematicGiftingEngine
                    activeGift={activeGift}
                    onAnimationComplete={handleGiftAnimationComplete}
                    soundEnabled={true}
                  />
                )}
              </div>
          </div>
        )}

        {/* Tab 1B: Official Broadcast Matchday Lineups */}
        {activeTab === "lineups" && (
          <Panel
            eyebrow="Official Matchday Team Sheets"
            title={`${m.home_name} vs ${m.away_name} · Starting XIs`}
            testid="match-center-lineups-tab"
          >
            <MatchdayLineupBroadcast
              homeClubId={m.home_club_id}
              homeClubName={m.home_name}
              awayClubId={m.away_club_id}
              awayClubName={m.away_name}
              editableClubId={clubId}
              competitionName="GTEX MATCHDAY LIVE"
              matchdayNumber={m.round || 1}
              formationOverride={formation}
              onFormationChange={setFormation}
              homePitchPlayers={homeLivePitch}
              awayPitchPlayers={awayLivePitch}
              homePrimaryColor={homePrimaryColor}
              awayPrimaryColor={awayPrimaryColor}
              homePresentationTeam={homePresentationTeam}
              awayPresentationTeam={awayPresentationTeam}
              defaultView="dual"
            />
          </Panel>
        )}

        {/* Tab 2: Tactics & In-Match Advisor */}
        {!isSimulatedMatch && (
        <div className={`${activeTab === "tactics" ? "block" : "hidden"} order-4 max-md:block`}>
          <TacticalHUD
            formation={activeFormation}
            mentality={String(myAppliedTactics?.mentality || "balanced")}
            press={press}
            line={line}
            tempo={tempo}
            risk={risk}
            instructions={Array.isArray(myAppliedTactics?.instructions) ? myAppliedTactics.instructions : []}
            matchId={id || ""}
            minute={minute}
            homeScore={score.home}
            awayScore={score.away}
            side={side}
            bench={managerSide?.bench || []}
            starters={(managerSide?.players || []).filter(isPlayerActiveOnPitch)}
            canEditTactics={authorizedTacticalSide !== null && isSharedLiveBroadcast}
            completed={done}
            executionRevision={
              (appliedTactics as any)?.execution_revision ??
              (acceptedLive as any)?.execution_revision ??
              (liveState as any)?.execution_revision ??
              null
            }
            pendingEffectiveMinute={myAppliedTactics?.pending_effective_minute ?? null}
            substitutionCount={Number(myAppliedTactics?.substitution_count ?? 0)}
            onTacticsApplied={() => {
              void refetchAppliedTactics();
              void refetchLiveState();
              void refetchViewerData();
            }}
            onSyncRequired={() => {
              void refetchAppliedTactics();
              void refetchLiveState();
              void refetchViewerData();
            }}
          />
        </div>
        )}

        {/* Tab 3: Pre-Match Package */}
        {activeTab === "pre_match" && (
          <PreMatchBriefing
            match={m}
            preMatch={liveState?.pre_match}
            matchId={id || ""}
            presentation={presentationPkg}
            onKickOff={() => setActiveTab("pitch")}
          />
        )}

        {/* Tab 4: Post-Match Analytics & Press Room */}
        {activeTab === "post_match" && (
          <PostMatchAnalytics
            match={m}
            postMatch={
              liveState?.post_match ||
              (matchReport
                ? {
                    motm: matchReport.motm,
                    xg: {
                      home: matchReport.stats?.home_expected_goals,
                      away: matchReport.stats?.away_expected_goals,
                    },
                    shot_map: [],
                  }
                : undefined)
            }
            stats={liveState?.stats || liveStats}
            matchId={id || ""}
            homeScore={score.home}
            awayScore={score.away}
            clubId={clubId}
          />
        )}

        {/* Tab 5: Live Commentary & Events */}
        <div className={`${activeTab === "commentary" ? "block" : "hidden"} order-3 max-md:block`}>
          <Panel eyebrow={isSimulatedMatch ? "Match timeline" : "Live commentary"} title="Event feed" testid="commentary-feed">
            <ol className="space-y-2">
              {[...commentary].reverse().map((e: any, i: number) => (
                <li
                  key={i}
                  className={`gx-rise flex gap-3 rounded-sm px-3 py-2 text-sm ${
                    e.type === "goal" || e.type === "penalty_goal"
                      ? "border border-emerald-500/30 bg-emerald-500/10 text-white"
                      : "text-slate-300"
                  }`}
                >
                  <span className="gx-mono w-10 shrink-0 text-slate-500">{e.minute}'</span>
                  {(e.type === "goal" || e.type === "penalty_goal") && (
                    <Flame size={14} className="mt-0.5 text-emerald-400" />
                  )}
                  <span>{e.text || e.title || e.description}</span>
                </li>
              ))}
            </ol>
          </Panel>
        </div>
      </div>

      {/* Right Column: Commercial Broadcast Panel, Owner View, Gift Rail, Navigation */}
      <div className="order-5 space-y-6 lg:col-span-4">
        <SilentMatchBroadcastPanel
          liveAd={matchAds.livePanelAd}
          halftimeAd={matchAds.halftimeAd}
          isHalftime={isHalftime}
        />
        {done && <OwnerView view={m.narrative?.[`${side}_owner_view`]} />}
        {!isSimulatedMatch && (
          <GiftRail
            match={m}
            clubId={clubId}
            onGiftSent={(g: any) => {
              enqueueGift(g);
            }}
          />
        )}
        <Link
          to={m.competition_id ? `/app/competitions/${m.competition_id}` : "/app/competitions"}
          className="gx-btn gx-btn-secondary flex w-full items-center justify-center gap-1.5"
          data-testid="back-to-competition"
        >
          <span>Back to competition</span>
          <ChevronRight size={14} />
        </Link>
      </div>
    </div>
  );
}
