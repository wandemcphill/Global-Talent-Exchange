import React, { useEffect, useState } from "react";
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Award,
  BookOpen,
  Building2,
  CandlestickChart,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Flag,
  Flame,
  Gauge,
  Globe,
  Inbox,
  LogOut,
  Megaphone,
  MessagesSquare,
  Newspaper,
  Palette,
  Search,
  Share2,
  Shield,
  Shirt,
  ShoppingBag,
  Sparkles,
  Sprout,
  Swords,
  Trophy,
  User,
  Video,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { fmt, useActiveClub, useControlCenter } from "@/lib/owner";
import { nairaText, setMoneyRates, useMoneyRates } from "@/lib/money";
import { Loading } from "@/components/gtex/ui";
import { GlobalLiveTicker } from "@/components/gtex/GlobalLiveTicker";
import { CommandPaletteModal } from "@/components/gtex/ApexWidgets";
import { NotificationBell } from "@/components/gtex/NotificationBell";
import { GtexTraxTopBarControl } from "@/components/gtex/GtexTraxPlayer";
import { GtexSponsoredMusicCard } from "@/lib/audio";
import { formatWorldDate, formatWorldTime, useWorldClock } from "@/lib/worldClock";
import { useSkin } from "@/lib/skin-engine";

interface NavEntry {
  to: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  id: string;
  category: string;
  end?: boolean;
  requiresClub?: boolean;
}

const NAV: NavEntry[] = [
  // 1. Club HQ
  { to: "/app", label: "Control Center", icon: Gauge, end: true, id: "home", category: "Club HQ" },
  { to: "/app/clubs", label: "My Clubs", icon: Building2, id: "clubs", category: "Club HQ" },
  { to: "/app/showroom", label: "Showroom", icon: Sparkles, id: "showroom", category: "Club HQ" },
  { to: "/app/campus", label: "Campus", icon: Compass, id: "campus", category: "Club HQ" },
  {
    to: "/app/governance",
    label: "Authority",
    icon: Shield,
    id: "governance",
    category: "Club HQ",
    requiresClub: true,
  },
  {
    to: "/app/story",
    label: "Story & Trophies",
    icon: BookOpen,
    id: "story",
    category: "Club HQ",
    requiresClub: true,
  },

  // 2. Squad & Market
  {
    to: "/app/squad",
    label: "Club Roster",
    icon: Shirt,
    id: "squad",
    category: "Squad & Market",
    requiresClub: true,
  },
  {
    to: "/app/lineup",
    label: "Matchday Lineup",
    icon: Swords,
    id: "lineup",
    category: "Squad & Market",
    requiresClub: true,
  },
  {
    to: "/app/staff-market",
    label: "Staff",
    icon: User,
    id: "staff-market",
    category: "Squad & Market",
    requiresClub: true,
  },
  {
    to: "/app/academy",
    label: "Academy",
    icon: Sprout,
    id: "academy",
    category: "Squad & Market",
    requiresClub: true,
  },
  { to: "/app/market", label: "Market", icon: ShoppingBag, id: "market", category: "Squad & Market" },
  {
    to: "/app/transfer-hub",
    label: "Transfer Hub",
    icon: Compass,
    id: "transfers",
    category: "Squad & Market",
  },

  // 3. Competitions & World
  {
    to: "/app/competitions#play-a-match",
    label: "Competitions",
    icon: Trophy,
    id: "competitions",
    category: "Competitions & World",
  },
  {
    to: "/app/national",
    label: "National Teams",
    icon: Flag,
    id: "national",
    category: "Competitions & World",
  },
  {
    to: "/app/regen-world",
    label: "Regen World",
    icon: Globe,
    id: "regen-world",
    category: "Competitions & World",
  },
  {
    to: "/app/awards",
    label: "Awards",
    icon: Award,
    id: "awards",
    category: "Competitions & World",
  },

  // 4. Treasury & Exchange
  {
    to: "/app/finance",
    label: "Finance",
    icon: Wallet,
    id: "finance",
    category: "Treasury & Exchange",
  },
  {
    to: "/app/coin-traders",
    label: "Coin Traders",
    icon: CandlestickChart,
    id: "coin-traders",
    category: "Treasury & Exchange",
  },
  {
    to: "/app/jackpot",
    label: "Jackpot",
    icon: Flame,
    id: "jackpot",
    category: "Treasury & Exchange",
  },
  {
    to: "/app/referrals",
    label: "Referrals",
    icon: Share2,
    id: "referrals",
    category: "Treasury & Exchange",
  },

  // 5. Community & Studio
  { to: "/app/inbox", label: "Inbox", icon: Inbox, id: "inbox", category: "Community & Studio" },
  {
    to: "/app/community?tab=channels",
    label: "Community",
    icon: MessagesSquare,
    id: "community",
    category: "Community & Studio",
  },
  {
    to: "/app/newsroom",
    label: "Newsroom",
    icon: Newspaper,
    id: "newsroom",
    category: "Community & Studio",
  },
  {
    to: "/app/club/studio",
    label: "Crest & Kit",
    icon: Palette,
    id: "crest",
    category: "Community & Studio",
    requiresClub: true,
  },
  {
    to: "/app/settings/appearance",
    label: "Appearance",
    icon: Palette,
    id: "appearance-studio",
    category: "Community & Studio",
  },
  {
    to: "/app/creator-access",
    label: "Creator Studio",
    icon: Video,
    id: "creator-access",
    category: "Community & Studio",
  },
];

