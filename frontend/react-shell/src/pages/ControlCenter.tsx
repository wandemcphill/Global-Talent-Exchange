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
import { displayFiledNumber, filedAmount, firstFiledNumber } from "@/lib/filedMetric";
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
import { placeFirstTeamOnPitch } from "@/components/gtex/ApexWidgets";

function SectionHeading({
  eyebrow,
  title,
  meta,
  action,
}: {
  eyebrow?: string;
  title: string;
  meta?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[#1E3250] pb-2.5">
      <div className="min-w-0 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h2 className="gx-display text-xl font-black uppercase tracking-tight text-[#F2F5FA] sm:text-2xl">
          {title}
        </h2>
        {eyebrow && <span className="text-xs font-medium text-[#9BAAC2]">{eyebrow}</span>}
      </div>
      {(meta || action) && (
        <div className="flex flex-wrap items-center gap-3">
          {meta && <span className="gx-mono text-[11px] text-[#6B7E9B]">{meta}</span>}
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
  const walletGtx = filedAmount(finance?.wallet?.gtex_total);
  const walletFan = filedAmount(finance?.wallet?.fan_total);
  const available = currency === "FAN" ? walletFan : walletGtx;
  const clubBalance = filedAmount(
    currency === "FAN" ? club?.economy?.gifts_fan_coin : club?.economy?.cash_gtex,
  );
  const move = async () => {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Enter how much to move into the club.");
      return;
    }
    if (available == null) {
      toast.error("Your personal wallet balance is not loaded. Nothing was moved.");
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
      className="rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-4"
      data-testid="club-treasury-move"
    >
      <div className="flex items-start justify-between gap-3 border-b border-[#1E3250] pb-3">
        <div className="min-w-0">
          <h3 className="gx-display text-base font-black uppercase tracking-wide text-[#F2F5FA]">
            Capital Injection
          </h3>
          <p className="mt-0.5 text-xs text-[#9BAAC2]">
            Transfer from personal wallet into club treasury
          </p>
        </div>
        <div className="shrink-0 rounded-[8px] border border-[#1E3250] bg-[#050B14] px-2.5 py-1.5 text-right">
          <p className="text-[10px] font-semibold text-[#9BAAC2]">Club Balance</p>
          <p className="gx-mono text-sm font-bold tabular-nums text-[#F2F5FA]">
            {clubBalance == null ? "Not filed" : fmt(clubBalance)}{" "}
            <span className={currency === "FAN" ? "text-[11px] text-[#E8C766]" : "text-[11px] text-[#22C58B]"}>
              {currency === "FAN" ? "FAN" : "GTX"}
            </span>
          </p>
        </div>
      </div>

      <div className="mt-3 space-y-3">
        <div className="inline-flex w-full rounded-[8px] border border-[#1E3250] bg-[#050B14] p-1">
          {(["GTEX", "FAN"] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setCurrency(item)}
              className={`flex-1 rounded-[6px] px-3 py-1 text-xs font-bold transition-colors ${
                currency === item
                  ? item === "FAN"
                    ? "bg-[#E8C766] text-[#08111E]"
                    : "bg-[#22C58B] text-[#08111E]"
                  : "text-[#9BAAC2] hover:text-[#F2F5FA]"
              }`}
            >
              {item === "FAN" ? "Fan Coin" : "GTEX Coin"}
            </button>
          ))}
        </div>

        <label className="block text-xs text-[#9BAAC2]">
          <span className="gx-mono text-[11px] tabular-nums">
            Personal wallet available:{" "}
            <b className="text-[#F2F5FA]">{available == null ? "Not filed" : fmt(available)}</b>
          </span>
          <input
            className="gx-input mt-1 block w-full tabular-nums"
            type="number"
            min={1}
            step="0.01"
            placeholder="Amount to inject"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            data-testid="club-treasury-amount"
          />
        </label>

        <Btn
          disabled={busy || available == null}
          onClick={move}
          className="w-full justify-center"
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
  void placeFirstTeamOnPitch(activePitchPlayers, activeFormation);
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
      className="mx-auto max-w-[1440px] space-y-6 overflow-x-hidden"
      data-testid="control-center-screen"
    >
      <LegendInventoryReel context="owner" />

      {/* ===================================================================== */}
      {/* FULL-WIDTH CLUB CHARTER BAND (Executive Ownership Posture)            */}
      {/* ===================================================================== */}
      <section className="overflow-hidden rounded-[10px] border border-[#1E3250] bg-[#0F1C30]">
        <div className="flex flex-col gap-5 p-4 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-4 sm:gap-5">
            <Link
              to={
                activeClubProfile.club_id
                  ? `/app/clubs/${activeClubProfile.club_id}/studio`
                  : "/app/club/studio"
              }
              data-testid="club-home-jersey"
              className="relative flex h-20 w-16 shrink-0 items-end justify-center rounded-[8px] border border-[#1E3250] bg-[#050B14] p-1.5 transition-colors hover:border-[#D4AF37]/60 sm:h-24 sm:w-20"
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
                        homeKit?.secondary_color || activeClubProfile.secondary_color || "#0F1C30",
                    }}
                  />
                  <span
                    className="flex h-14 w-12 items-start justify-center rounded-b-md border border-white/15 pt-2.5 text-[10px] font-black sm:h-[4.25rem] sm:w-14 sm:text-[11px]"
                    style={{
                      background:
                        homeKit?.primary_color || activeClubProfile.primary_color || "#22C58B",
                      color:
                        homeKit?.accent_color || activeClubProfile.secondary_color || "#08111E",
                      boxShadow: `inset 0 -14px 0 ${homeKit?.shorts_color || homeKit?.secondary_color || "#08111E"}`,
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
                <Chip tone="emerald">{activeClubProfile.stage || "Active Charter"}</Chip>
                <span className="gx-mono text-[11px] tabular-nums text-[#6B7E9B]">
                  ID: {activeClubProfile.club_id?.slice(0, 8)}
                </span>
                {unifiedPrestige != null && (
                  <Chip tone="gold">PRESTIGE {unifiedPrestige}/100</Chip>
                )}
              </div>
              <h1 className="gx-display truncate text-3xl font-black uppercase leading-none tracking-tight text-[#F2F5FA] sm:text-4xl lg:text-5xl">
                {activeClubProfile.club_name || "Football Club HQ"}
              </h1>
              <p className="text-xs leading-5 text-[#9BAAC2] sm:text-sm">
                <span className="font-semibold text-[#D4AF37]">
                  {activeClubProfile.division_name || "Foundation"}
                </span>{" "}
                · {activeClubProfile.competition?.name || "Open for free competition entry"} ·
                Head Coach:{" "}
                <b className="text-[#F2F5FA]">{staffMap.first_team_manager?.name || "Vacant"}</b>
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
              <BookOpen size={14} className="text-[#D4AF37]" />
              <span>Public Club Profile</span>
              <ExternalLink size={12} className="text-[#9BAAC2]" />
            </Link>
            <Link
              to="/app/trophies"
              className="gx-btn gx-btn-secondary flex items-center gap-1.5 text-xs"
              data-testid="trophy-dynasty-shortcut-btn"
            >
              <Trophy size={14} className="text-[#D4AF37]" />
              <span>Honors & Dynasty</span>
            </Link>
            <Link
              to="/app/transfer-hub"
              className="gx-btn gx-btn-primary flex items-center gap-1.5 text-xs"
              data-testid="transfer-hub-shortcut-btn"
            >
              <Compass size={14} />
              <span>Transfer Hub</span>
            </Link>
          </div>
        </div>

        {/* 1px-Divided Valuation & Dual-Currency Liquidity Ledger Strip */}
        <div className="grid grid-cols-1 divide-y divide-[#1E3250] border-t border-[#1E3250] bg-[#050B14] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          <div className="p-4 sm:border-b sm:border-r sm:border-[#1E3250] lg:border-b-0 lg:border-r-0">
            <p className="text-[11px] font-medium text-[#9BAAC2]">Your Personal GTEX Coin</p>
            <p
              className="gx-mono mt-1 text-xl font-black tabular-nums text-[#F2F5FA] sm:text-2xl"
              data-testid="home-personal-gtex"
            >
              {fmt(wallet.gtex_total)} <span className="text-xs font-bold text-[#22C58B]">GTX</span>
            </p>
            <p className="mt-1 text-[11px] text-[#6B7E9B]">
              Withdrawable:{" "}
              <b className="gx-mono tabular-nums text-[#22C58B]">
                {fmt(wallet.withdrawable ?? wallet.gtex_earned)}
              </b>
            </p>
          </div>

          <div className="p-4 sm:border-b sm:border-[#1E3250] lg:border-b-0">
            <p className="text-[11px] font-medium text-[#9BAAC2]">Club Cash & Fan Reserve</p>
            <p className="gx-mono mt-1 text-xl font-black tabular-nums text-[#22C58B] sm:text-2xl">
              {firstFiledNumber(clubDetail?.economy?.cash_gtex, data.economy?.club_cash_total)}{" "}
              <span className="text-xs font-bold">GTX</span>
            </p>
            <p className="mt-1 text-[11px] text-[#6B7E9B]">
              Personal Fan Coin:{" "}
              <b className="gx-mono tabular-nums text-[#E8C766]">{fmt(wallet.fan_total)} FAN</b>
            </p>
          </div>

          <div className="p-4 sm:border-r sm:border-[#1E3250] lg:border-r-0">
            <p className="text-[11px] font-medium text-[#9BAAC2]">Club Valuation</p>
            <p className="gx-mono mt-1 text-xl font-black tabular-nums text-[#F2F5FA] sm:text-2xl">
              {activeClubProfile.value != null ? fmt(activeClubProfile.value) : "Not valued"}{" "}
              <span className="text-xs font-bold text-[#D4AF37]">GTX</span>
            </p>
            <p className="mt-1 text-[11px] text-[#6B7E9B]">
              Trend:{" "}
              <b className="gx-mono tabular-nums text-[#22C58B]">
                +{activeClubProfile.value_trend ?? "0.0"}%
              </b>
            </p>
          </div>

          <div className="p-4">
            <p className="text-[11px] font-medium text-[#9BAAC2]">Broadcast & TV Rights</p>
            <p className="gx-mono mt-1 text-xl font-black tabular-nums text-[#4E8DF5] sm:text-2xl">
              {tvRevenue ? `${fmt(tvRevenue)} GTX` : "No fee recorded"}
            </p>
            <p className="mt-1 text-[11px] text-[#6B7E9B]">Continental Matchday Allocation</p>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* ASYMMETRIC 2-COLUMN BOARDROOM: PRIMARY OPS (8) + ACTION RAIL (4)      */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        {/* PRIMARY COLUMN: Briefing, 3D Operations, Leadership & Commercials */}
        <div className="min-w-0 space-y-6 xl:col-span-8">
          <OwnerBriefingPanel
            clubId={activeClubProfile.club_id}
            initialData={data.daily_briefing}
            onSelectDestination={(destKey) => setSelectedOpsDestination(destKey)}
            onDecisionExecuted={refresh}
          />

          <ClubOperationsCentre3D
            clubId={activeClubProfile.club_id}
            selectedDestinationKey={selectedOpsDestination}
            onSelectDestinationKey={(destKey) => setSelectedOpsDestination(destKey)}
            onHubUpdated={refresh}
          />

          {/* Executive Boardroom Triumvirate & Institutional Pulse */}
          <section className="space-y-4">
            <SectionHeading
              title="Leadership Triumvirate & Institutional Pulse"
              eyebrow="Appointed executives reporting to ownership"
            />

            <div
              className="grid grid-cols-1 divide-y divide-[#1E3250] overflow-hidden rounded-[10px] border border-[#1E3250] bg-[#0F1C30] md:grid-cols-3 md:divide-x md:divide-y-0"
              data-testid="executive-triumvirate-strip"
            >
              {executives.map((exec) => (
                <Link
                  key={exec.roleKey}
                  to={exec.to}
                  className="group flex flex-col justify-between space-y-3 p-4 transition-colors hover:bg-[#162742]"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`text-[11px] font-semibold ${exec.accent}`}>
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
                          className="h-10 w-10 shrink-0 rounded-full border border-[#2E4A73] object-cover"
                        />
                      ) : null}
                      <div className="min-w-0 flex-1">
                        <h3 className="gx-display truncate text-lg font-bold uppercase text-[#F2F5FA] group-hover:text-[#D4AF37]">
                          {exec.name}
                        </h3>
                        {exec.secretTrait ? (
                          <span className="mt-0.5 inline-block rounded border border-[#D4AF37]/30 bg-[#D4AF37]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#E8C766]">
                            {exec.secretTrait}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <p className="line-clamp-2 text-xs leading-5 text-[#9BAAC2]">
                      <b className="text-[#F2F5FA]">Agenda:</b> {exec.agenda}
                    </p>
                  </div>
                  {exec.roleKey === "first_team_manager" && clubDetail?.tactics?.formation ? (
                    <p
                      className="border-t border-[#1E3250] pt-2 gx-mono text-[11px] tabular-nums text-[#22C58B]"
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
              className="grid grid-cols-1 divide-y divide-[#1E3250] overflow-hidden rounded-[10px] border border-[#1E3250] bg-[#0F1C30] md:grid-cols-3 md:divide-x md:divide-y-0"
              data-testid="institutional-pulse-strip"
            >
              <Link
                to="/app/story"
                data-testid="control-center-supporters-card"
                className="group space-y-2 p-4 transition-colors hover:bg-[#162742]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#22C58B]">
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
                        ? "No sentiment"
                        : `Sentiment ${clubDetail.supporters_summary.overall_sentiment}/100`}
                    </span>
                  </Chip>
                </div>
                <h3 className="gx-display text-base font-bold uppercase text-[#F2F5FA] group-hover:text-[#D4AF37]">
                  {clubDetail?.supporters_summary?.identity_archetype
                    ? label(clubDetail.supporters_summary.identity_archetype)
                    : "No supporter profile yet"}
                </h3>
                <p className="text-xs text-[#9BAAC2]">
                  Protest:{" "}
                  <b className="text-[#F2F5FA]">
                    {label(clubDetail?.supporters_summary?.protest_stage || "none")}
                  </b>{" "}
                  · Gate:{" "}
                  <b className="gx-mono tabular-nums text-[#22C58B]">
                    {(clubDetail?.supporters_summary?.attendance_modifier_pct ?? 0) >= 0 ? "+" : ""}
                    {clubDetail?.supporters_summary?.attendance_modifier_pct ?? 0}%
                  </b>
                </p>
              </Link>

              <Link
                to="/app/newsroom"
                data-testid="control-center-media-card"
                className="group space-y-2 p-4 transition-colors hover:bg-[#162742]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#4E8DF5]">Media Scrutiny</span>
                  <Chip tone="blue">
                    <span className="tabular-nums">
                      {clubDetail?.media_standing?.public_reputation_score == null
                        ? "No standing"
                        : `Rep ${clubDetail.media_standing.public_reputation_score}`}
                    </span>
                  </Chip>
                </div>
                <h3 className="gx-display text-base font-bold uppercase text-[#F2F5FA] group-hover:text-[#4E8DF5]">
                  {clubDetail?.media_standing?.reputation_tier || "No media standing yet"}
                </h3>
                <p className="text-xs text-[#9BAAC2]">
                  Pressure:{" "}
                  <b className="gx-mono tabular-nums text-[#E8C766]">
                    {clubDetail?.media_standing?.leadership_pressure_index == null
                      ? "not filed"
                      : `${clubDetail.media_standing.leadership_pressure_index}/100`}
                  </b>{" "}
                  · Commercial:{" "}
                  <b className="gx-mono tabular-nums text-[#22C58B]">
                    {clubDetail?.media_standing?.commercial_attractiveness_index == null
                      ? "not filed"
                      : `${clubDetail.media_standing.commercial_attractiveness_index}/100`}
                  </b>
                </p>
              </Link>

              <Link
                to="/app/story"
                data-testid="control-center-history-card"
                className="group space-y-2 p-4 transition-colors hover:bg-[#162742]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#D4AF37]">
                    Institutional Archive
                  </span>
                  <Chip tone="gold">Ledger</Chip>
                </div>
                <h3 className="gx-display text-base font-bold uppercase text-[#F2F5FA] group-hover:text-[#D4AF37]">
                  Club History, Tenures & Records
                </h3>
                <p className="text-xs text-[#9BAAC2]">
                  Rep:{" "}
                  <b className="gx-mono tabular-nums text-[#D4AF37]">
                    {unifiedPrestige ?? "not filed"}
                    {unifiedPrestige != null ? "/100" : ""}
                  </b>{" "}
                  · Chains:{" "}
                  <b className="gx-mono tabular-nums text-[#F2F5FA]">
                    {(institutionalPulse?.unified_timeline || []).length}
                  </b>
                  {(institutionalPulse?.staff_and_governance?.supporter_driven_agenda || []).length >
                    0 && (
                    <span className="font-semibold text-[#E5534B]">
                      {" "}
                      · {institutionalPulse.staff_and_governance.supporter_driven_agenda.length}{" "}
                      board alert
                    </span>
                  )}
                </p>
              </Link>
            </div>
          </section>

          {/* Ecosystem Revenue, Press Conference & Win Bonus Command */}
          <section
            className="overflow-hidden rounded-[10px] border border-[#1E3250] bg-[#0F1C30]"
            data-testid="ecosystem-revenue-card"
          >
            <div className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Coins className="shrink-0 text-[#D4AF37]" size={17} />
                  <h3 className="gx-display text-lg font-black uppercase text-[#F2F5FA] sm:text-xl">
                    Ecosystem Revenue & Win Bonus Command
                  </h3>
                </div>
                <p className="mt-1 text-xs text-[#9BAAC2]">
                  TV broadcast allocation, competition grants, prize recycling, and squad win bonus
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
                  <Radio size={14} className="text-[#4E8DF5]" />
                  <span>Convene Press Conference</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWinBonusOpen(true)}
                  className="gx-btn gx-btn-primary flex items-center gap-2 text-xs"
                  data-testid="pledge-win-bonus-btn"
                >
                  <Flame size={14} className="text-[#08111E]" />
                  <span>Pledge Win Bonus</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 divide-y divide-[#1E3250] border-t border-[#1E3250] bg-[#050B14] lg:grid-cols-4 lg:divide-x lg:divide-y-0">
              <div className="border-r border-[#1E3250] p-4 lg:border-r-0">
                <p className="text-[11px] font-medium text-[#9BAAC2]">TV Broadcast Rights</p>
                <p className="gx-mono mt-1 text-lg font-black tabular-nums text-[#4E8DF5]">
                  {displayFiledNumber(waterfall.club_tv_revenue_gtex)} <span className="text-xs">GTX</span>
                </p>
                <p className="mt-0.5 text-[10px] text-[#6B7E9B]">Continental pool share</p>
              </div>
              <div className="p-4">
                <p className="text-[11px] font-medium text-[#9BAAC2]">Competition Grants</p>
                <p className="gx-mono mt-1 text-lg font-black tabular-nums text-[#22C58B]">
                  {displayFiledNumber(waterfall.club_competition_grants_gtex)}{" "}
                  <span className="text-xs">GTX</span>
                </p>
                <p className="mt-0.5 text-[10px] text-[#6B7E9B]">Participation stipend</p>
              </div>
              <div className="border-r border-[#1E3250] p-4 lg:border-r-0">
                <p className="text-[11px] font-medium text-[#9BAAC2]">Prize Winnings</p>
                <p className="gx-mono mt-1 text-lg font-black tabular-nums text-[#E8C766]">
                  {displayFiledNumber(waterfall.club_prize_winnings_gtex)}{" "}
                  <span className="text-xs">GTX</span>
                </p>
                <p className="mt-0.5 text-[10px] text-[#6B7E9B]">Matchday performance</p>
              </div>
              <div className="p-4">
                <p className="text-[11px] font-medium text-[#9BAAC2]">Matchday Gate & Misc</p>
                <p className="gx-mono mt-1 text-lg font-black tabular-nums text-[#F2F5FA]">
                  {displayFiledNumber(waterfall.club_matchday_revenue_gtex)}{" "}
                  <span className="text-xs">GTX</span>
                </p>
                <p className="mt-0.5 text-[10px] text-[#6B7E9B]">Turnstile & concessions</p>
              </div>
            </div>

            <div className="flex flex-col justify-between gap-2 border-t border-[#1E3250] bg-[#0F1C30] px-4 py-3 text-xs text-[#9BAAC2] sm:flex-row sm:items-center sm:px-5">
              <div className="flex items-center gap-2">
                <Sparkles size={14} className="shrink-0 text-[#D4AF37]" />
                <span>
                  Recorded club receipts. Pool balances are the amounts on the platform accounts.
                </span>
              </div>
              <Link
                to="/app/jackpot"
                className="shrink-0 gx-mono text-[11px] font-bold uppercase text-[#D4AF37] hover:text-[#E8C766]"
              >
                View Jackpot Pool →
              </Link>
            </div>
          </section>

          {/* Official Club Presentation */}
          <section
            className="space-y-4 rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-4 sm:p-5"
            data-testid="executive-3d-suite"
          >
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h3 className="gx-display text-xl font-black uppercase text-[#F2F5FA]">
                  Club Presentation
                </h3>
                <p className="text-xs text-[#9BAAC2]">Official ownership & press scenes</p>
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
                    className={`rounded-[6px] px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      active3DScene === tab.id
                        ? "bg-[#D4AF37] text-[#08111E]"
                        : "border border-[#1E3250] bg-[#050B14] text-[#9BAAC2] hover:border-[#2E4A73] hover:text-[#F2F5FA]"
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
        </div>

        {/* COMPACT OWNERSHIP ACTION RAIL (4 cols): Clock, Fixture, Capital Injection, Governance Inbox */}
        <aside className="min-w-0 space-y-5 xl:col-span-4" aria-label="Ownership action rail">
          <WorldClockCard />

          {/* Next Fixture & Latest Result */}
          <section className="rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-4">
            <div className="flex items-center justify-between gap-2 border-b border-[#1E3250] pb-2.5">
              <div className="flex items-center gap-2">
                <Trophy size={15} className="text-[#D4AF37]" />
                <h3 className="gx-display text-base font-black uppercase tracking-wide text-[#F2F5FA]">
                  Matchday Rail
                </h3>
              </div>
              <Link
                to="/app/competitions"
                className="gx-mono text-[11px] font-bold uppercase text-[#D4AF37] hover:text-[#E8C766]"
              >
                Fixtures →
              </Link>
            </div>

            <div className="mt-3 space-y-3">
              <div className="rounded-[8px] border border-[#22C58B]/35 bg-[#050B14] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded border border-[#22C58B]/35 bg-[#22C58B]/10 px-2 py-0.5 gx-mono text-[10px] font-bold uppercase text-[#22C58B]">
                    <Radio size={10} /> NEXT FIXTURE
                  </span>
                  {upcomingFixture?.round && (
                    <span className="gx-mono text-[10px] tabular-nums text-[#9BAAC2]">
                      Round {upcomingFixture.round}
                    </span>
                  )}
                </div>
                {upcomingFixture ? (
                  <div className="space-y-0.5">
                    <p className="text-sm font-bold uppercase text-[#F2F5FA]">
                      {upcomingFixture.home_name || activeClubProfile.club_name}
                    </p>
                    <p className="gx-mono text-[11px] font-bold uppercase text-[#D4AF37]">vs</p>
                    <p className="text-sm font-bold uppercase text-[#F2F5FA]">
                      {upcomingFixture.away_name || "Opponent"}
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="text-xs font-semibold text-[#F2F5FA]">No fixture scheduled</p>
                    <p className="mt-0.5 text-[11px] text-[#9BAAC2]">
                      {activeClubProfile.division_name || "Foundation"} · free entry
                    </p>
                  </div>
                )}
                {filedXi.length > 0 ? (
                  <p className="text-[11px] leading-4 text-[#9BAAC2]" data-testid="console-filed-xi">
                    Filed eleven: {filedXi.map((player: any) => player.name).join(", ")}
                  </p>
                ) : (
                  <p className="text-[11px] text-[#6B7E9B]">No eleven filed yet.</p>
                )}
                <Link
                  to="/app/squad?sheet=academy"
                  className="block text-[11px] font-semibold text-[#22C58B] hover:underline"
                >
                  <span className="tabular-nums">{academyReady}</span> academy{" "}
                  {academyReady === 1 ? "player" : "players"} ready for promotion
                </Link>
                <Link
                  to={
                    upcomingFixture
                      ? `/app/competitions/${upcomingFixture.competition_id}`
                      : "/app/competitions"
                  }
                  className="gx-btn gx-btn-primary w-full text-center text-xs font-bold"
                  data-testid="console-enter-competition"
                >
                  {upcomingFixture ? "Match Briefing" : "Enter a competition"}
                </Link>
              </div>

              <div className="rounded-[8px] border border-[#1E3250] bg-[#050B14] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="gx-mono text-[10px] font-bold uppercase text-[#9BAAC2]">
                    LATEST RESULT
                  </span>
                  {recentResult?.round && (
                    <span className="gx-mono text-[10px] tabular-nums text-[#6B7E9B]">
                      Round {recentResult.round}
                    </span>
                  )}
                </div>
                {recentResult ? (
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 text-xs font-semibold text-[#F2F5FA]">
                      <p className="truncate">
                        {recentResult.home_name || activeClubProfile.club_name}
                      </p>
                      <p className="truncate text-[#9BAAC2]">
                        {recentResult.away_name || "Opponent"}
                      </p>
                    </div>
                    <p className="gx-mono shrink-0 text-xl font-black tabular-nums text-[#D4AF37]">
                      {recentResult.home_goals} - {recentResult.away_goals}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-[#6B7E9B]">Completed match reports appear here.</p>
                )}
                <Link
                  to={recentResult ? `/app/match/${recentResult.id}` : "/app/competitions"}
                  className="gx-btn gx-btn-secondary w-full py-1.5 text-center text-xs"
                >
                  Match Report & Highlights
                </Link>
              </div>
            </div>
          </section>

          {/* Capital Injection */}
          <ClubTreasuryMove clubId={activeClubProfile.club_id} onMoved={refresh} />

          {/* Governance Inbox */}
          <section className="rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-4">
            <div className="flex items-center justify-between gap-2 border-b border-[#1E3250] pb-2.5">
              <div className="flex items-center gap-2">
                <ShieldAlert size={15} className="text-[#D4AF37]" />
                <h3 className="gx-display text-base font-black uppercase tracking-wide text-[#F2F5FA]">
                  Governance Inbox
                </h3>
              </div>
              <Link
                to="/app/inbox"
                className="gx-mono text-[11px] font-bold uppercase tabular-nums text-[#D4AF37] hover:text-[#E8C766]"
              >
                Inbox ({pendingInbox.length}) →
              </Link>
            </div>
            <div className="mt-3 space-y-2.5">
              {pendingInbox.length === 0 ? (
                <div className="rounded-[8px] border border-dashed border-[#2E4A73] bg-[#050B14] p-5 text-center text-xs text-[#9BAAC2]">
                  <CheckCircle2 size={20} className="mx-auto mb-1.5 text-[#22C58B]" />
                  <p className="font-semibold text-[#F2F5FA]">All Boardroom Actions Resolved</p>
                  <p className="mt-0.5 text-[11px] text-[#6B7E9B]">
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

          {/* Owner Priority Quick Actions & Referral */}
          <section
            className="rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-4 space-y-3"
            data-testid="owner-start-strip"
          >
            <div>
              <h3 className="gx-display text-base font-black uppercase text-[#F2F5FA]">
                {squadReady ? "Owner Quick Actions" : "Club Readiness Checklist"}
              </h3>
              <p className="text-xs text-[#9BAAC2]">
                Competitions are free to enter. Sign players, challenge rivals, or open the lounge.
              </p>
            </div>
            <div className="space-y-2">
              <Link
                to="/app/transfer-hub"
                data-testid="owner-start-sign"
                className="block rounded-[8px] border border-[#1E3250] bg-[#050B14] px-3 py-2.5 transition-colors hover:border-[#22C58B]/60"
              >
                <p className="text-xs font-bold text-[#F2F5FA]">1. Sign players</p>
                <p className="mt-0.5 text-[11px] text-[#9BAAC2]">
                  {squadReady
                    ? `${activePitchPlayers.length} registered on the squad sheet.`
                    : "Recruit active players with your launch grant."}
                </p>
              </Link>
              <Link
                to="/app/competitions#find-clubs"
                data-testid="owner-start-match"
                className="block rounded-[8px] border border-[#1E3250] bg-[#050B14] px-3 py-2.5 transition-colors hover:border-[#D4AF37]/60"
              >
                <p className="text-xs font-bold text-[#F2F5FA]">2. Find a club and play</p>
                <p className="mt-0.5 text-[11px] text-[#9BAAC2]">
                  Send a fixture challenge or take an instant match.
                </p>
              </Link>
              <Link
                to="/app/community?tab=channels"
                data-testid="owner-start-chat"
                className="block rounded-[8px] border border-[#1E3250] bg-[#050B14] px-3 py-2.5 transition-colors hover:border-[#4E8DF5]/60"
              >
                <p className="text-xs font-bold text-[#F2F5FA]">3. General lounge</p>
                <p className="mt-0.5 text-[11px] text-[#9BAAC2]">
                  Coordinate fixtures with other club owners.
                </p>
              </Link>
            </div>
            <InviteStrip />
          </section>
        </aside>
      </div>

      {/* Operational Workspace Launchers */}
      <section className="space-y-3">
        <SectionHeading
          title="Club Operations Workspaces"
          eyebrow={`${executiveWorkspaces.length} integrated departments`}
        />
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
          {executiveWorkspaces.map((op) => {
            const Icon = op.icon;
            return (
              <Link
                key={op.to}
                to={op.to}
                className="group flex items-center gap-3 rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-3 transition-colors hover:border-[#D4AF37]/50 hover:bg-[#162742]"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-[#1E3250] bg-[#050B14]">
                  <Icon size={16} className={op.color} />
                </div>
                <div className="min-w-0">
                  <p className="gx-display truncate text-xs font-bold uppercase text-[#F2F5FA] group-hover:text-[#D4AF37]">
                    {op.label}
                  </p>
                  <p className="truncate text-[10px] text-[#9BAAC2]">{op.sub}</p>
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
