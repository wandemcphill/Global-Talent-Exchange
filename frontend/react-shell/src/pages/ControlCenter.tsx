import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  BookOpen,
  CandlestickChart,
  CheckCircle2,
  Coins,
  Compass,
  Crown,
  ExternalLink,
  Flame,
  Gift,
  Globe2,
  Newspaper,
  Radio,
  ShieldAlert,
  Shirt,
  Sparkles,
  Sprout,
  Swords,
  Trophy,
  Users,
  Video,
  Wallet,
  X,
} from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { LegendInventoryReel } from "@/components/gtex/InventoryAdvert";
import {
  fmt,
  label,
  useActiveClub,
  useClub,
  useClubInstitutionalPulse,
  useControlCenter,
  useRefreshOwner,
} from "@/lib/owner";
import { Btn, Chip, Empty, Loading } from "@/components/gtex/ui";
import { InboxItem } from "@/components/gtex/InboxItem";
import { WorldClockCard } from "@/components/gtex/WorldClockCard";
import { OwnerBriefingPanel } from "@/components/gtex/OwnerBriefingPanel";
import { ProductIntroVideo } from "@/components/gtex/ProductIntroVideo";
import { useAuth } from "@/lib/auth";
import { ClubOperationsCentre3D } from "@/components/gtex/ClubOperationsCentre3D";
import { VogueStaffStill } from "@/components/gtex/StaticPresentation";
import {
  HolographicPlayerCard,
  placeFirstTeamOnPitch,
  TacticalPitch25D,
  TelemetrySparklineCard,
} from "@/components/gtex/ApexWidgets";

function SectionHeading({
  eyebrow,
  title,
  meta,
  action,
}: {
  eyebrow: string;
  title: string;
  meta?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#1b2b3e] pb-3">
      <div className="min-w-0">
        <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#d4a24c]">
          {eyebrow}
        </p>
        <h2 className="gx-display mt-0.5 text-xl font-black uppercase tracking-wide text-white sm:text-2xl">
          {title}
        </h2>
      </div>
      {(meta || action) && (
        <div className="flex flex-wrap items-center gap-3">
          {meta && <span className="font-mono text-[11px] text-slate-400">{meta}</span>}
          {action}
        </div>
      )}
    </div>
  );
}