function NavItem({
  item,
  badge,
  compact,
}: {
  item: NavEntry;
  badge?: number;
  compact?: boolean;
}) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.end}
      title={item.label}
      data-testid={`nav-${item.id}`}
      className={({ isActive }) =>
        `group flex items-center ${compact ? "justify-center px-2" : "gap-2.5 px-3"} rounded-[8px] py-1.5 text-xs font-semibold transition-colors ${
          isActive
            ? "bg-[#162742] text-[#F2F5FA] border border-[#D4AF37]/45 shadow-[inset_3px_0_0_#D4AF37]"
            : "text-[#9BAAC2] hover:bg-[#162742]/60 hover:text-[#F2F5FA] border border-transparent"
        }`
      }
    >
      <Icon
        size={14}
        className="shrink-0 text-[#D4AF37]/85 group-hover:text-[#E8C766] transition-colors"
      />
      {!compact && <span className="truncate">{item.label}</span>}
      {badge != null && badge > 0 && !compact && (
        <span className="gx-mono ml-auto rounded bg-[#D4AF37] px-1.5 py-0.5 text-[10px] font-bold text-[#08111E]">
          {badge}
        </span>
      )}
    </NavLink>
  );
}

function ClubSwitcher() {
  const { clubs, active, select } = useActiveClub();
  if (!clubs.length) return null;
  return (
    <div className="flex items-center gap-2 min-w-0">
      {active && (
        <span
          className="gx-display hidden sm:flex size-7 shrink-0 items-center justify-center rounded-[8px] text-[10px] font-black border border-[#2E4A73]"
          style={{
            background: active.primary_color || "#D4AF37",
            color: active.secondary_color || "#08111E",
          }}
        >
          {(active.short_name || active.club_name).slice(0, 3).toUpperCase()}
        </span>
      )}
      <select
        data-testid="club-switcher"
        aria-label="Active club"
        className="gx-input max-w-[190px] py-1.5 text-xs border-[#1E3250] bg-[#050B14] font-semibold rounded-[8px] text-[#F2F5FA]"
        value={active?.club_id}
        onChange={(e) => select(e.target.value)}
      >
        {clubs.map((c) => (
          <option key={c.club_id} value={c.club_id}>
            {c.club_name}
          </option>
        ))}
      </select>
    </div>
  );
}