function ClubTreasuryMove({ clubId, onMoved }: { clubId?: string; onMoved: () => void }) {
  const queryClient = useQueryClient();
  const [currency, setCurrency] = useState<"GTEX" | "FAN">("GTEX");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const { data: finance } = useQuery({
    queryKey: ["owner-finance-move", clubId],
    queryFn: async () => (await api.get("/owner/finance")).data,
    enabled: Boolean(clubId),
  });
  const { data: club } = useClub(clubId);
  if (!clubId) return null;
  const walletGtx = Number(finance?.wallet?.gtex_total || 0);
  const walletFan = Number(finance?.wallet?.fan_total || 0);
  const available = currency === "FAN" ? walletFan : walletGtx;
  const clubBalance =
    currency === "FAN"
      ? Number(club?.economy?.gifts_fan_coin || 0)
      : Number(club?.economy?.cash_gtex || 0);
  const move = async () => {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Enter how much to move into the club.");
      return;
    }
    if (value > available) {
      toast.error("Your personal wallet does not have that much.");
      return;
    }
    setBusy(true);
    try {
      await api.post("/owner/capital/inject", { club_id: clubId, amount: value, currency });
      toast.success(
        currency === "FAN"
          ? "Fan Coin is now in the club treasury."
          : "GTX is now in the club treasury.",
      );
      setAmount("");
      await queryClient.invalidateQueries({ queryKey: ["owner-finance-move", clubId] });
      onMoved();
    } catch (error) {
      toast.error(errMsg(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      className="rounded-xl border border-[#1d3345] bg-[#07111c] p-4 sm:p-5"
      data-testid="club-treasury-move"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-400">
            Capital Injection · Club Treasury
          </p>
          <h3 className="gx-display mt-0.5 text-lg font-black uppercase tracking-wide text-white sm:text-xl">
            Move coins from your wallet into the club
          </h3>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-400">
            Your personal wallet and the club treasury are separate. GTX pays for players,
            facilities, and founding season salaries. Fan Coin pays later staff contracts and
            academy youth contracts.
          </p>
        </div>
        <div className="shrink-0 rounded-lg border border-[#1d3345] bg-[#050c15] px-4 py-2.5 text-left lg:text-right">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400">
            In the club now
          </p>
          <p className="gx-mono mt-0.5 text-lg font-extrabold tabular-nums text-white">
            {fmt(clubBalance)}{" "}
            <span className={currency === "FAN" ? "text-xs text-[#d4a24c]" : "text-xs text-emerald-400"}>
              {currency === "FAN" ? "FAN" : "GTX"}
            </span>
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-3 border-t border-[#162638] pt-4 sm:flex-row sm:flex-wrap sm:items-end">
        <div className="inline-flex w-fit rounded-lg border border-[#1d3345] bg-[#050c15] p-1">
          {(["GTEX", "FAN"] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setCurrency(item)}
              className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                currency === item
                  ? "bg-emerald-400 text-slate-950"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              {item === "FAN" ? "Fan Coin" : "GTX"}
            </button>
          ))}
        </div>
        <label className="block min-w-0 flex-1 text-xs text-slate-400 sm:flex-none">
          <span className="font-mono text-[11px] tabular-nums">
            Wallet available: <b className="text-slate-200">{fmt(available)}</b>
          </span>
          <input
            className="gx-input mt-1 block w-full tabular-nums sm:w-44"
            type="number"
            min={1}
            step="0.01"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            data-testid="club-treasury-amount"
          />
        </label>
        <Btn
          disabled={busy}
          onClick={move}
          className="w-full justify-center sm:w-auto"
          data-testid="club-treasury-submit"
        >
          {busy ? "Moving…" : "Move into club"}
        </Btn>
      </div>
    </section>
  );
}

function DashboardIntroVideo() {
  const auth = useAuth();
  const user = auth?.user;
  const accountType = String(user?.account_type || user?.accountType || "user").toLowerCase();
  return (
    <ProductIntroVideo
      audience={accountType === "coin_trader" ? "trader" : "member"}
      collapsed
    />
  );
}

function InviteStrip() {
  const auth = useAuth();
  const user = auth?.user;
  const referral = useQuery({
    queryKey: ["my-affiliate", user?.id],
    queryFn: async () => (await api.get("/referrals/me/affiliate")).data,
    enabled: Boolean(user?.id),
    retry: false,
    staleTime: 60_000,
  });
  const code = referral.data?.code;
  return (
    <Link
      to="/app/referrals"
      data-testid="owner-referral-strip"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#d4a24c]/30 bg-[#0b1625] px-3.5 py-2.5 text-xs text-slate-200 transition-colors hover:border-[#d4a24c]/60"
    >
      <span className="min-w-0 leading-5">
        Invite an owner. They receive 10% on their first deposit. You earn 10% in GTEX Coin.
        {code ? (
          <b
            className="ml-2 inline-block rounded border border-[#d4a24c]/30 bg-[#07111c] px-1.5 py-0.5 font-mono text-[11px] text-[#d4a24c]"
            data-testid="owner-referral-code"
          >
            {code}
          </b>
        ) : null}
      </span>
      <span className="shrink-0 font-mono text-[11px] font-bold uppercase tracking-wider text-[#d4a24c]">
        Open your invite →
      </span>
    </Link>
  );
}

function NoClubDashboard({
  onCreateClub,
  gtexBalance,
}: {
  onCreateClub: () => void;
  gtexBalance?: string;
}) {
  return (
    <div
      className="mx-auto max-w-[1440px] space-y-6 overflow-x-hidden p-3 sm:p-6 lg:p-8"
      data-testid="no-club-home"
    >
      <LegendInventoryReel context="owner" />

      <section className="rounded-xl border border-[#1d3345] bg-[#07111c] p-5 sm:p-8">
        <p className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-[#d4a24c]">
          Start here · Executive Charter
        </p>
        <h1 className="gx-display mt-2 max-w-3xl text-3xl font-black uppercase leading-tight text-white sm:text-5xl">
          Create your club and sign the squad
        </h1>
        <p
          className="mt-3 max-w-2xl text-sm leading-6 text-slate-300"
          data-testid="member-start-guide"
        >
          Your personal wallet has{" "}
          <b className="font-mono tabular-nums text-white">{fmt(gtexBalance || "0")} GTX</b>. The
          first 500 club owners receive a 2,500 GTEX Coin grant for the squad. Entering a
          competition is free. Your manager runs the matches.
        </p>
        <ol className="mt-5 grid max-w-3xl gap-3 border-t border-[#162638] pt-5 text-sm leading-6 text-slate-200 sm:grid-cols-3">
          <li className="rounded-lg border border-[#162638] bg-[#050c15] p-3.5">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#d4a24c]">
              Step 01
            </p>
            <b className="mt-1 block text-white">Create the club</b>
            <span className="mt-1 block text-xs text-slate-400">
              The grant is there to sign active players.
            </span>
          </li>
          <li className="rounded-lg border border-[#162638] bg-[#050c15] p-3.5">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-400">
              Step 02
            </p>
            <b className="mt-1 block text-white">Sign players</b>
            <span className="mt-1 block text-xs text-slate-400">
              Recruit from Sign players in the day menu.
            </span>
          </li>
          <li className="rounded-lg border border-[#162638] bg-[#050c15] p-3.5">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
              Step 03
            </p>
            <b className="mt-1 block text-white">Play matches</b>
            <span className="mt-1 block text-xs text-slate-400">
              Matches finds another club. Send a challenge, or take an instant match.
            </span>
          </li>
        </ol>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Btn onClick={onCreateClub} data-testid="no-club-create-club">
            Create your club
          </Btn>
          <Link
            to="/app/referrals"
            className="rounded-lg border border-[#1d3345] bg-[#0b1625] px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-[#d4a24c] transition-colors hover:border-[#d4a24c]/60 hover:text-white"
            data-testid="no-club-invite"
          >
            Invite a friend
          </Link>
          <Link
            to="/app/community?tab=channels"
            className="rounded-lg border border-[#1d3345] bg-[#0b1625] px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-emerald-300 transition-colors hover:border-emerald-400/50 hover:text-white"
          >
            General chat
          </Link>
          <Link
            to="/app/finance"
            className="px-2 py-2 text-xs font-bold uppercase tracking-wider text-slate-400 hover:text-white"
          >
            Top up wallet
          </Link>
        </div>
      </section>

      <InviteStrip />
      <DashboardIntroVideo />
      <WorldClockCard />

      <section className="grid gap-4 md:grid-cols-3" aria-label="Explore GTEX">
        <Link
          to="/app/national"
          data-testid="no-club-national-team"
          className="group rounded-xl border border-[#1d3345] bg-[#07111c] p-5 transition-colors hover:border-emerald-400/60"
        >
          <Trophy className="mb-3 text-emerald-400" size={20} />
          <h2 className="gx-display text-xl font-bold uppercase text-white">National team</h2>
          <p className="mt-1.5 text-sm leading-5 text-slate-400">
            Enter an eligible national competition and rent players without owning a club.
          </p>
          <span className="mt-4 inline-block font-mono text-[11px] font-bold uppercase tracking-wider text-emerald-400">
            Explore national duty →
          </span>
        </Link>
        <Link
          to="/app/regen-world"
          data-testid="no-club-regen-world"
          className="group rounded-xl border border-[#1d3345] bg-[#07111c] p-5 transition-colors hover:border-sky-400/60"
        >
          <Globe2 className="mb-3 text-sky-400" size={20} />
          <h2 className="gx-display text-xl font-bold uppercase text-white">Regen world</h2>
          <p className="mt-1.5 text-sm leading-5 text-slate-400">
            Discover emerging talent and follow the next generation across GTEX.
          </p>
          <span className="mt-4 inline-block font-mono text-[11px] font-bold uppercase tracking-wider text-sky-400">
            Explore talent →
          </span>
        </Link>
        <Link
          to="/app/market"
          data-testid="no-club-player-shares"
          className="group rounded-xl border border-[#1d3345] bg-[#07111c] p-5 transition-colors hover:border-[#d4a24c]/60"
        >
          <Users className="mb-3 text-[#d4a24c]" size={20} />
          <h2 className="gx-display text-xl font-bold uppercase text-white">Player shares</h2>
          <p className="mt-1.5 text-sm leading-5 text-slate-400">
            Explore available player-share opportunities and club ownership markets.
          </p>
          <span className="mt-4 inline-block font-mono text-[11px] font-bold uppercase tracking-wider text-[#d4a24c]">
            Explore the market →
          </span>
        </Link>
      </section>

      <section className="grid gap-4 md:grid-cols-2" aria-label="Optional GTEX capabilities">
        <Link
          to="/app/creator-access"
          data-testid="no-club-creator-access"
          className="group rounded-xl border border-[#1d3345] bg-[#07111c] p-5 transition-colors hover:border-slate-500"
        >
          <Video className="mb-3 text-slate-200" size={20} />
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
            Creator tools
          </p>
          <h2 className="gx-display mt-1 text-xl font-bold uppercase text-white">
            Build a football audience
          </h2>
          <p className="mt-1.5 text-sm leading-5 text-slate-400">
            Use your existing GTEX ID to apply for creator access, publish football stories, and
            build a community. Creator tools do not require club ownership.
          </p>
          <span className="mt-4 inline-block font-mono text-[11px] font-bold uppercase tracking-wider text-slate-200 group-hover:text-white">
            Apply for creator access →
          </span>
        </Link>
        <Link
          to="/app/coin-traders"
          data-testid="no-club-coin-traders"
          className="group rounded-xl border border-[#d4a24c]/30 bg-[#07111c] p-5 transition-colors hover:border-[#d4a24c]/70"
        >
          <CandlestickChart className="mb-3 text-[#d4a24c]" size={20} />
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#d4a24c]">
            Coin trader tools
          </p>
          <h2 className="gx-display mt-1 text-xl font-bold uppercase text-white">
            Enter the GTEX economy
          </h2>
          <p className="mt-1.5 text-sm leading-5 text-slate-400">
            Coin traders are how members get more value for money. Buying and selling GTEX Coin
            through a verified trader guarantees a better price than paying the platform directly.
          </p>
          <span className="mt-4 inline-block font-mono text-[11px] font-bold uppercase tracking-wider text-[#d4a24c]">
            Explore Coin Traders →
          </span>
        </Link>
      </section>

      <section className="rounded-xl border border-[#1d3345] bg-[#07111c] p-5">
        <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-400">
          Your club
        </p>
        <h3 className="gx-display mt-1 text-xl font-black uppercase text-white">
          The first 500 club owners receive 2,500 GTEX Coin
        </h3>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
          Create the club, sign players with the grant, then open Matches and send a fixture.
          Your manager handles matchday. Coins you buy later go into the personal wallet, then into
          the club.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Btn onClick={onCreateClub}>Create your club</Btn>
          <Link
            to="/app/clubs"
            className="text-xs font-bold uppercase tracking-wider text-slate-300 hover:text-white"
          >
            My clubs
          </Link>
        </div>
      </section>
    </div>
  );
}

export function ControlCenter() {
  const { data, isLoading, isError, refetch } = useControlCenter();
  const { active: activeClub } = useActiveClub();
  const { data: clubDetail } = useClub(activeClub?.club_id);
  const { data: clubIdentity } = useQuery({
    queryKey: ["club-identity", activeClub?.club_id],
    enabled: Boolean(activeClub?.club_id),
    queryFn: async () => (await api.get(`/clubs/${activeClub?.club_id}/identity`)).data,
  });
  const { data: institutionalPulse } = useClubInstitutionalPulse(activeClub?.club_id);
  const { data: worldClubs = [] } = useQuery({
    queryKey: ["world-clubs"],
    enabled: Boolean(activeClub?.club_id),
    queryFn: async () => {
      try {
        return (await api.get("/owner/world/clubs")).data?.clubs || [];
      } catch {
        return [];
      }
    },
  });
  const [challengingClubId, setChallengingClubId] = useState<string | null>(null);
  const refresh = useRefreshOwner();
  const navigate = useNavigate();

  const [winBonusOpen, setWinBonusOpen] = useState(false);
  const [winBonusAmount, setWinBonusAmount] = useState("5000");
  const [winBonusNote, setWinBonusNote] = useState(
    "Victory performance bonus for the starting squad.",
  );
  const [pledgingBonus, setPledgingBonus] = useState(false);
  const [active3DScene, setActive3DScene] = useState("manager_arrival");
  const [pressConferenceOpen, setPressConferenceOpen] = useState(false);
  const [pressTone, setPressTone] = useState<"ambitious" | "calm" | "assertive" | "defiant">(
    "assertive",
  );
  const [pressStatement, setPressStatement] = useState(
    "We are laser-focused on continental glory and tactical discipline.",
  );
  const [submittingPress, setSubmittingPress] = useState(false);
  const [selectedOpsDestination, setSelectedOpsDestination] = useState<string>("executive_office");

  const handleHoldPressConference = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pressStatement.trim()) {
      toast.error("Please enter a statement for the media.");
      return;
    }
    setSubmittingPress(true);
    try {
      await api.post(`/owner/clubs/${activeClubProfile.club_id}/press-conference`, {
        tone: pressTone,
        statement: pressStatement.trim(),
      });
      toast.success("Press conference statement broadcast across GTEX newsroom!");
      setPressConferenceOpen(false);
      refresh();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSubmittingPress(false);
    }
  };

  if (isLoading) {
    return (
      <div className="mx-auto max-w-[1440px] p-4 sm:p-8">
        <div className="rounded-xl border border-[#1d3345] bg-[#07111c] p-6">
          <Loading label="Loading your GTEX workspace..." />
        </div>
      </div>
    );
  }
  if (isError || !data) {
    return (
      <div className="mx-auto max-w-[1440px] p-4 sm:p-8">
        <Empty
          testid="control-center-error-state"
          title="GTEX workspace unavailable"
          body="We could not load your account right now. Please refresh and try again."
          action={
            <Btn variant="secondary" onClick={() => refetch()} data-testid="control-center-retry-btn">
              Retry
            </Btn>
          }
        />
      </div>
    );
  }
  if (!(data.clubs || []).length) {
    return (
      <NoClubDashboard
        onCreateClub={() => navigate("/onboarding")}
        gtexBalance={data?.economy?.wallet?.gtex_total}
      />
    );
  }

  const wallet = data.economy?.wallet || {};
  const activeClubProfile =
    data.clubs?.find((c: any) => c.club_id === activeClub?.club_id) || data.clubs?.[0] || {};
  const upcomingFixture = data.fixtures?.upcoming?.[0];
  const recentResult = data.fixtures?.recent?.[0];
  const pendingInbox = data.inbox?.filter((i: any) => !i.is_read) || [];
  const waterfall = data.ecosystem_waterfall || {};
  const tvRevenue =
    waterfall.club_tv_revenue_gtex ??
    data.economy?.tv_revenue ??
    data.economy?.broadcast_revenue ??
    null;

  const appointed = clubDetail?.executive_staff || clubDetail?.staff || {};
  const managerRecord = appointed.first_team_manager || {};
  const managerIsCaretaker =
    !managerRecord?.name ||
    managerRecord.is_default ||
    managerRecord.manager_id === "gtex-staff-coach";
  const staffMap = {
    ...appointed,
    first_team_manager: managerIsCaretaker
      ? null
      : {
          ...managerRecord,
          name: managerRecord.name || managerRecord.display_name,
        },
  };
  const homeKit = clubIdentity?.jersey_set?.home;
  const filedXi = clubDetail?.matchday_xi || [];
  const academyReady = (clubDetail?.squad || []).filter((player: any) => {
    const status = String(player.squad_status || "").toLowerCase();
    return (
      (status === "academy" || status === "u21") &&
      Number(player.readiness_assessment?.readiness_score || 0) >= 60
    );
  }).length;
  const firstTeamPitch = (clubDetail?.squad || []).filter((player: any) => {
    const status = String(player.squad_status || "first_team").toLowerCase();
    return status === "first_team" || status === "senior";
  });
  const activePitchPlayers = filedXi.length > 0 ? filedXi : firstTeamPitch;
  const activeFormation =
    clubDetail?.matchday_formation || clubDetail?.tactics?.formation || undefined;
  const pitchLead = placeFirstTeamOnPitch(activePitchPlayers, activeFormation).find(
    (slot) => slot.player,
  );
  const seat = (person: any) => Boolean(person?.name);
  const executives = [
    {
      roleKey: "first_team_manager",
      roleLabel: "First-Team Manager",
      name: staffMap.first_team_manager?.name || "Seat empty",
      portrait: staffMap.first_team_manager?.portrait_url,
      mood: seat(staffMap.first_team_manager) ? (staffMap.first_team_manager?.mood ?? null) : null,
      agenda: seat(staffMap.first_team_manager)
        ? staffMap.first_team_manager?.personal_agenda || "No agenda filed."
        : "This seat is empty.",
      secretTrait: staffMap.first_team_manager?.secret_trait || "",
      poachingRisk: staffMap.first_team_manager?.poaching_risk || "low",
      to: "/app/squad",
      accent: "text-emerald-400",
    },
    {
      roleKey: "general_manager",
      roleLabel: "General Manager (GM)",
      name: staffMap.general_manager?.name || "Seat empty",
      portrait: staffMap.general_manager?.portrait_url,
      mood: seat(staffMap.general_manager) ? (staffMap.general_manager?.mood ?? null) : null,
      agenda: seat(staffMap.general_manager)
        ? staffMap.general_manager?.personal_agenda || "No agenda filed."
        : "This seat is empty.",
      secretTrait: staffMap.general_manager?.secret_trait || "",
      poachingRisk: staffMap.general_manager?.poaching_risk || "low",
      to: "/app/finance",
      accent: "text-sky-400",
    },
    {
      roleKey: "head_of_youth_development",
      roleLabel: "Head of Youth Dev (HOYD)",
      name: staffMap.head_of_youth_development?.name || "Seat empty",
      portrait: staffMap.head_of_youth_development?.portrait_url,
      mood: seat(staffMap.head_of_youth_development)
        ? (staffMap.head_of_youth_development?.mood ?? null)
        : null,
      agenda: seat(staffMap.head_of_youth_development)
        ? staffMap.head_of_youth_development?.personal_agenda || "No agenda filed."
        : "This seat is empty.",
      secretTrait: staffMap.head_of_youth_development?.secret_trait || "",
      poachingRisk: staffMap.head_of_youth_development?.poaching_risk || "low",
      to: "/app/academy",
      accent: "text-[#d4a24c]",
    },
  ];

  const handlePledgeWinBonus = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(winBonusAmount);
    if (!amount || amount <= 0) {
      toast.error("Please enter a valid GTX bonus amount.");
      return;
    }
    setPledgingBonus(true);
    try {
      await api.post(`/owner/clubs/${activeClubProfile.club_id}/win-bonus`, {
        amount_gtex: amount,
        note: winBonusNote.trim() || undefined,
      });
      toast.success(`Pledged ${fmt(amount)} GTX pre-match win bonus! Squad morale boosted.`);
      setWinBonusOpen(false);
      refresh();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setPledgingBonus(false);
    }
  };

  const squadReady = activePitchPlayers.length >= 11;
  const executiveWorkspaces = [
    {
      to: "/app/squad",
      label: "Squad Roster",
      sub: "Contracts & Morale",
      icon: Shirt,
      color: "text-emerald-400",
    },
    {
      to: "/app/academy",
      label: "Youth & Son",
      sub: "Build-A-Son & HOYD",
      icon: Sprout,
      color: "text-emerald-300",
    },
    {
      to: "/app/regen-world",
      label: "Regen World",
      sub: "Bloodlines & DNA",
      icon: Sparkles,
      color: "text-[#d4a24c]",
    },
    {
      to: "/app/transfer-hub",
      label: "Transfer Hub",
      sub: "Bids & Unveilings",
      icon: Compass,
      color: "text-sky-400",
    },
    {
      to: "/app/competitions",
      label: "Competitions",
      sub: "ELO & Leaderboards",
      icon: Swords,
      color: "text-emerald-400",
    },
    {
      to: "/app/showroom",
      label: "Club Prestige",
      sub: "Showroom",
      icon: Gift,
      color: "text-[#d4a24c]",
    },
    {
      to: "/app/campus",
      label: "Campus",
      sub: "Ground & Buildings",
      icon: Compass,
      color: "text-sky-400",
    },
    {
      to: "/app/trophies",
      label: "Trophy Cabinet",
      sub: "Club Honors",
      icon: Crown,
      color: "text-[#d4a24c]",
    },
    {
      to: "/app/jackpot",
      label: "Jackpot Pool",
      sub: "25% Fee Recycling",
      icon: Crown,
      color: "text-amber-300",
    },
    {
      to: "/app/newsroom",
      label: "AI Newsroom",
      sub: "Press & Broadcasts",
      icon: Newspaper,
      color: "text-slate-100",
    },
    {
      to: "/app/finance",
      label: "Club Ledger",
      sub: "Treasury & Wages",
      icon: Wallet,
      color: "text-emerald-300",
    },
  ];

  const unifiedPrestige =
    institutionalPulse?.reputation_dimensions?.overall_reputation_prestige ??
    clubDetail?.reputation_dimensions?.overall_reputation_prestige ??
    activeClubProfile.prestige ??
    null;

  return (
    <div
      className="mx-auto max-w-[1440px] space-y-6 overflow-x-hidden p-3 sm:p-6 lg:p-8"
      data-testid="control-center-screen"
    >
      <LegendInventoryReel context="owner" />

      {/* ===================================================================== */}
      {/* TIER 1: EXECUTIVE CLUB IDENTITY & LIVE TREASURY / VALUATION STRIP     */}
      {/* ===================================================================== */}
      <section className="overflow-hidden rounded-xl border border-[#1d3345] bg-[#07111c]">
        {/* Top Executive Header */}
        <div className="flex flex-col gap-5 p-4 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-4 sm:gap-5">
            <Link
              to={
                activeClubProfile.club_id
                  ? `/app/clubs/${activeClubProfile.club_id}/studio`
                  : "/app/club/studio"
              }
              data-testid="club-home-jersey"
              className="relative flex h-20 w-16 shrink-0 items-end justify-center rounded-lg border border-[#1d3345] bg-[#050c15] p-1.5 transition-colors hover:border-[#d4a24c]/60 sm:h-24 sm:w-20"
              title="Crest and kit"
            >
              {activeClubProfile.crest_url ? (
                <img
                  src={activeClubProfile.crest_url}
                  alt=""
                  className="h-16 w-14 object-contain sm:h-20 sm:w-16"
                  data-testid="club-home-crest"
                />
              ) : (
                <>
                  <span
                    className="absolute top-2 h-2.5 w-7 rounded-sm"
                    style={{
                      background:
                        homeKit?.secondary_color || activeClubProfile.secondary_color || "#0f172a",
                    }}
                  />
                  <span
                    className="flex h-14 w-12 items-start justify-center rounded-b-md border border-white/15 pt-2.5 text-[10px] font-black sm:h-[4.25rem] sm:w-14 sm:text-[11px]"
                    style={{
                      background:
                        homeKit?.primary_color || activeClubProfile.primary_color || "#10b981",
                      color:
                        homeKit?.accent_color || activeClubProfile.secondary_color || "#070b11",
                      boxShadow: `inset 0 -14px 0 ${homeKit?.shorts_color || homeKit?.secondary_color || "#0f172a"}`,
                    }}
                  >
                    {(
                      homeKit?.front_text ||
                      activeClubProfile.short_name ||
                      activeClubProfile.club_name ||
                      "GTX"
                    )
                      .slice(0, 3)
                      .toUpperCase()}
                  </span>
                </>
              )}
            </Link>

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  {activeClubProfile.stage || "Active Simulation"}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  ID: {activeClubProfile.club_id?.slice(0, 8)}
                </span>
                {unifiedPrestige != null && (
                  <span className="rounded border border-[#d4a24c]/35 bg-[#d4a24c]/10 px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[#d4a24c]">
                    PRESTIGE {unifiedPrestige}/100
                  </span>
                )}
              </div>
              <h1 className="gx-display truncate text-3xl font-black uppercase leading-none tracking-tight text-white sm:text-4xl lg:text-5xl">
                {activeClubProfile.club_name || "Football Club HQ"}
              </h1>
              <p className="text-xs leading-5 text-slate-300 sm:text-sm">
                <span className="font-semibold text-[#d4a24c]">
                  {activeClubProfile.division_name || "Foundation"}
                </span>{" "}
                · {activeClubProfile.competition?.name || "Not entered in a competition yet"} ·
                Managed by{" "}
                <b className="text-white">{staffMap.first_team_manager?.name || "your staff"}</b>
              </p>
            </div>
          </div>

          {/* Executive Quick Navigation */}
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/club/${activeClubProfile.public_profile_slug || activeClubProfile.club_id}`}
              className="gx-btn gx-btn-secondary flex items-center gap-1.5 text-xs"
              data-testid="view-public-club-home-btn"
            >
              <BookOpen size={14} className="text-[#d4a24c]" />
              <span>Public Club Profile</span>
              <ExternalLink size={12} className="text-slate-400" />
            </Link>
            <Link
              to="/app/trophies"
              className="gx-btn gx-btn-secondary flex items-center gap-1.5 text-xs"
              data-testid="trophy-dynasty-shortcut-btn"
            >
              <Trophy size={14} className="text-[#d4a24c]" />
              <span>Honors & Dynasty</span>
            </Link>
            <Link
              to="/app/transfer-hub"
              className="gx-btn gx-btn-primary flex items-center gap-1.5 text-xs"
              data-testid="transfer-hub-shortcut-btn"
            >
              <Compass size={14} />
              <span>Transfer Workspace</span>
            </Link>
          </div>
        </div>

        {/* Live Financial & Prestige Command Strip (1px divided ledger) */}
        <div className="grid grid-cols-1 divide-y divide-[#162638] border-t border-[#162638] bg-[#050c15] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          <div className="p-4 sm:border-b sm:border-r sm:border-[#162638] lg:border-b-0 lg:border-r-0">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
              Your GTEX Coin
            </p>
            <p
              className="gx-mono mt-1 text-2xl font-black tabular-nums text-white"
              data-testid="home-personal-gtex"
            >
              {fmt(wallet.gtex_total)} <span className="text-xs font-bold text-emerald-400">GTX</span>
            </p>
            <p className="mt-1 text-[11px] leading-4 text-slate-400">
              Personal wallet. Club cash is separate. Withdrawable:{" "}
              <b className="font-mono tabular-nums text-emerald-400">
                {fmt(wallet.withdrawable ?? wallet.gtex_earned)}
              </b>
            </p>
          </div>

          <div className="p-4 sm:border-b sm:border-[#162638] lg:border-b-0">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
              Fan Tokens (FAN)
            </p>
            <p className="gx-mono mt-1 text-2xl font-black tabular-nums text-[#d4a24c]">
              {fmt(wallet.fan_total)} <span className="text-xs font-bold text-[#d4a24c]/80">FAN</span>
            </p>
            <p className="mt-1 text-[11px] leading-4 text-slate-400">Community & Voting Reserve</p>
          </div>

          <div className="p-4 sm:border-r sm:border-[#162638] lg:border-r-0">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
              Club Valuation
            </p>
            <p className="gx-mono mt-1 text-2xl font-black tabular-nums text-emerald-300">
              {activeClubProfile.value != null ? fmt(activeClubProfile.value) : "Not valued"}{" "}
              <span className="text-xs font-bold text-emerald-400/80">GTX</span>
            </p>
            <p className="mt-1 text-[11px] leading-4 text-slate-400">
              Trend:{" "}
              <b className="font-mono tabular-nums text-emerald-400">
                +{activeClubProfile.value_trend ?? "0.0"}%
              </b>
            </p>
          </div>

          <div className="p-4">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
              Broadcast & TV Rights
            </p>
            <p className="gx-mono mt-1 text-2xl font-black tabular-nums text-sky-300">
              {tvRevenue ? `${fmt(tvRevenue)} GTX` : "No fee recorded"}
            </p>
            <p className="mt-1 text-[11px] leading-4 text-slate-400">
              Continental Matchday Allocation
            </p>
          </div>
        </div>
      </section>

      {/* Owner Priority Action Strip + Referral */}
      <section
        className="rounded-xl border border-[#1d3345] bg-[#07111c] p-4 sm:p-5"
        data-testid="owner-start-strip"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-400">
              {squadReady ? "Play the next match" : "Your club still needs a match"}
            </p>
            <h2 className="gx-display mt-0.5 text-xl font-black uppercase text-white sm:text-2xl">
              {squadReady ? "Find a club and send the fixture" : "Sign the squad, then send a match"}
            </h2>
          </div>
          <p className="max-w-md text-xs leading-5 text-slate-400">
            Entry is free. Matches lists every club. Challenge Match sends them a fixture. Find
            Instant Match pairs you straight away.
          </p>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <Link
            to="/app/transfer-hub"
            data-testid="owner-start-sign"
            className="rounded-lg border border-[#1a2c40] bg-[#050c15] p-3.5 transition-colors hover:border-emerald-400/60"
          >
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-400">
              1 · Squad
            </p>
            <p className="mt-1 text-sm font-bold text-white">Sign players</p>
            <p className="mt-1 text-xs leading-5 text-slate-400">
              {squadReady
                ? `${activePitchPlayers.length} on the sheet. Add the players you still want.`
                : "A match needs a squad. The welcome grant signs active players at GSI 74 and under."}
            </p>
          </Link>
          <Link
            to="/app/competitions#find-clubs"
            data-testid="owner-start-match"
            className="rounded-lg border border-[#1a2c40] bg-[#050c15] p-3.5 transition-colors hover:border-[#d4a24c]/60"
          >
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#d4a24c]">
              2 · Match
            </p>
            <p className="mt-1 text-sm font-bold text-white">Find a club and play</p>
            <p className="mt-1 text-xs leading-5 text-slate-400">
              Open the club directory, send a challenge, or take an instant match. Entry is free.
            </p>
          </Link>
          <Link
            to="/app/community?tab=channels"
            data-testid="owner-start-chat"
            className="rounded-lg border border-[#1a2c40] bg-[#050c15] p-3.5 transition-colors hover:border-sky-400/60"
          >
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-sky-400">
              3 · Chat
            </p>
            <p className="mt-1 text-sm font-bold text-white">General lounge</p>
            <p className="mt-1 text-xs leading-5 text-slate-400">
              The club chat is open to every owner. Ask for a match in the lounge.
            </p>
          </Link>
        </div>

        <div className="mt-3">
          <InviteStrip />
        </div>
      </section>

      {/* Apex Executive Telemetry Deck */}
      <section
        className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12"
        data-testid="apex-command-deck"
      >
        <div className="min-w-0 lg:col-span-4">
          <HolographicPlayerCard
            name={pitchLead?.player?.name || "First-team sheet"}
            position={pitchLead?.player?.position || "ST"}
            overall={Number(pitchLead?.ovr || 0)}
            potential={Number(pitchLead?.player?.potential || 0)}
            clubName={activeClubProfile.club_name || "GTEX FC"}
            priceGtx={Number(pitchLead?.player?.value_coin || 0)}
            jerseyNumber={pitchLead?.shirt}
            portraitUrl={
              pitchLead?.player?.portrait_url || (pitchLead?.player as any)?.portraitUrl || null
            }
            badgeLabel="★ CLUB TALISMAN FOIL"
            actionLabel="Inspect Squad →"
            onAction={() => navigate("/app/squad")}
          />
        </div>
        <div className="flex min-w-0 lg:col-span-4">
          <div className="w-full">
            <TelemetrySparklineCard
              title="CLUB TREASURY"
              subtitle={`${activeClubProfile.club_name || "Club"} · ${fmt(clubDetail?.economy?.gifts_fan_coin || 0)} Fan Coin`}
              amount={Number(clubDetail?.economy?.cash_gtex || 0)}
              currency="GTX"
            />
          </div>
        </div>
        <div className="min-w-0 lg:col-span-4">
          <TacticalPitch25D
            formation={activeFormation}
            players={activePitchPlayers}
            onSelectPlayer={() => navigate("/app/squad")}
          />
        </div>
      </section>

      {/* ===================================================================== */}
      {/* TIER 2: OPERATIONS CENTRE, DAILY BRIEFING & URGENT DECISIONS          */}
      {/* ===================================================================== */}
      <section className="space-y-4">
        <SectionHeading
          eyebrow="Operations & Governance"
          title="Daily Owner Briefing & Living Operations Centre"
          meta="Synchronized with world time"
        />

        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
          <div className="min-w-0 xl:col-span-7">
            <OwnerBriefingPanel
              clubId={activeClubProfile.club_id}
              initialData={data.daily_briefing}
              onSelectDestination={(destKey) => setSelectedOpsDestination(destKey)}
              onDecisionExecuted={refresh}
            />
          </div>
          <div className="min-w-0 xl:col-span-5">
            <WorldClockCard />
          </div>
        </div>

        <ClubOperationsCentre3D
          clubId={activeClubProfile.club_id}
          selectedDestinationKey={selectedOpsDestination}
          onSelectDestinationKey={(destKey) => setSelectedOpsDestination(destKey)}
          onHubUpdated={refresh}
        />
      </section>

      {/* Matchday Rail & Urgent Boardroom Decisions */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Matchday Command Rail (7 cols) */}
        <section className="rounded-xl border border-[#1d3345] bg-[#07111c] p-4 sm:p-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-2 border-b border-[#162638] pb-3">
            <div className="flex items-center gap-2">
              <Trophy size={16} className="text-[#d4a24c]" />
              <h3 className="gx-display text-lg font-black uppercase tracking-wide text-white sm:text-xl">
                Matchday Rail & Schedule
              </h3>
            </div>
            <Link
              to="/app/competitions"
              className="font-mono text-[11px] font-bold uppercase text-emerald-400 hover:text-emerald-300"
            >
              All Fixtures →
            </Link>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Next Upcoming Match */}
            <div className="flex flex-col justify-between space-y-3 rounded-lg border border-emerald-500/30 bg-[#050c15] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded border border-emerald-500/30 bg-emerald-950/80 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-emerald-300">
                  <Radio size={10} className="text-emerald-400" /> NEXT FIXTURE
                </span>
                {upcomingFixture?.round && (
                  <span className="font-mono text-[10px] tabular-nums text-slate-400">
                    Round {upcomingFixture.round}
                  </span>
                )}
              </div>
              {upcomingFixture ? (
                <div className="space-y-1">
                  <p className="text-sm font-bold uppercase text-white">
                    {upcomingFixture.home_name || activeClubProfile.club_name}
                  </p>
                  <p className="font-mono text-xs font-black uppercase text-emerald-400">vs</p>
                  <p className="text-sm font-bold uppercase text-white">
                    {upcomingFixture.away_name || "Opponent"}
                  </p>
                </div>
              ) : (
                <div className="py-2">
                  <p className="text-xs font-bold text-slate-200">No fixture yet</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {activeClubProfile.division_name || "Foundation"} · entry is free
                  </p>
                </div>
              )}
              {filedXi.length > 0 ? (
                <p className="text-[11px] leading-5 text-slate-300" data-testid="console-filed-xi">
                  Filed eleven: {filedXi.map((player: any) => player.name).join(", ")}
                </p>
              ) : (
                <p className="text-[11px] text-slate-500">No eleven filed yet.</p>
              )}
              <Link
                to="/app/squad?sheet=academy"
                className="text-[11px] font-semibold text-emerald-300 hover:underline"
              >
                <span className="tabular-nums">{academyReady}</span> academy{" "}
                {academyReady === 1 ? "player is" : "players are"} ready to move
              </Link>
              <Link
                to={
                  upcomingFixture
                    ? `/app/competitions/${upcomingFixture.competition_id}`
                    : "/app/competitions"
                }
                className="gx-btn gx-btn-primary mt-1 w-full text-center text-xs font-bold"
                data-testid="console-enter-competition"
              >
                {upcomingFixture ? "Match Briefing & Overview" : "Enter a competition"}
              </Link>
            </div>

            {/* Latest Result */}
            <div className="flex flex-col justify-between space-y-3 rounded-lg border border-[#1a2c40] bg-[#050c15] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded border border-[#24384e] bg-[#0b1625] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-slate-300">
                  LATEST RESULT
                </span>
                {recentResult?.round && (
                  <span className="font-mono text-[10px] tabular-nums text-slate-400">
                    Round {recentResult.round}
                  </span>
                )}
              </div>
              {recentResult ? (
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-200">
                    {recentResult.home_name || activeClubProfile.club_name}
                  </p>
                  <p className="gx-mono text-2xl font-black tabular-nums text-[#d4a24c]">
                    {recentResult.home_goals} - {recentResult.away_goals}
                  </p>
                  <p className="text-sm font-semibold text-slate-200">
                    {recentResult.away_name || "Opponent"}
                  </p>
                </div>
              ) : (
                <div className="py-2">
                  <p className="text-xs font-bold text-slate-200">No Results Recorded Yet</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Completed match reports will show here.
                  </p>
                </div>
              )}
              <Link
                to={recentResult ? `/app/match/${recentResult.id}` : "/app/competitions"}
                className="gx-btn gx-btn-secondary mt-1 w-full text-center text-xs font-bold"
              >
                Match Report & Highlights
              </Link>
            </div>
          </div>
        </section>

        {/* Action Queue & Decisions Awaiting Attention (5 cols) */}
        <section className="rounded-xl border border-[#1d3345] bg-[#07111c] p-4 sm:p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2 border-b border-[#162638] pb-3">
            <div className="flex items-center gap-2">
              <ShieldAlert size={16} className="text-[#d4a24c]" />
              <h3 className="gx-display text-lg font-black uppercase tracking-wide text-white sm:text-xl">
                Decisions Awaiting Action
              </h3>
            </div>
            <Link
              to="/app/inbox"
              className="font-mono text-[11px] font-bold uppercase tabular-nums text-[#d4a24c] hover:text-amber-300"
            >
              Inbox ({pendingInbox.length}) →
            </Link>
          </div>

          <div className="mt-4 space-y-2.5">
            {pendingInbox.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#1d3345] bg-[#050c15] p-6 text-center text-xs text-slate-400">
                <CheckCircle2 size={22} className="mx-auto mb-2 text-emerald-400" />
                <p className="font-bold uppercase text-white">All Boardroom Actions Resolved</p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Manager, transfers, and facility tasks up to date.
                </p>
              </div>
            ) : (
              pendingInbox
                .slice(0, 3)
                .map((item: any) => <InboxItem key={item.id} item={item} onDone={() => {}} />)
            )}
          </div>
        </section>
      </div>

      {/* Boardroom Leadership & Institutional Standing */}
      <section className="space-y-4">
        <SectionHeading
          eyebrow="Executive Boardroom & Standing"
          title="Leadership Triumvirate & Institutional Pulse"
        />

        {/* Executive Boardroom Triumvirate (Manager, GM, HOYD) */}
        <div
          className="grid grid-cols-1 divide-y divide-[#162638] overflow-hidden rounded-xl border border-[#1d3345] bg-[#07111c] md:grid-cols-3 md:divide-x md:divide-y-0"
          data-testid="executive-triumvirate-strip"
        >
          {executives.map((exec) => (
            <Link
              key={exec.roleKey}
              to={exec.to}
              className="group flex flex-col justify-between space-y-3 p-4 transition-colors hover:bg-[#0b1625] sm:p-5"
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`font-mono text-[10px] font-bold uppercase tracking-[0.16em] ${exec.accent}`}
                  >
                    {exec.roleLabel}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {exec.mood != null && (
                      <Chip tone={exec.mood >= 70 ? "emerald" : exec.mood >= 50 ? "gold" : "red"}>
                        <span className="tabular-nums">Mood {exec.mood}</span>
                      </Chip>
                    )}
                    {exec.poachingRisk === "high" && exec.name !== "Seat empty" && (
                      <Chip tone="red">Poach Risk</Chip>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {exec.portrait ? (
                    <img
                      src={exec.portrait}
                      alt=""
                      className="h-11 w-11 shrink-0 rounded-full border border-[#1d3345] object-cover"
                    />
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <h3 className="gx-display truncate text-lg font-bold uppercase text-white group-hover:text-emerald-300">
                      {exec.name}
                    </h3>
                    {exec.secretTrait ? (
                      <span className="mt-0.5 inline-block rounded border border-[#d4a24c]/25 bg-[#d4a24c]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#d4a24c]">
                        {exec.secretTrait}
                      </span>
                    ) : null}
                  </div>
                </div>
                <p className="line-clamp-2 text-xs leading-5 text-slate-400">
                  <b className="text-slate-300">Agenda:</b> {exec.agenda}
                </p>
              </div>
              {exec.roleKey === "first_team_manager" && clubDetail?.tactics?.formation ? (
                <p
                  className="border-t border-[#162638] pt-2 font-mono text-[11px] tabular-nums text-emerald-300"
                  data-testid="dashboard-manager-tactics"
                >
                  {clubDetail.tactics.formation}
                  {Array.isArray(clubDetail.tactics.formations) &&
                  clubDetail.tactics.formations.length > 1
                    ? ` (${clubDetail.tactics.formations.join(" · ")})`
                    : ""}
                  {clubDetail.tactics.style ? ` · ${clubDetail.tactics.style}` : ""}
                  {clubDetail.tactics.tactical_flexibility != null
                    ? ` · flexibility ${clubDetail.tactics.tactical_flexibility}`
                    : ""}
                  {clubDetail.tactics.youth_development != null
                    ? ` · youth ${clubDetail.tactics.youth_development}`
                    : ""}
                  {clubDetail.tactics.tactical_match_bonus != null
                    ? ` · match ${clubDetail.tactics.tactical_match_bonus > 0 ? "+" : ""}${clubDetail.tactics.tactical_match_bonus}`
                    : ""}
                </p>
              ) : null}
            </Link>
          ))}
        </div>

        {/* Institutional Pulse: Supporters, Media & Archive */}
        <div
          className="grid grid-cols-1 divide-y divide-[#162638] overflow-hidden rounded-xl border border-[#1d3345] bg-[#07111c] md:grid-cols-3 md:divide-x md:divide-y-0"
          data-testid="institutional-pulse-strip"
        >
          <Link
            to="/app/story"
            data-testid="control-center-supporters-card"
            className="group space-y-2 p-4 transition-colors hover:bg-[#0b1625] sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-400">
                Supporter Ecosystem
              </span>
              <Chip
                tone={
                  clubDetail?.supporters_summary?.overall_sentiment == null
                    ? "default"
                    : clubDetail.supporters_summary.overall_sentiment >= 65
                      ? "emerald"
                      : clubDetail.supporters_summary.overall_sentiment >= 45
                        ? "gold"
                        : "red"
                }
              >
                <span className="tabular-nums">
                  {clubDetail?.supporters_summary?.overall_sentiment == null
                    ? "No sentiment filed"
                    : `Sentiment ${clubDetail.supporters_summary.overall_sentiment}/100`}
                </span>
              </Chip>
            </div>
            <h3 className="gx-display text-base font-bold uppercase text-white group-hover:text-emerald-300">
              {clubDetail?.supporters_summary?.identity_archetype
                ? label(clubDetail.supporters_summary.identity_archetype)
                : "No supporter profile yet"}
            </h3>
            <p className="text-xs text-slate-400">
              Protest stage:{" "}
              <b className="text-slate-200">
                {label(clubDetail?.supporters_summary?.protest_stage || "none")}
              </b>{" "}
              · Gate modifier:{" "}
              <b className="font-mono tabular-nums text-emerald-300">
                {(clubDetail?.supporters_summary?.attendance_modifier_pct ?? 0) >= 0 ? "+" : ""}
                {clubDetail?.supporters_summary?.attendance_modifier_pct ?? 0}%
              </b>
            </p>
          </Link>

          <Link
            to="/app/newsroom"
            data-testid="control-center-media-card"
            className="group space-y-2 p-4 transition-colors hover:bg-[#0b1625] sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-sky-400">
                Media Scrutiny
              </span>
              <Chip tone="blue">
                <span className="tabular-nums">
                  {clubDetail?.media_standing?.public_reputation_score == null
                    ? "No standing filed"
                    : `Rep ${clubDetail.media_standing.public_reputation_score}`}
                </span>
              </Chip>
            </div>
            <h3 className="gx-display text-base font-bold uppercase text-white group-hover:text-sky-300">
              {clubDetail?.media_standing?.reputation_tier || "No media standing yet"}
            </h3>
            <p className="text-xs text-slate-400">
              Leadership pressure:{" "}
              <b className="font-mono tabular-nums text-[#d4a24c]">
                {clubDetail?.media_standing?.leadership_pressure_index == null
                  ? "not filed"
                  : `${clubDetail.media_standing.leadership_pressure_index}/100`}
              </b>{" "}
              · Commercial:{" "}
              <b className="font-mono tabular-nums text-emerald-300">
                {clubDetail?.media_standing?.commercial_attractiveness_index == null
                  ? "not filed"
                  : `${clubDetail.media_standing.commercial_attractiveness_index}/100`}
              </b>
            </p>
          </Link>

          <Link
            to="/app/story"
            data-testid="control-center-history-card"
            className="group space-y-2 p-4 transition-colors hover:bg-[#0b1625] sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-[#d4a24c]">
                Institutional Archive
              </span>
              <Chip tone="gold">Durable Ledger</Chip>
            </div>
            <h3 className="gx-display text-base font-bold uppercase text-white group-hover:text-[#d4a24c]">
              Club History, Tenures & Records
            </h3>
            <p className="text-xs text-slate-400">
              Unified rep:{" "}
              <b className="font-mono tabular-nums text-[#d4a24c]">
                {unifiedPrestige ?? "not filed"}
                {unifiedPrestige != null ? "/100" : ""}
              </b>{" "}
              · Correlated chains:{" "}
              <b className="font-mono tabular-nums text-white">
                {(institutionalPulse?.unified_timeline || []).length}
              </b>{" "}
              {(institutionalPulse?.staff_and_governance?.supporter_driven_agenda || []).length >
                0 && (
                <span className="font-semibold text-rose-300">
                  · {institutionalPulse.staff_and_governance.supporter_driven_agenda.length} board
                  alert
                </span>
              )}
            </p>
          </Link>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* TIER 3: EXECUTIVE ACTIONS, PRESENTATION & WORLD CLUB DISCOVERY        */}
      {/* ===================================================================== */}
      <section className="space-y-4">
        <SectionHeading
          eyebrow="Executive Actions"
          title="Capital Injection, Media & Revenue Command"
        />

        {/* Capital Injection */}
        <ClubTreasuryMove clubId={activeClubProfile.club_id} onMoved={refresh} />

        {/* Ecosystem Revenue, Press Conference & Win Bonus Command */}
        <section
          className="overflow-hidden rounded-xl border border-[#1d3345] bg-[#07111c]"
          data-testid="ecosystem-revenue-card"
        >
          <div className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Coins className="shrink-0 text-[#d4a24c]" size={17} />
                <h3 className="gx-display text-lg font-black uppercase text-white sm:text-xl">
                  Ecosystem Revenue & Win Bonus Command
                </h3>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                TV broadcast allocation, participation grants, prize recycling, and squad win bonus
                incentives.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPressConferenceOpen(true)}
                className="gx-btn gx-btn-secondary flex items-center gap-2 text-xs"
                data-testid="press-conference-btn"
              >
                <Radio size={14} className="text-sky-300" />
                <span>Convene Press Conference</span>
              </button>
              <button
                type="button"
                onClick={() => setWinBonusOpen(true)}
                className="gx-btn gx-btn-primary flex items-center gap-2 text-xs"
                data-testid="pledge-win-bonus-btn"
              >
                <Flame size={14} className="text-slate-950" />
                <span>Pledge Win Bonus</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 divide-y divide-[#162638] border-t border-[#162638] bg-[#050c15] lg:grid-cols-4 lg:divide-x lg:divide-y-0">
            <div className="border-r border-[#162638] p-4 lg:border-r-0">
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">
                TV Broadcast Rights
              </p>
              <p className="gx-mono mt-1 text-xl font-black tabular-nums text-sky-300">
                {fmt(waterfall.club_tv_revenue_gtex ?? 0)} <span className="text-xs">GTX</span>
              </p>
              <p className="mt-0.5 text-[10px] text-slate-500">Continental pool share</p>
            </div>
            <div className="p-4">
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Competition Grants
              </p>
              <p className="gx-mono mt-1 text-xl font-black tabular-nums text-emerald-300">
                {fmt(waterfall.club_competition_grants_gtex ?? 0)}{" "}
                <span className="text-xs">GTX</span>
              </p>
              <p className="mt-0.5 text-[10px] text-slate-500">Participation stipend</p>
            </div>
            <div className="border-r border-[#162638] p-4 lg:border-r-0">
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Prize Winnings
              </p>
              <p className="gx-mono mt-1 text-xl font-black tabular-nums text-[#d4a24c]">
                {fmt(waterfall.club_prize_winnings_gtex ?? 0)} <span className="text-xs">GTX</span>
              </p>
              <p className="mt-0.5 text-[10px] text-slate-500">Matchday performance</p>
            </div>
            <div className="p-4">
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Matchday Gate & Misc
              </p>
              <p className="gx-mono mt-1 text-xl font-black tabular-nums text-slate-100">
                {fmt(waterfall.club_matchday_revenue_gtex ?? 0)} <span className="text-xs">GTX</span>
              </p>
              <p className="mt-0.5 text-[10px] text-slate-500">Turnstile & concessions</p>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-2 border-t border-[#162638] bg-[#07111c] px-4 py-3 text-xs text-slate-300 sm:flex-row sm:items-center sm:px-5">
            <div className="flex items-center gap-2">
              <Sparkles size={14} className="shrink-0 text-emerald-400" />
              <span>
                Ecosystem Fee Recycling: <b className="text-white">40% TV Broadcast Pool</b> ·{" "}
                <b className="text-white">35% Competition Prizes</b> ·{" "}
                <b className="text-white">25% Global Jackpot Pool</b>
              </span>
            </div>
            <Link
              to="/app/jackpot"
              className="shrink-0 font-mono text-[11px] font-bold uppercase text-emerald-400 hover:text-emerald-300"
            >
              View Jackpot Pool →
            </Link>
          </div>
        </section>

        {/* Official Club Presentation */}
        <section
          className="space-y-4 rounded-xl border border-[#d4a24c]/30 bg-[#07111c] p-4 sm:p-5"
          data-testid="executive-3d-suite"
        >
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#d4a24c]">
                Official pictures
              </p>
              <h3 className="gx-display mt-0.5 text-xl font-black uppercase text-white">
                Club presentation
              </h3>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: "manager_arrival", label: "Manager arrival" },
                { id: "signing_walkout", label: "Signing walkout" },
                { id: "world_gala", label: "Awards gala" },
                { id: "luxury_turntable", label: "Luxury vault" },
                { id: "boardroom_clash", label: "Boardroom" },
                { id: "club_takeover", label: "Club takeover" },
                { id: "facility_upgrade", label: "Stadium campus" },
                { id: "competition_final", label: "Finals plinth" },
                { id: "private_jet_flex", label: "Executive jet" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActive3DScene(tab.id)}
                  className={`rounded-md px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider transition-colors ${
                    active3DScene === tab.id
                      ? "bg-[#d4a24c] text-slate-950"
                      : "border border-[#1d3345] bg-[#050c15] text-slate-300 hover:border-[#d4a24c]/40 hover:text-white"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <VogueStaffStill
            scene={active3DScene}
            clubName={activeClubProfile.club_name || "Your club"}
            people={executives.map((exec) => {
              const record =
                (staffMap as Record<string, { portrait_url?: string; photo_url?: string }>)[
                  exec.roleKey
                ] || {};
              return {
                name: exec.name,
                role: exec.roleLabel,
                detail: exec.agenda,
                portraitUrl:
                  record.portrait_url ||
                  record.photo_url ||
                  (exec.roleKey === "first_team_manager"
                    ? clubDetail?.manager_profile?.portrait_url
                    : null),
                rating: exec.mood,
              };
            })}
            quote={
              executives[
                active3DScene === "luxury_turntable" || active3DScene === "boardroom_clash"
                  ? 1
                  : active3DScene === "facility_upgrade"
                    ? 2
                    : 0
              ]?.secretTrait
            }
          />
        </section>
      </section>

      {/* Operational Workspace Launchers */}
      <section className="space-y-4">
        <SectionHeading
          eyebrow="Department Directory"
          title="Club Operations Workspaces"
          meta={`${executiveWorkspaces.length} Integrated Executive Suites`}
        />
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
          {executiveWorkspaces.map((op) => {
            const Icon = op.icon;
            return (
              <Link
                key={op.to}
                to={op.to}
                className="group flex items-center gap-3 rounded-lg border border-[#1d3345] bg-[#07111c] p-3 transition-colors hover:border-emerald-400/50 hover:bg-[#0b1625]"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#1a2c40] bg-[#050c15]">
                  <Icon size={17} className={op.color} />
                </div>
                <div className="min-w-0">
                  <p className="gx-display truncate text-xs font-bold uppercase text-white group-hover:text-emerald-300">
                    {op.label}
                  </p>
                  <p className="truncate text-[10px] text-slate-400">{op.sub}</p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* World Club Discovery & Challenges */}
      {Array.isArray(worldClubs) && worldClubs.length > 0 && (
        <section
          className="space-y-4 rounded-xl border border-[#1d3345] bg-[#07111c] p-4 sm:p-5"
          data-testid="today-platform-clubs-panel"
        >
          <SectionHeading
            eyebrow="GTEX Football Universe · Inspect Profiles, Squads & Issue Challenges"
            title={`Platform Clubs & Rivals (${worldClubs.length})`}
          />
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            {worldClubs.map((c: any) => {
              const cid = c.club_id || c.id;
              const slug = c.slug || cid;
              const isOwn =
                cid === activeClubProfile.club_id ||
                (data.clubs || []).some((owned: any) => owned.club_id === cid);
              return (
                <div
                  key={cid}
                  data-testid={`today-platform-club-${cid}`}
                  className="flex flex-col justify-between rounded-lg border border-[#1a2c40] bg-[#050c15] p-4 transition-colors hover:border-emerald-400/50"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        to={`/club/${encodeURIComponent(slug)}`}
                        className="group flex min-w-0 items-center gap-2.5"
                      >
                        <span
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/15 text-xs font-black text-white"
                          style={{ background: c.primary_color || "#0F766E" }}
                        >
                          {String(c.short_name || c.club_name || "FC")
                            .slice(0, 3)
                            .toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-bold text-white group-hover:text-emerald-300 group-hover:underline">
                            {c.club_name}
                          </p>
                          <p className="truncate text-[11px] text-slate-400">
                            {c.country || c.country_code || "Global"} ·{" "}
                            {c.division_name || "Foundation"}
                          </p>
                        </div>
                      </Link>
                      {isOwn ? (
                        <Chip tone="emerald">Your Club</Chip>
                      ) : (
                        <Chip tone="cyan">Rival Club</Chip>
                      )}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums text-slate-300">
                      <span>
                        Prestige: <b className="text-emerald-300">{c.prestige ?? "—"}</b>
                      </span>
                      {c.squad_count != null && (
                        <span>
                          Squad: <b className="text-white">{c.squad_count} players</b>
                        </span>
                      )}
                      <span>
                        Trophies: <b className="text-[#d4a24c]">{c.trophies ?? 0}</b>
                      </span>
                    </div>
                    {c.owner_name && (
                      <p className="mt-1.5 text-[11px] text-slate-400">
                        Owner: <span className="text-slate-200">{c.owner_name}</span>
                      </p>
                    )}
                  </div>
                  <div className="mt-4 flex flex-wrap gap-1.5 border-t border-[#162638] pt-3">
                    <Link
                      to={`/club/${encodeURIComponent(slug)}`}
                      className="gx-btn gx-btn-secondary flex-1 py-1.5 text-center text-[11px]"
                    >
                      View Profile & Squad
                    </Link>
                    {!isOwn && (
                      <>
                        <button
                          type="button"
                          disabled={challengingClubId === cid}
                          onClick={async () => {
                            setChallengingClubId(cid);
                            try {
                              const created = await api.post(
                                `/clubs/${activeClubProfile.club_id}/challenges`,
                                {
                                  title: `Challenge ${c.club_name || "club"}`.slice(0, 160),
                                  message: `${activeClubProfile.club_name || "Our club"} wants a match against ${c.club_name || "your club"}.`,
                                  target_club_id: cid,
                                  visibility: "private",
                                  stakes_text: "Friendly",
                                },
                              );
                              const challengeId =
                                created.data?.challenge?.id || created.data?.card?.challenge_id;
                              if (challengeId) {
                                await api.post(`/challenges/${challengeId}/publish`);
                              }
                              toast.success(`Match challenge sent to ${c.club_name}!`);
                            } catch (err) {
                              toast.error(errMsg(err));
                            } finally {
                              setChallengingClubId(null);
                            }
                          }}
                          className="gx-btn gx-btn-primary px-2.5 py-1.5 text-[11px]"
                        >
                          {challengingClubId === cid ? "Sending…" : "Challenge Match"}
                        </button>
                        <Link
                          to={`/app/competitions?invite_club_id=${encodeURIComponent(cid)}&invite_club_name=${encodeURIComponent(c.club_name || "Rival Club")}`}
                          className="gx-btn gx-btn-secondary px-2.5 py-1.5 text-[11px]"
                        >
                          Invite to Cup
                        </Link>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Convene Press Conference Modal */}
      {pressConferenceOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          data-testid="press-conference-modal"
        >
          <div className="w-full max-w-md space-y-4 rounded-xl border border-[#1d3345] bg-[#07111c] p-5 sm:p-6">
            <div className="flex items-center justify-between border-b border-[#162638] pb-3">
              <div className="flex items-center gap-2">
                <Radio className="text-sky-400" size={18} />
                <h3 className="gx-display text-lg font-black uppercase text-white">
                  Convene Press Conference
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close press conference modal"
                onClick={() => setPressConferenceOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-[#0b1625] hover:text-white"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleHoldPressConference} className="space-y-4">
              <p className="text-xs leading-relaxed text-slate-300">
                Address continental sports media and supporters. Your tone shapes squad pressure,
                fan expectations, and manager authority.
              </p>
              <div>
                <label className="gx-label">Conference Posture & Tone</label>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  {(["assertive", "ambitious", "calm", "defiant"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setPressTone(t)}
                      className={`rounded-lg border px-3 py-2 text-xs font-bold uppercase transition-colors ${
                        pressTone === t
                          ? "border-sky-400 bg-sky-950/60 text-sky-200"
                          : "border-[#1d3345] bg-[#050c15] text-slate-400 hover:text-white"
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="gx-label">Media Statement</label>
                <textarea
                  rows={3}
                  value={pressStatement}
                  onChange={(e) => setPressStatement(e.target.value)}
                  className="gx-input mt-1 w-full resize-none text-xs"
                  placeholder="Address the sports press..."
                  required
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPressConferenceOpen(false)}
                  className="gx-btn gx-btn-secondary flex-1 text-xs"
                  disabled={submittingPress}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="gx-btn gx-btn-primary flex-1 text-xs"
                  disabled={submittingPress}
                >
                  {submittingPress ? "Broadcasting…" : "Broadcast Statement"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pledge Win Bonus Modal */}
      {winBonusOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          data-testid="win-bonus-modal"
        >
          <div className="w-full max-w-md space-y-4 rounded-xl border border-[#d4a24c]/35 bg-[#07111c] p-5 sm:p-6">
            <div className="flex items-center justify-between border-b border-[#162638] pb-3">
              <div className="flex items-center gap-2">
                <Flame className="text-[#d4a24c]" size={18} />
                <h3 className="gx-display text-lg font-black uppercase text-white">
                  Pledge Match Win Bonus
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close win bonus modal"
                onClick={() => setWinBonusOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-[#0b1625] hover:text-white"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handlePledgeWinBonus} className="space-y-4">
              <p className="text-xs leading-relaxed text-slate-300">
                Pledging a matchday victory bonus motivates the squad, elevates morale (+8 to +15),
                and sharpens coach tactical commitment for the next fixture.
              </p>
              <div>
                <label className="gx-label">Bonus Amount (GTX)</label>
                <input
                  type="number"
                  min="1000"
                  step="500"
                  value={winBonusAmount}
                  onChange={(e) => setWinBonusAmount(e.target.value)}
                  className="gx-input mt-1 w-full tabular-nums"
                  required
                />
              </div>
              <div>
                <label className="gx-label">Locker Room Note / Owner Speech</label>
                <input
                  type="text"
                  value={winBonusNote}
                  onChange={(e) => setWinBonusNote(e.target.value)}
                  className="gx-input mt-1 w-full"
                  placeholder="Victory incentive statement..."
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setWinBonusOpen(false)}
                  className="gx-btn gx-btn-secondary flex-1 text-xs"
                  disabled={pledgingBonus}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="gx-btn gx-btn-primary flex-1 text-xs"
                  disabled={pledgingBonus}
                >
                  {pledgingBonus ? "Pledging…" : "Confirm Win Bonus"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
export default ControlCenter;