function GlobalWorldClockPill() {
  const { data: clock } = useWorldClock();
  if (!clock) return null;
  return (
    <div
      data-testid="global-world-clock-pill"
      className="hidden md:flex items-center gap-2 rounded-[8px] border border-[#1E3250] bg-[#050B14] px-2.5 py-1 text-[11px] font-medium text-[#9BAAC2]"
      title={`Authoritative GTEX World Clock · ${clock.isPaused ? "Paused" : "Running"}`}
    >
      <Clock size={12} className="text-[#D4AF37] shrink-0" />
      <span className="font-semibold text-[#E8C766]">
        {clock.currentSeasonLabel || `GTEX Year ${clock.gtexYearsRunning || 1}`}
      </span>
      <span className="text-[#2E4A73]">·</span>
      <span className="gx-mono text-[#F2F5FA]">{formatWorldDate(clock.worldDate)}</span>
      <span className="text-[#2E4A73]">·</span>
      <span className="gx-mono text-[#4E8DF5]">{formatWorldTime(clock.worldTime)}</span>
    </div>
  );
}

export default function AppShell() {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { data, isLoading, isError, refetch } = useControlCenter();
  const moneyRates = useMoneyRates();
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const economy = data?.economy;
    if (!economy) return;
    setMoneyRates({
      nairaPerGtex: Number(economy.naira_per_gtex),
      nairaPerFan: Number(economy.naira_per_fan),
      fanPerGtex: Number(economy.fan_coin_per_gtex),
    });
  }, [data]);

  const { active } = useActiveClub();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { sidebarMode } = useSkin();
  const isCompactSidebar = sidebarMode === "compact";

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (loading) return <Loading label="Entering GTEX workspace" />;
  if (!user) return <Navigate to="/login" replace />;

  const role = String(user.role || "").toLowerCase();
  const accountType = String(user.account_type || user.accountType || "user").toLowerCase();
  const isAdmin = ["admin", "super_admin"].includes(role);
  const isAdminRoute = pathname === "/app/admin" || pathname.startsWith("/app/admin/");
  const isAdvertiserAccount = role === "advertiser" || accountType === "advertiser";
  const isTraderAccount = accountType === "coin_trader";
  const isCreatorAccount = accountType === "creator";
  const isDedicatedAccount = isTraderAccount || isCreatorAccount || isAdvertiserAccount;

  if (isLoading && !isError && !(isAdmin && isAdminRoute)) {
    return <Loading label="Loading your clubs" />;
  }

  if (isAdvertiserAccount && !isAdmin) {
    return <Navigate to="/advertiser/dashboard" replace />;
  }

  const clubs: any[] = data?.clubs || [];
  const hasClubProfile = !isDedicatedAccount && clubs.length > 0;
  const hasActiveClub =
    !isDedicatedAccount && clubs.some((c: any) => ["competition", "active"].includes(c.stage));

  const traderAllowed = [
    "/app/coin-traders",
    "/app/finance",
    "/app/referrals",
    "/app/community",
    "/app/settings/appearance",
    "/app/appearance",
  ];
  const creatorAllowed = [
    "/app/creator-access",
    "/app/community",
    "/app/newsroom",
    "/app/transfer-hub",
    "/app/regen-world",
    "/app/awards",
    "/app/market",
    "/app/competitions",
    "/app/national",
    "/app/finance",
    "/app/referrals",
    "/app/settings/appearance",
    "/app/appearance",
  ];
  const routeIsAllowed = (allowed: string[]) =>
    allowed.some((route) => pathname === route || pathname.startsWith(`${route}/`));

  if (isTraderAccount && pathname !== "/app" && !routeIsAllowed(traderAllowed)) {
    return <Navigate to="/app/coin-traders" replace />;
  }
  if (isCreatorAccount && pathname !== "/app" && !routeIsAllowed(creatorAllowed)) {
    return <Navigate to="/app/creator-access" replace />;
  }
  if (isTraderAccount && pathname === "/app") {
    return <Navigate to="/app/coin-traders" replace />;
  }
  if (isCreatorAccount && pathname === "/app") {
    return <Navigate to="/app/creator-access" replace />;
  }

  // Club-independent pillars stay reachable via user account without owning a club
  const userLevelRoutes = [
    "/app/clubs",
    "/app/national",
    "/app/finance",
    "/app/referrals",
    "/app/market",
    "/app/transfer-hub",
    "/app/regen-world",
    "/app/awards",
    "/app/newsroom",
    "/app/community",
    "/app/competitions",
    "/app/jackpot",
    "/app/creator-access",
    "/app/coin-traders",
    "/app/inbox",
    "/app/settings/appearance",
    "/app/appearance",
  ];
  if (
    !isAdmin &&
    !isDedicatedAccount &&
    hasClubProfile &&
    !hasActiveClub &&
    !routeIsAllowed(userLevelRoutes)
  ) {
    return <Navigate to="/onboarding" replace />;
  }

  const normalNav = hasActiveClub || isError
    ? NAV
    : NAV.filter((item) => !item.requiresClub);

  const visibleNav = isTraderAccount
    ? NAV.filter((item) =>
        ["coin-traders", "finance", "referrals", "community", "appearance-studio"].includes(
          item.id,
        ),
      )
    : isCreatorAccount
      ? NAV.filter((item) =>
          [
            "creator-access",
            "community",
            "newsroom",
            "transfers",
            "regen-world",
            "awards",
            "market",
            "competitions",
            "national",
            "finance",
            "referrals",
            "appearance-studio",
          ].includes(item.id),
        )
      : normalNav;

  const mobilePriorityIds = [
    "home",
    "squad",
    "transfers",
    "competitions",
    "finance",
    "lineup",
    "market",
    "inbox",
    "community",
    "clubs",
    "campus",
    "showroom",
    "national",
    "newsroom",
    "referrals",
  ];
  const mobileNav = isDedicatedAccount
    ? visibleNav
    : [
        ...mobilePriorityIds
          .map((id) => visibleNav.find((n) => n.id === id))
          .filter((n): n is NavEntry => Boolean(n)),
        ...visibleNav.filter((n) => !mobilePriorityIds.includes(n.id)),
      ];

  const paletteNav = isDedicatedAccount ? visibleNav : NAV;
  const wallet = data?.economy?.wallet || {};
  const categories = Array.from(new Set(visibleNav.map((n) => n.category)));

  const toggleGroup = (cat: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#08111E] text-[#F2F5FA] antialiased">
      {/* Global Command Palette (Ctrl+K) */}
      <CommandPaletteModal
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        items={paletteNav}
        onNavigate={(to) => navigate(to)}
      />

      {/* Desktop Fixed Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 hidden ${
          isCompactSidebar ? "w-20" : "w-64"
        } flex-col border-r border-[#1E3250] bg-[#0F1C30] lg:flex transition-all duration-200`}
      >
        {/* Brand Header */}
        <div className="flex items-center justify-between border-b border-[#1E3250] px-4 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-[#D4AF37] font-display text-sm font-black text-[#08111E]">
              GX
            </span>
            {!isCompactSidebar && (
              <div className="min-w-0">
                <p className="gx-display text-xl font-black tracking-tight text-[#F2F5FA] leading-none">
                  GTEX
                </p>
                <p className="mt-0.5 truncate text-[10px] font-medium text-[#9BAAC2]">
                  Global Talent Exchange
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Grouped Navigation */}
        <nav
          className="gx-scroll flex-1 space-y-3 overflow-y-auto px-3 py-3"
          data-testid="primary-nav"
          aria-label="Primary navigation"
        >
          {categories.map((cat) => {
            const groupItems = visibleNav.filter((n) => n.category === cat);
            const isCollapsed = Boolean(collapsedGroups[cat]) && !isCompactSidebar;
            return (
              <div key={cat} className="space-y-0.5">
                {!isCompactSidebar && (
                  <button
                    type="button"
                    onClick={() => toggleGroup(cat)}
                    aria-expanded={!isCollapsed}
                    className="flex w-full items-center justify-between rounded px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#6B7E9B] transition-colors hover:text-[#9BAAC2]"
                  >
                    <span>{cat}</span>
                    {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  </button>
                )}
                {!isCollapsed &&
                  groupItems.map((n) => (
                    <NavItem
                      key={n.to}
                      item={n}
                      badge={n.id === "inbox" ? data?.inbox_open_count : 0}
                      compact={isCompactSidebar}
                    />
                  ))}
              </div>
            );
          })}

          {/* Role-Gated Administration Section */}
          {isAdmin && (
            <div className="space-y-0.5 border-t border-[#1E3250] pt-3">
              {!isCompactSidebar && (
                <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#D4AF37]">
                  Administration
                </p>
              )}
              <NavItem
                item={{
                  to: "/app/admin/advertising",
                  label: "Advertising Review",
                  icon: Megaphone,
                  id: "admin-advertising",
                  category: "Administration",
                }}
                compact={isCompactSidebar}
              />
              <NavItem
                item={{
                  to: "/app/admin/referrals",
                  label: "Referral & Affiliate",
                  icon: Share2,
                  id: "admin-referrals",
                  category: "Administration",
                }}
                compact={isCompactSidebar}
              />
              <NavItem
                item={{
                  to: "/app/admin",
                  label: "Admin Console",
                  icon: Shield,
                  id: "admin",
                  category: "Administration",
                }}
                compact={isCompactSidebar}
              />
            </div>
          )}
        </nav>

        {/* User Profile Bar */}
        <div className="border-t border-[#1E3250] bg-[#08111E] p-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex size-7 shrink-0 items-center justify-center rounded-[8px] border border-[#1E3250] bg-[#162742] text-[#D4AF37]">
              <User size={14} />
            </div>
            {!isCompactSidebar && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-[#F2F5FA]">
                  {user.display_name || user.username}
                </p>
                <p className="gx-mono truncate text-[10px] text-[#6B7E9B]">
                  {isTraderAccount
                    ? "Coin Trader"
                    : isCreatorAccount
                      ? "Creator Studio"
                      : hasActiveClub
                        ? data?.integrity?.score == null
                          ? "Club Owner"
                          : `Integrity ${data.integrity.score}/100`
                        : "Member Account"}
                </p>
              </div>
            )}
          </div>
          <button
            data-testid="sidebar-logout-button"
            onClick={() => {
              logout();
              navigate("/");
            }}
            className="mt-2.5 flex items-center gap-2 text-xs font-medium text-[#9BAAC2] transition-colors hover:text-[#F2F5FA]"
          >
            <LogOut size={13} /> {!isCompactSidebar && <span>Sign out</span>}
          </button>
        </div>
      </aside>

      {/* Main Viewport */}
      <div
        className={
          isCompactSidebar
            ? "min-w-0 lg:pl-20 transition-all duration-200"
            : "min-w-0 lg:pl-64 transition-all duration-200"
        }
      >
        {/* Executive Top Control Bar */}
        <header className="sticky top-0 z-20 flex flex-wrap items-center gap-2.5 border-b border-[#1E3250] bg-[#0F1C30]/95 px-3 py-2.5 backdrop-blur-md sm:px-6">
          <p className="gx-display text-lg font-black text-[#F2F5FA] lg:hidden">GTEX</p>
          {isError && !data && (
            <button
              type="button"
              data-testid="app-shell-control-center-retry"
              onClick={() => refetch()}
              className="rounded-[8px] border border-[#EFA83B]/40 bg-[#EFA83B]/10 px-3 py-1.5 text-xs font-semibold text-[#EFA83B] hover:border-[#EFA83B] hover:text-white"
              title="Retry loading your club and account data"
            >
              Workspace data unavailable · Retry
            </button>
          )}
          {!isDedicatedAccount && <ClubSwitcher />}
          <GlobalWorldClockPill />

          {/* Invite & Appearance Shortcuts */}
          <NavLink
            to="/app/referrals"
            data-testid="topbar-invite-link"
            className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#D4AF37]/35 bg-[#D4AF37]/10 px-2.5 py-1.5 text-xs font-semibold text-[#E8C766] transition-colors hover:border-[#D4AF37] hover:text-white"
            title="Invite an owner. They get 10% on their first deposit. You earn 10%."
          >
            <Share2 size={13} className="text-[#D4AF37]" />
            <span>Invite</span>
          </NavLink>
          <NavLink
            to="/app/settings/appearance"
            data-testid="topbar-appearance-studio-link"
            className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#1E3250] bg-[#162742]/70 px-2.5 py-1.5 text-xs font-semibold text-[#9BAAC2] transition-colors hover:border-[#2E4A73] hover:text-[#F2F5FA]"
            title="Appearance Studio · Customise Skins & Views"
          >
            <Palette size={13} className="text-[#D4AF37]" />
            <span className="hidden xl:inline">Appearance</span>
          </NavLink>

          {/* Quick Jump Search Button (Ctrl+K) */}
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Quick Jump to any GTEX screen"
            className="inline-flex items-center gap-2 rounded-[8px] border border-[#1E3250] bg-[#050B14] px-2.5 py-1.5 text-xs font-medium text-[#9BAAC2] transition-colors hover:border-[#D4AF37]/50 hover:text-[#F2F5FA]"
          >
            <Search size={13} className="text-[#D4AF37]" />
            <span className="hidden sm:inline">Quick Jump</span>
            <kbd className="hidden xl:inline rounded border border-[#1E3250] bg-[#0F1C30] px-1.5 py-0.5 text-[10px] font-semibold text-[#9BAAC2]">
              Ctrl K
            </kbd>
          </button>

          {/* Top Bar Controls & Dual-Currency Balances */}
          <div className="ml-auto flex items-center gap-2 text-xs">
            <GtexTraxTopBarControl />

            <NotificationBell
              ownerUnreadCount={data?.inbox_open_count ?? 0}
              hasActiveClub={hasActiveClub}
            />

            {/* Personal GTEX Coin Wallet (Operational Emerald #22C58B) */}
            <span
              data-testid="topbar-gtex-balance"
              className="gx-mono inline-flex items-center gap-1.5 rounded-[8px] border border-[#22C58B]/35 bg-[#050B14] px-2.5 py-1 text-[#F2F5FA]"
              title="Personal GTEX Coin wallet. Deposits and personal credits appear here, separate from club cash."
            >
              <span className="hidden sm:inline text-[10px] font-semibold text-[#9BAAC2]">
                Wallet
              </span>
              <b className="tabular-nums text-xs text-[#F2F5FA]">{fmt(wallet.gtex_total)}</b>
              <span className="text-xs font-bold text-[#22C58B]">GTX</span>
              <span className="hidden text-[10px] text-[#6B7E9B] sm:inline">
                {nairaText(wallet.gtex_total, "GTEX")}
              </span>
            </span>

            {/* Club Cash Balance (Operational Emerald #22C58B) */}
            {hasActiveClub && (
              <span
                data-testid="topbar-club-cash"
                className="gx-mono hidden items-center gap-1.5 rounded-[8px] border border-[#1E3250] bg-[#050B14] px-2.5 py-1 text-[#F2F5FA] md:inline-flex"
                title="Club cash is separate from your personal GTEX Coin wallet."
              >
                <span className="text-[10px] font-semibold text-[#9BAAC2]">Club Cash</span>
                <b className="tabular-nums text-xs text-[#F2F5FA]">
                  {fmt(data?.economy?.club_cash_total)}
                </b>
                <span className="text-xs font-bold text-[#22C58B]">GTX</span>
              </span>
            )}

            {!hasActiveClub && (
              <span
                data-testid="topbar-user-account"
                className="gx-mono hidden text-xs text-[#9BAAC2] lg:inline"
              >
                {isTraderAccount
                  ? "Coin Trader"
                  : isCreatorAccount
                    ? "Creator"
                    : "Member"}
              </span>
            )}

            {/* Fan Coin Balance (Champagne Gold #E8C766) */}
            <span
              data-testid="topbar-fan-balance"
              className="gx-mono hidden sm:inline-flex items-center gap-1.5 rounded-[8px] border border-[#E8C766]/35 bg-[#050B14] px-2.5 py-1 text-[#F2F5FA]"
              title="Fan Coin balance (non-withdrawable utility currency for wages & community)"
            >
              <b className="tabular-nums text-xs text-[#F2F5FA]">{fmt(wallet.fan_total)}</b>
              <span className="text-xs font-bold text-[#E8C766]">FAN</span>
              <span className="hidden text-[10px] text-[#6B7E9B] xl:inline">
                {nairaText(wallet.fan_total, "FAN")}
              </span>
            </span>

            <span
              className="hidden 2xl:inline text-[10px] font-medium text-[#6B7E9B]"
              data-testid="coin-naira-key"
            >
              1 GTX = ₦{fmt(moneyRates.nairaPerGtex)} · 1 FAN = ₦{fmt(moneyRates.nairaPerFan, 2)}
            </span>

            <button
              type="button"
              data-testid="logout-button"
              aria-label="Sign out of GTEX"
              title="Sign out of GTEX"
              onClick={() => {
                logout();
                navigate("/");
              }}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-[8px] border border-[#1E3250] bg-[#162742]/70 px-2.5 py-1.5 text-xs font-semibold text-[#9BAAC2] transition-colors hover:border-[#E5534B]/50 hover:bg-[#E5534B]/15 hover:text-[#FCA5A5]"
            >
              <LogOut size={13} />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>

          {/* Mobile Compact Wallet & Club Cash Summary Strip */}
          <div className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-[#1E3250] pt-1.5 text-[11px] md:hidden">
            <div className="flex flex-wrap items-center gap-1.5">
              {hasActiveClub && (
                <span className="gx-mono inline-flex items-center gap-1 rounded-[6px] border border-[#1E3250] bg-[#050B14] px-2 py-0.5 text-[#F2F5FA]">
                  <span className="text-[#9BAAC2]">Club:</span>
                  <b className="tabular-nums">{fmt(data?.economy?.club_cash_total)}</b>
                  <span className="font-bold text-[#22C58B]">GTX</span>
                </span>
              )}
              <span className="gx-mono inline-flex items-center gap-1 rounded-[6px] border border-[#E8C766]/35 bg-[#050B14] px-2 py-0.5 text-[#F2F5FA]">
                <b className="tabular-nums">{fmt(wallet.fan_total)}</b>
                <span className="font-bold text-[#E8C766]">FAN</span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="inline-flex items-center gap-1 rounded-[6px] border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-2 py-0.5 text-[10px] font-bold uppercase text-[#E8C766]"
            >
              <Search size={11} /> All Screens
            </button>
          </div>

          {/* Responsive Mobile Navigation Rail */}
          <nav
            aria-label="Mobile navigation"
            className="gx-scroll -mx-1 flex w-full gap-1.5 overflow-x-auto border-t border-[#1E3250] pt-2 lg:hidden"
          >
            {mobileNav.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                className={({ isActive }) =>
                  `whitespace-nowrap rounded-[6px] px-2.5 py-1 text-xs font-semibold transition-colors ${
                    isActive
                      ? "bg-[#D4AF37]/15 text-[#E8C766] border border-[#D4AF37]/45"
                      : "text-[#9BAAC2] border border-transparent"
                  }`
                }
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
        </header>

        {/* Global Matchday Live Ticker */}
        <GlobalLiveTicker />

        {/* Screen Outlet */}
        <main className="relative min-h-[calc(100vh-64px)] bg-[#08111E] p-3 sm:p-6 lg:p-8">
          <Outlet />
          {/* Global GTEX Sponsored Music Presentation (when active) */}
          <div className="fixed bottom-4 right-4 z-40 max-w-md w-full sm:w-auto pointer-events-auto px-4 sm:px-0">
            <GtexSponsoredMusicCard />
          </div>
        </main>
      </div>
    </div>
  );
}
