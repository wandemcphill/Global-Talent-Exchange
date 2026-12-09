import React, { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Building,
  Bus,
  CalendarDays,
  CheckCircle2,
  Copy,
  ExternalLink,
  Flame,
  Globe,
  Lock,
  MapPin,
  Palette,
  School,
  Share2,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { API, api, errMsg } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useActiveClub } from "@/lib/owner";
import { GtexSceneViewport } from "@/lib/3d/GtexSceneViewport";
import {
  StadiumPerimeterLEDShowcase,
  StadiumMatchdaySoundscape,
} from "@/components/advertising/GtexMatchBroadcastAds";
import { DocumentHead } from "@/components/seo/DocumentHead";

export type PublicPlayerSummary = {
  id: string;
  name: string;
  position: string;
  age?: number | null;
  rating?: number | null;
  potential?: number | null;
  is_regen?: boolean;
  is_legend?: boolean;
  real_player_tier?: string | null;
  portrait_url?: string | null;
};

export type PublicStaffMember = {
  role: string;
  title: string;
  name?: string | null;
  rating?: number | null;
  appointed: boolean;
};

export type PublicCoachBus = {
  name: string;
  category: string;
  catalog_price?: string | null;
  edition_number?: number | null;
  preview_file?: string | null;
  fallback_label?: string | null;
  supply_cap?: number | null;
};

export type PublicTrophy = {
  id: string;
  name: string;
  competition: string;
  season?: string | null;
  position?: number;
};

export type PublicOwnerDossier = {
  id: string;
  display_name: string;
  club_count: number;
  public_clubs: Array<{
    id: string;
    name: string;
    short_name?: string | null;
    slug?: string | null;
    city?: string | null;
    country_code?: string | null;
    crest_url?: string | null;
    primary_color?: string | null;
    secondary_color?: string | null;
  }>;
  net_worth?: string | null;
  net_worth_currency?: string;
  luxury_asset_count: number;
  profile_path?: string;
};

export type PublicClubDossier = {
  club: {
    id: string;
    name: string;
    short_name?: string | null;
    slug?: string | null;
    description?: string | null;
    crest_url?: string | null;
    primary_color?: string | null;
    secondary_color?: string | null;
    accent_color?: string | null;
    country_code?: string | null;
    region_name?: string | null;
    city_name?: string | null;
    founded_year?: number | null;
    home_venue_name?: string | null;
  };
  owner: PublicOwnerDossier;
  stadium: {
    name: string;
    level?: number | null;
    capacity?: number | null;
    theme_key?: string | null;
    image_asset?: string | null;
  };
  facilities: {
    training_level?: number | null;
    academy_level?: number | null;
    medical_level?: number | null;
    branding_level?: number | null;
    youth_recruitment_level?: number | null;
    academy_image_asset?: string | null;
  };
  academy: {
    level?: number | null;
    capacity?: number | null;
    prospect_count: number | null;
    prospects: Array<{
      id: string;
      name: string;
      position: string;
      age: number;
      potential: number;
      portrait_url?: string | null;
    }>;
  };
  squad: {
    player_count: number;
    players: PublicPlayerSummary[];
    best_player?: PublicPlayerSummary | null;
    most_promising_player?: PublicPlayerSummary | null;
  };
  staff: PublicStaffMember[];
  coach_buses: PublicCoachBus[];
  trophies: PublicTrophy[];
  isLegacyShowroomFallback?: boolean;
};

function crestSource(reference?: string | null) {
  if (!reference) return null;
  if (/^(https?:|data:)/i.test(reference)) return reference;
  const apiOrigin = API.replace(/\/api\/?$/, "");
  if (reference.startsWith("/api/")) return `${apiOrigin}${reference}`;
  if (reference.startsWith("api/")) return `${apiOrigin}/${reference}`;
  if (reference.startsWith("/")) return reference;
  return `${API}/media/${reference.replace(/^\/+/, "")}`;
}

function formatGtx(raw?: string | number | null, currency = "GTX") {
  if (raw === null || raw === undefined || raw === "") return "Not disclosed";
  const num = typeof raw === "string" ? parseFloat(raw) : raw;
  if (isNaN(num)) return `${raw} ${currency}`;
  if (Math.abs(num) >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M ${currency}`;
  if (Math.abs(num) >= 1_000) return `${(num / 1_000).toFixed(1)}K ${currency}`;
  return `${num.toLocaleString()} ${currency}`;
}

function placementBadge(position?: number) {
  if (position === 1) return { label: "Champions", tone: "bg-amber-400 text-slate-950" };
  if (position === 2) return { label: "Runners-up", tone: "bg-slate-300 text-slate-950" };
  if (position === 3) return { label: "Third place", tone: "bg-amber-700 text-white" };
  if (position) return { label: `Rank #${position}`, tone: "bg-slate-800 text-slate-300" };
  return { label: "Honour", tone: "bg-amber-500/20 text-amber-300" };
}

function normalizePositionGroup(position?: string | null): "GK" | "DEF" | "MID" | "FWD" | "OTHER" {
  const p = (position || "").toUpperCase().trim();
  if (p === "GK" || p.includes("GOAL")) return "GK";
  if (["CB", "LB", "RB", "LWB", "RWB", "DEF", "DEFENDER"].some((k) => p.startsWith(k)))
    return "DEF";
  if (["CM", "DM", "AM", "LM", "RM", "MID", "MIDFIELDER"].some((k) => p.startsWith(k)))
    return "MID";
  if (
    ["ST", "CF", "LW", "RW", "FW", "FWD", "FORWARD", "STRIKER", "WINGER"].some((k) =>
      p.startsWith(k),
    )
  )
    return "FWD";
  return "OTHER";
}

export default function PublicClubProfile() {
  const { clubSlug } = useParams<{ clubSlug: string }>();
  const auth = useAuth();
  const currentUser = auth?.user ?? null;
  const { active, clubs } = useActiveClub();
  const [crestFailed, setCrestFailed] = useState(false);
  const [positionFilter, setPositionFilter] = useState<string>("ALL");
  const [ownerModalOpen, setOwnerModalOpen] = useState(false);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery<PublicClubDossier>({
    queryKey: ["public-club-profile", clubSlug],
    queryFn: async () => {
      try {
        const res = await api.get(
          `/clubs/${encodeURIComponent(clubSlug || "")}/public-profile`,
        );
        return res.data;
      } catch (err: any) {
        // Fallback to legacy showroom if the club is indexed by code or older showroom route
        try {
          const legacyRes = await api.get(
            `/owner/public/showroom/${encodeURIComponent(clubSlug || "")}`,
          );
          const legacy = legacyRes.data;
          return {
            club: {
              id: legacy.club_id || clubSlug || "",
              name: legacy.club_name,
              short_name: legacy.short_name,
              slug: clubSlug,
              description: legacy.description,
              crest_url: legacy.crest_url,
              primary_color: legacy.primary_color,
              secondary_color: legacy.secondary_color,
              country_code: legacy.country_code,
              city_name: legacy.city,
              founded_year: legacy.founded,
              home_venue_name: legacy.home_venue_name,
            },
            owner: {
              id: legacy.owner_user_id || "",
              display_name: legacy.owner_name || "GTEX Club Owner",
              club_count: 1,
              public_clubs: [],
              luxury_asset_count: 0,
            },
            stadium: {
              name: legacy.home_venue_name || `${legacy.club_name} Arena`,
              level: null,
              capacity: null,
            },
            facilities: {
              training_level: null,
              academy_level: null,
              medical_level: null,
              branding_level: null,
              youth_recruitment_level: null,
            },
            academy: {
              level: null,
              capacity: null,
              prospect_count: null,
              prospects: [],
            },
            squad: {
              player_count: 0,
              players: [],
              best_player: null,
              most_promising_player: null,
            },
            staff: [
              {
                role: "manager",
                title: "Manager",
                name: legacy.manager_name || null,
                appointed: Boolean(legacy.manager_name),
              },
              { role: "general_manager", title: "General Manager", name: null, appointed: false },
              {
                role: "head_of_youth_development",
                title: "Head of Youth Development",
                name: null,
                appointed: false,
              },
              { role: "coach", title: "First-Team Coach", name: null, appointed: false },
            ],
            coach_buses: [],
            trophies: (legacy.trophies || []).map((t: any, idx: number) => ({
              id: `trophy-${idx}`,
              name: t.competition,
              competition: t.competition,
              season: t.year ? String(t.year) : undefined,
              position: t.position,
            })),
            isLegacyShowroomFallback: true,
          };
        } catch {
          throw err;
        }
      }
    },
    enabled: Boolean(clubSlug),
    retry: false,
    staleTime: 30_000,
  });

  React.useEffect(() => {
    setCrestFailed(false);
  }, [data?.club?.crest_url]);

  const storedActiveClubId =
    typeof window !== "undefined" ? localStorage.getItem("gtex_active_club") : null;
  const isOwnClub = Boolean(
    data?.club?.id &&
      (active?.club_id === data.club.id ||
        storedActiveClubId === data.club.id ||
        (clubSlug && (active?.slug === clubSlug || active?.public_profile_slug === clubSlug)) ||
        (Array.isArray(clubs) &&
          clubs.some(
            (c: any) =>
              c?.club_id === data.club.id ||
              (clubSlug && (c?.slug === clubSlug || c?.public_profile_slug === clubSlug)),
          )) ||
        (currentUser?.id && data?.owner?.id && String(currentUser.id) === String(data.owner.id))),
  );

  const handleChallenge = async () => {
    const targetId = data?.club?.id;
    if (!active?.club_id || !targetId) {
      toast.error("Select your club in the console before sending a challenge.");
      return;
    }
    if (isOwnClub || active.club_id === targetId) {
      toast.error("You cannot challenge your own club.");
      return;
    }
    try {
      const created = await api.post(`/clubs/${active.club_id}/challenges`, {
        title: `Challenge ${data?.club?.name || "club"}`.slice(0, 160),
        message: `${active.club_name || "Our club"} wants a match against ${data?.club?.name || "your club"}.`,
        target_club_id: targetId,
        visibility: "private",
        stakes_text: "Friendly",
      });
      const challengeId = created.data?.challenge?.id || created.data?.card?.challenge_id;
      if (challengeId) {
        await api.post(`/challenges/${challengeId}/publish`);
      }
      toast.success("Challenge sent. They can accept it from their club.");
    } catch (error) {
      toast.error(errMsg(error));
    }
  };

  const handleShare = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      toast.success("Public club profile link copied to clipboard!");
    } else {
      toast.info(window.location.href);
    }
  };

  const clubTitle = data?.club?.name
    ? `${data.club.name}${data.club.city_name ? ` · ${data.club.city_name}` : ""} | GTEX club`
    : "GTEX club profile";
  const clubDescription = data?.club?.name
    ? `Public profile for ${data.club.name}${data.club.city_name ? ` in ${data.club.city_name}` : ""}${data.club.country_code ? `, ${data.club.country_code}` : ""}. Squad, academy, and stadium on GTEX.`
    : "Public GTEX club profile. Squad, academy, and stadium.";
  const clubHead = (
    <DocumentHead
      title={clubTitle}
      description={clubDescription}
      path={clubSlug ? `/club/${clubSlug}` : "/"}
      noindex={isError || !data}
    />
  );

  if (isLoading) {
    return (
      <>
        {clubHead}
        <main
          className="min-h-screen min-w-0 overflow-x-hidden bg-[#08111E] px-5 py-28 text-center text-[#9BAAC2]"
          data-testid="public-club-loading"
        >
          <div className="mx-auto mb-4 size-10 animate-spin rounded-full border-2 border-[#22C58B] border-t-transparent" />
          <p className="text-xs font-semibold text-[#22C58B]">GTEX Club Profile Archive</p>
          <p className="mt-2 text-sm text-[#9BAAC2]">Loading verified public club dossier…</p>
        </main>
      </>
    );
  }

  if (isError || !data) {
    const status = (error as any)?.response?.status;
    const isPrivate = status === 404 || status === 403;
    const title = isPrivate ? "This public profile isn't published" : "We couldn't load this club";
    const description = isPrivate
      ? "This club may be set to private by its owner, or the URL slug is not registered in the GTEX world."
      : "The public profile service did not return a usable dossier. No simulated data has been substituted.";
    return (
      <main
        className="flex min-h-screen min-w-0 items-center justify-center overflow-x-hidden bg-[#08111E] px-5 py-16"
        data-testid="public-club-error"
      >
        {clubHead}
        <section className="w-full max-w-xl rounded-lg border border-[#1E3250] bg-[#0F1C30] p-8 text-center">
          {isPrivate ? (
            <Lock className="mx-auto mb-4 text-[#D4AF37]" size={38} />
          ) : (
            <ShieldCheck className="mx-auto mb-4 text-[#F0523A]" size={38} />
          )}
          <h1 className="gx-display mt-2 text-3xl font-bold uppercase text-[#F2F5FA]">{title}</h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-[#9BAAC2]">{description}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <button
              className="gx-btn gx-btn-secondary"
              onClick={() => refetch()}
              disabled={isFetching}
            >
              {isFetching ? "Retrying…" : "Try again"}
            </button>
            <Link to="/" className="gx-btn gx-btn-primary">
              GTEX Home <ArrowRight size={14} />
            </Link>
          </div>
        </section>
      </main>
    );
  }

  const {
    club,
    owner,
    stadium,
    facilities,
    academy,
    squad,
    staff,
    coach_buses,
    trophies,
    dna,
    jerseys,
    isLegacyShowroomFallback,
  } = data as any;
  const hasAnyFacilityLevel = [
    facilities?.training_level,
    facilities?.academy_level,
    facilities?.medical_level,
    facilities?.branding_level,
    facilities?.youth_recruitment_level,
    stadium?.level,
  ].some((v) => v != null);
  const showFallbackFacilityNotice = Boolean(isLegacyShowroomFallback && !hasAnyFacilityLevel);
  const crest = crestSource(club.crest_url);
  const location = [club.city_name, club.region_name, club.country_code]
    .filter(Boolean)
    .join(" · ");
  const primary = club.primary_color || "#0F766E";
  const secondary = club.secondary_color || "#F8FAFC";
  const accent = club.accent_color || "#F59E0B";

  const allPlayers = squad?.players || [];
  const filteredPlayers =
    positionFilter === "ALL"
      ? allPlayers
      : allPlayers.filter((p) => normalizePositionGroup(p.position) === positionFilter);

  return (
    <main
      className="min-h-screen min-w-0 overflow-x-hidden bg-[#08111E] text-[#F2F5FA]"
      data-testid="public-club-profile-view"
    >
      {clubHead}
      {/* 1. HERO & IDENTITY */}
      <header className="relative isolate overflow-hidden border-b border-[#1E3250] bg-[#0F1C30]">
        <img
          src="/console/img/showroom/arena_imperiale_stadium.webp"
          alt="GTEX stadium architecture"
          className="absolute inset-0 -z-20 h-full min-h-[540px] w-full object-cover object-center opacity-25"
        />
        <div className="absolute inset-0 -z-10 bg-[#08111E]/85" />

        <div className="mx-auto max-w-[1380px] px-5 pb-14 pt-6 sm:px-8 lg:px-12 lg:pb-16">
          <nav className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E3250] pb-4">
            <Link
              to="/"
              className="gx-display text-2xl font-black tracking-tight text-[#F2F5FA]"
              aria-label="GTEX home"
            >
              GTEX<span className="text-[#22C58B]">.</span>
            </Link>
            <div className="flex flex-wrap items-center gap-2.5">
              {!isOwnClub && (
                <>
                  <button
                    type="button"
                    onClick={handleChallenge}
                    className="gx-btn gx-btn-primary text-xs"
                    data-testid="challenge-club"
                  >
                    Challenge this club
                  </button>
                  <Link
                    to={`/app/competitions?invite_club_id=${encodeURIComponent(club.id)}&invite_club_name=${encodeURIComponent(club.name)}`}
                    className="gx-btn gx-btn-secondary text-xs"
                    data-testid="invite-club-competition"
                  >
                    Invite to Competition
                  </Link>
                </>
              )}
              <button
                type="button"
                onClick={handleShare}
                className="gx-btn gx-btn-secondary flex items-center gap-1.5 text-xs"
                title="Share club profile"
              >
                <Share2 size={13} />
                <span className="hidden sm:inline">Share</span>
              </button>
              <Link
                to={currentUser ? "/app" : "/login"}
                className="gx-btn gx-btn-primary flex items-center gap-1.5 text-xs"
              >
                <span>Enter World</span>
                <ExternalLink size={13} />
              </Link>
            </div>
          </nav>

          <div className="mt-10 flex max-w-5xl flex-col items-start gap-6 sm:mt-12 sm:flex-row sm:items-end">
            {/* Crest / Monogram */}
            <div
              className="flex size-28 shrink-0 items-center justify-center overflow-hidden rounded-lg border-2 bg-[#050B14] p-3 sm:size-36"
              style={{ borderColor: primary }}
            >
              {crest && !crestFailed ? (
                <img
                  src={crest}
                  alt={`${club.name} crest`}
                  className="h-full w-full object-contain"
                  onError={() => setCrestFailed(true)}
                />
              ) : (
                <span className="gx-display text-4xl font-black" style={{ color: secondary }}>
                  {(club.short_name || club.name).slice(0, 3).toUpperCase()}
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded border border-[#22C58B]/35 bg-[#22C58B]/10 px-2.5 py-0.5 text-xs font-bold text-[#22C58B]">
                  <ShieldCheck size={14} /> Official Public Profile
                </span>
                <span className="rounded border border-[#1E3250] bg-[#050B14] px-2.5 py-0.5 font-mono text-xs text-slate-300">
                  {club.short_name || club.name.slice(0, 4).toUpperCase()}
                </span>
              </div>

              <h1 className="gx-display max-w-3xl break-words text-4xl font-black uppercase leading-[0.94] tracking-tight text-white sm:text-5xl lg:text-6xl">
                {club.name}
              </h1>

              {club.description && (
                <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-300">
                  {club.description}
                </p>
              )}

              <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-xs text-slate-300 sm:text-sm">
                {location && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin size={15} className="text-[#22C58B]" /> {location}
                  </span>
                )}
                <span
                  className="inline-flex items-center gap-1.5"
                  data-testid="public-club-division"
                >
                  <ShieldCheck size={15} className="text-[#22C58B]" />{" "}
                  {club.division_name || "Foundation"}
                </span>
                {club.founded_year && (
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <CalendarDays size={15} className="text-[#D4AF37]" /> Founded{" "}
                    {club.founded_year}
                  </span>
                )}
                {stadium?.name && (
                  <span className="inline-flex items-center gap-1.5">
                    <Building size={15} className="text-slate-400" /> {stadium.name}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* KEY METRICS LEDGER STRIP */}
          <div className="mt-8 grid max-w-4xl grid-cols-2 divide-y divide-[#1E3250] rounded-lg border border-[#1E3250] bg-[#050B14] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <div className="px-4 py-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#9BAAC2]">
                Senior Squad
              </p>
              <p className="gx-mono mt-0.5 text-2xl font-bold text-[#F2F5FA] tabular-nums">
                {squad?.player_count || 0}
              </p>
              <p className="text-[11px] text-[#6B7E9B]">Registered players</p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#9BAAC2]">
                Academy Talent
              </p>
              <p className="gx-mono mt-0.5 text-2xl font-bold text-[#F2F5FA] tabular-nums">
                {academy?.prospect_count ?? 0}
              </p>
              <p className="text-[11px] text-[#6B7E9B]">Active prospects</p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#9BAAC2]">
                Trophies & Honours
              </p>
              <p className="gx-mono mt-0.5 text-2xl font-bold text-[#D4AF37] tabular-nums">
                {trophies?.length || 0}
              </p>
              <p className="text-[11px] text-[#6B7E9B]">Recorded finishes</p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#9BAAC2]">
                Home Ground
              </p>
              <p className="gx-mono mt-0.5 text-2xl font-bold text-[#F2F5FA] tabular-nums">
                {stadium?.level ? `Level ${stadium.level}` : "Not rated"}
              </p>
              <p className="text-[11px] text-[#6B7E9B] tabular-nums">
                {stadium?.capacity
                  ? `${stadium.capacity.toLocaleString()} seats`
                  : "Capacity unavailable"}
              </p>
            </div>
          </div>
        </div>
      </header>

      {/* 2. PRIVACY NOTICE / HONEST BADGING */}
      <div className="border-b border-[#1E3250] bg-[#0F1C30] px-5 py-2.5 sm:px-8 lg:px-12">
        <div className="mx-auto flex max-w-[1380px] flex-col items-start justify-between gap-3 text-xs text-slate-400 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <span className="size-2 shrink-0 rounded-full bg-[#22C58B]" />
            <span className="font-semibold text-slate-200">Public Dossier:</span>
            <span>
              All records shown are approved for public sporting reference. Internal wages, ledgers
              and confidential notes remain sealed.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className="size-3.5 rounded-full border border-[#1E3250]"
              style={{ backgroundColor: primary }}
              title="Primary"
            />
            <span
              className="size-3.5 rounded-full border border-[#1E3250]"
              style={{ backgroundColor: secondary }}
              title="Secondary"
            />
            <span
              className="size-3.5 rounded-full border border-[#1E3250]"
              style={{ backgroundColor: accent }}
              title="Accent"
            />
            <span className="font-mono text-[10px] uppercase text-slate-500">Colours</span>
          </div>
        </div>
      </div>

      {showFallbackFacilityNotice && (
        <div
          data-testid="legacy-showroom-fallback-notice"
          className="border-b border-[#D4AF37]/30 bg-[#D4AF37]/10 px-5 py-2.5 sm:px-8 lg:px-12"
        >
          <div className="mx-auto flex max-w-[1380px] items-center gap-2 text-xs text-[#f3dfb6]">
            <ShieldCheck size={14} className="shrink-0 text-[#D4AF37]" />
            <span>
              <b className="text-white">Archive Showroom View:</b> Full public profile telemetry is
              not yet published for this club. Stadium capacity, facility levels, and squad rosters
              will populate automatically once synced.
            </span>
          </div>
        </div>
      )}

      {/* 3. MAIN CONTENT GRID */}
      <div className="mx-auto max-w-[1380px] px-5 py-12 sm:px-8 lg:px-12 lg:py-16 space-y-16">
        {/* SECTION 0: CLUB DNA & CULTURE */}
        <section aria-labelledby="dna-heading" className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 id="dna-heading" className="gx-display text-3xl font-bold uppercase text-[#F2F5FA]">
              Football Culture & Governance
            </h2>
            <span className="rounded border border-[#22C58B]/30 bg-[#22C58B]/10 px-3 py-1 font-mono text-xs font-bold text-[#22C58B]">
              ENFORCED DNA
            </span>
          </div>

          <div className="grid divide-y divide-[#1E3250] overflow-hidden rounded-xl border border-[#1E3250] bg-[#0F1C30] md:grid-cols-3 md:divide-x md:divide-y-0">
            <div className="flex flex-col justify-between p-6">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#9BAAC2]">
                  Primary Philosophy
                </span>
                <h3 className="gx-display mt-1 text-xl font-black uppercase text-[#22C58B]">
                  {(dna?.primary_philosophy || "youth_development").replace(/_/g, " ")}
                </h3>
                <p className="mt-2 text-xs text-[#9BAAC2]">
                  {dna?.club_vision_narrative || dna?.vision_narrative || "No club narrative is filed."}
                </p>
              </div>
              <div className="mt-4 flex flex-wrap gap-1.5 border-t border-[#1E3250] pt-3">
                {(dna?.secondary_philosophies || []).length === 0 ? (
                  <span className="text-[10px] uppercase text-[#6B7E9B]">No secondary philosophy</span>
                ) : (
                  dna.secondary_philosophies.map((p: string) => (
                    <span
                      key={p}
                      className="rounded border border-[#1E3250] bg-[#050B14] px-2 py-0.5 text-[10px] uppercase text-[#9BAAC2]"
                    >
                      {p.replace(/_/g, " ")}
                    </span>
                  ))
                )}
              </div>
            </div>

            <div className="flex flex-col justify-between p-6">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#9BAAC2]">
                  Recruitment Rules
                </span>
                <div className="mt-3 space-y-2.5 text-xs text-[#F2F5FA]">
                  <div className="flex items-center justify-between border-b border-[#1E3250] pb-1.5">
                    <span className="text-[#9BAAC2]">Age Bracket:</span>
                    <span className="font-semibold text-[#F2F5FA]">
                      {dna?.age_mode === "preferred" && dna?.preferred_max_age
                        ? `Under ${dna.preferred_max_age}${dna.allow_age_exceptions === false ? "" : " · exceptions allowed"}`
                        : dna?.age_mode === "strict"
                          ? `Strict under ${dna.preferred_max_age ?? "—"}`
                          : "All ages"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-b border-[#1E3250] pb-1.5">
                    <span className="text-[#9BAAC2]">Nationality Policy:</span>
                    <span className="font-semibold capitalize text-[#F2F5FA]">
                      {dna?.nationality_mode === "exclusive"
                        ? "Exclusive domestic"
                        : dna?.nationality_mode === "preferred"
                          ? "Preferred domestic"
                          : "Global scouting"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#9BAAC2]">Dual-Nationalities:</span>
                    <span className="font-semibold text-[#22C58B]">
                      {dna?.allow_dual_nationality === false ? "Not eligible" : "Eligible"}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-between p-6">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#9BAAC2]">
                  Economic Strategy
                </span>
                <h3 className="gx-display mt-1 text-xl font-black uppercase text-[#4E8DF5]">
                  {(dna?.transfer_strategy || "buy_young_develop_sell").replace(/_/g, " ")}
                </h3>
                <p className="mt-2 text-xs text-[#9BAAC2]">
                  Financial Model:{" "}
                  <b className="capitalize text-[#F2F5FA]">
                    {(dna?.financial_philosophy || "sustainable").replace(/_/g, " ")}
                  </b>
                </p>
              </div>
              <div className="mt-4 border-t border-[#1E3250] pt-3 text-[11px] text-[#6B7E9B]">
                Official GTEX Football Universe Club Charter
              </div>
            </div>
          </div>

          {/* Official Matchday Uniforms */}
          {jerseys && (
            <div className="mt-6 rounded-xl border border-[#1E3250] bg-[#0F1C30] p-6">
              <span className="text-xs font-bold uppercase tracking-wider text-[#9BAAC2]">
                Official Matchday Uniforms
              </span>
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                {[
                  { key: "home", label: "Home Kit", kit: jerseys.home },
                  { key: "away", label: "Away Kit", kit: jerseys.away },
                  { key: "third", label: "Third Kit", kit: jerseys.third },
                ].map(({ key, label, kit }) => (
                  <div
                    key={key}
                    className="flex items-center gap-3 rounded-lg border border-[#1E3250] bg-[#050B14] p-3"
                  >
                    <div
                      className="flex size-12 items-center justify-center rounded-lg border border-[#2E4A73] text-xs font-bold"
                      style={{
                        backgroundColor: kit?.primary_color || primary,
                        color: kit?.secondary_color || secondary,
                        borderColor: kit?.accent_color || accent,
                      }}
                    >
                      {key.toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1 text-xs">
                      <p className="font-bold uppercase text-[#F2F5FA]">{label}</p>
                      <p className="text-[11px] capitalize text-[#9BAAC2]">
                        {kit?.pattern_type || "solid"} pattern · {kit?.collar_style || "crew"}{" "}
                        collar
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* SECTION A: STADIUM FEATURE */}
        <section aria-labelledby="stadium-heading">
          <div className="mb-4">
            <h2 id="stadium-heading" className="gx-display text-3xl font-bold uppercase text-[#F2F5FA]">
              Stadium & Matchday Atmosphere
            </h2>
          </div>

          <div className="grid gap-0 overflow-hidden rounded-xl border border-[#1E3250] bg-[#0F1C30] lg:grid-cols-12">
            <div className="relative min-h-[220px] lg:col-span-5">
              <img
                src="/console/img/showroom/arena_imperiale_stadium.webp"
                alt={stadium?.name || "Club stadium"}
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#08111E] via-[#08111E]/30 to-transparent lg:bg-gradient-to-r lg:from-transparent lg:to-[#0F1C30]/80" />
              <div className="absolute bottom-4 left-4">
                <span className="rounded border border-[#4E8DF5]/35 bg-[#050B14] px-2 py-1 font-mono text-xs font-bold text-[#4E8DF5]">
                  {stadium?.theme_key ? `Theme: ${stadium.theme_key}` : "Arena Architecture"}
                </span>
              </div>
            </div>

            <div className="flex flex-col justify-between p-6 sm:p-8 lg:col-span-7">
              <div>
                <div className="flex items-center justify-between gap-4">
                  <h3 className="gx-display text-2xl font-black uppercase text-[#F2F5FA] sm:text-3xl">
                    {stadium?.name || club.home_venue_name || `${club.name} Stadium`}
                  </h3>
                  {stadium?.level && (
                    <span className="rounded border border-[#4E8DF5]/30 bg-[#4E8DF5]/10 px-3 py-1 font-mono text-xs font-bold text-[#4E8DF5]">
                      Tier {stadium.level}
                    </span>
                  )}
                </div>
                <p className="mt-3 text-sm leading-relaxed text-[#9BAAC2]">
                  The home base for all domestic and continental fixtures. Matchday revenue and
                  ticket demand scale directly with stadium infrastructure and fan engagement.
                </p>
              </div>

              <div className="mt-6 grid grid-cols-2 divide-y divide-[#1E3250] overflow-hidden rounded-lg border border-[#1E3250] bg-[#050B14] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                <div className="px-4 py-3">
                  <span className="text-[10px] font-bold uppercase text-[#9BAAC2]">Capacity</span>
                  <p className="gx-mono mt-0.5 text-lg font-bold tabular-nums text-[#F2F5FA]">
                    {stadium?.capacity ? `${stadium.capacity.toLocaleString()} seats` : "Unrated"}
                  </p>
                </div>
                <div className="px-4 py-3">
                  <span className="text-[10px] font-bold uppercase text-[#9BAAC2]">
                    Match Pitch
                  </span>
                  <p className="gx-mono mt-0.5 text-lg font-bold text-[#22C58B]">Not available</p>
                </div>
                <div className="px-4 py-3">
                  <span className="text-[10px] font-bold uppercase text-[#9BAAC2]">
                    Campus Link
                  </span>
                  <p className="mt-0.5 text-sm font-bold text-[#4E8DF5]">Verified Asset</p>
                </div>
              </div>
            </div>
          </div>

          {/* Pitchside LED Perimeter & Matchday Soundscape Showcases */}
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <StadiumPerimeterLEDShowcase
              stadiumName={stadium?.name || club.home_venue_name || `${club.name} Stadium`}
            />
            <StadiumMatchdaySoundscape clubName={club.name} />
          </div>
        </section>

        {/* SECTION B: FOOTBALL DEPARTMENT (STANDOUT PLAYERS & LEADERSHIP) */}
        <section aria-labelledby="department-heading" className="space-y-6">
          <div>
            <h2
              id="department-heading"
              className="gx-display text-3xl font-bold uppercase text-[#F2F5FA]"
            >
              Standout Talent & Leadership
            </h2>
          </div>

          {/* Standout Player Cards */}
          <div className="grid gap-6 md:grid-cols-2">
            {/* Best Player */}
            <div className="relative overflow-hidden rounded-lg border border-[#D4AF37]/35 bg-[#0F1C30] p-6">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
                  <Award size={15} /> Best Player
                </span>
                <span className="rounded border border-[#D4AF37]/35 bg-[#D4AF37]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#D4AF37]">
                  {squad?.best_player?.real_player_tier === "legend" || squad?.best_player?.is_legend
                    ? "ICON · 1 OF 1"
                    : "MARQUEE"}
                </span>
              </div>

              {squad?.best_player ? (
                <div className="mt-5 flex items-center gap-5">
                  <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#D4AF37]/40 bg-[#050B14] sm:size-24">
                    {squad.best_player.portrait_url ? (
                      <img
                        src={squad.best_player.portrait_url}
                        alt={squad.best_player.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Users className="text-[#D4AF37]/60" size={32} />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="gx-display truncate text-2xl font-bold uppercase text-white">
                      {squad.best_player.name}
                    </h3>
                    <p className="mt-1 text-xs text-slate-400 tabular-nums">
                      {squad.best_player.position} · Age {squad.best_player.age || "—"}
                      {squad.best_player.is_regen && " · Regen Wonderkid"}
                    </p>
                    <div className="mt-3 flex items-center gap-4">
                      {squad.best_player.rating && (
                        <div>
                          <span className="font-mono text-[9px] uppercase text-slate-400">
                            Rating
                          </span>
                          <p className="gx-mono text-xl font-black text-[#D4AF37] tabular-nums">
                            {squad.best_player.rating}
                          </p>
                        </div>
                      )}
                      {squad.best_player.potential && (
                        <div>
                          <span className="font-mono text-[9px] uppercase text-slate-400">
                            Potential
                          </span>
                          <p className="gx-mono text-xl font-black text-[#22C58B] tabular-nums">
                            {squad.best_player.potential}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="mt-6 text-sm text-slate-400">
                  No standout senior player designated in public roster.
                </p>
              )}
            </div>

            {/* Most Promising Player */}
            <div className="relative overflow-hidden rounded-lg border border-[#22C58B]/30 bg-[#0F1C30] p-6">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#22C58B]">
                  <Flame size={15} /> Most Promising
                </span>
                <span className="rounded border border-[#22C58B]/30 bg-[#22C58B]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#22C58B]">
                  PROSPECT
                </span>
              </div>

              {squad?.most_promising_player ? (
                <div className="mt-5 flex items-center gap-5">
                  <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#22C58B]/35 bg-[#050B14] sm:size-24">
                    {squad.most_promising_player.portrait_url ? (
                      <img
                        src={squad.most_promising_player.portrait_url}
                        alt={squad.most_promising_player.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Sparkles className="text-[#22C58B]/60" size={32} />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="gx-display truncate text-2xl font-bold uppercase text-white">
                      {squad.most_promising_player.name}
                    </h3>
                    <p className="mt-1 text-xs text-slate-400 tabular-nums">
                      {squad.most_promising_player.position} · Age{" "}
                      {squad.most_promising_player.age || "—"}
                      {squad.most_promising_player.is_regen && " · Regen Pipeline"}
                    </p>
                    <div className="mt-3 flex items-center gap-4">
                      {squad.most_promising_player.rating && (
                        <div>
                          <span className="font-mono text-[9px] uppercase text-slate-400">
                            Current
                          </span>
                          <p className="gx-mono text-xl font-black text-slate-200 tabular-nums">
                            {squad.most_promising_player.rating}
                          </p>
                        </div>
                      )}
                      {squad.most_promising_player.potential && (
                        <div>
                          <span className="font-mono text-[9px] uppercase text-slate-400">
                            Ceiling
                          </span>
                          <p className="gx-mono text-xl font-black text-[#22C58B] tabular-nums">
                            {squad.most_promising_player.potential}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="mt-6 text-sm text-slate-400">
                  No young breakthrough prospect designated in public roster.
                </p>
              )}
            </div>
          </div>

          {/* Executive & Football Leadership Hierarchy */}
          <div className="rounded-xl border border-[#1E3250] bg-[#0F1C30] p-6">
            <h3 className="mb-4 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#9BAAC2]">
              <Users size={16} className="text-[#4E8DF5]" /> Executive & Coaching Leadership
            </h3>
            <div className="grid divide-y divide-[#1E3250] overflow-hidden rounded-lg border border-[#1E3250] bg-[#050B14] sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
              {staff && staff.length > 0 ? (
                staff.map((person) => (
                  <div
                    key={person.role}
                    className="p-4 transition-colors hover:bg-[#162742]/40"
                  >
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#9BAAC2]">
                      {person.title}
                    </p>
                    <p className="gx-display mt-1 truncate text-lg font-bold text-[#F2F5FA]">
                      {person.name || "Vacant"}
                    </p>
                    <div className="mt-2 flex items-center justify-between text-xs">
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-bold ${person.appointed ? "bg-[#22C58B]/15 text-[#22C58B]" : "bg-[#162742] text-[#9BAAC2]"}`}
                      >
                        {person.appointed ? "Appointed" : "Unassigned"}
                      </span>
                      {person.rating && (
                        <span className="font-mono font-bold tabular-nums text-[#D4AF37]">
                          {person.rating} RTG
                        </span>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <p className="col-span-4 p-4 text-xs text-[#9BAAC2]">Staff details not published.</p>
              )}
            </div>
          </div>
        </section>

        {/* SECTION C: PUBLIC SQUAD DIRECTORY */}
        <section aria-labelledby="squad-heading" className="space-y-4">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <h2 id="squad-heading" className="gx-display text-3xl font-bold uppercase text-[#F2F5FA]">
              Public Squad Directory
            </h2>
            {/* Position filter buttons */}
            <div className="flex flex-wrap gap-1.5 rounded-lg border border-[#1E3250] bg-[#050B14] p-1">
              {["ALL", "GK", "DEF", "MID", "FWD"].map((pos) => (
                <button
                  key={pos}
                  onClick={() => setPositionFilter(pos)}
                  className={`rounded-md px-3 py-1 text-xs font-bold transition-colors ${
                    positionFilter === pos
                      ? "bg-[#22C58B] text-[#08111E]"
                      : "text-[#9BAAC2] hover:text-[#F2F5FA]"
                  }`}
                >
                  {pos}
                </button>
              ))}
            </div>
          </div>

          {filteredPlayers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#1E3250] bg-[#0F1C30] p-8 text-center text-[#9BAAC2]">
              No registered players match the selected position filter.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#1E3250] bg-[#0F1C30]">
              <table className="w-full text-left text-sm text-[#9BAAC2]">
                <thead className="border-b border-[#1E3250] bg-[#050B14] text-[10px] font-bold uppercase tracking-wider text-[#9BAAC2]">
                  <tr>
                    <th className="px-4 py-3">Player</th>
                    <th className="px-3 py-3">Position</th>
                    <th className="px-3 py-3">Age</th>
                    <th className="px-3 py-3 text-right">Rating</th>
                    <th className="px-3 py-3 text-right">Potential</th>
                    <th className="px-4 py-3 text-center">Type</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E3250]">
                  {filteredPlayers.map((p) => (
                    <tr key={p.id} className="transition-colors hover:bg-[#162742]/40">
                      <td className="flex items-center gap-2 px-4 py-3 font-bold text-[#F2F5FA]">
                        {p.name}
                      </td>
                      <td className="px-3 py-3 font-mono text-xs text-[#4E8DF5]">{p.position}</td>
                      <td className="px-3 py-3 tabular-nums text-[#9BAAC2]">{p.age ?? "—"}</td>
                      <td className="px-3 py-3 text-right font-mono font-bold tabular-nums text-[#D4AF37]">
                        {p.rating ?? "—"}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-bold tabular-nums text-[#22C58B]">
                        {p.potential ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                            p.real_player_tier === "legend" || p.is_legend
                              ? "border border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[#D4AF37]"
                              : p.is_regen
                                ? "bg-[#4E8DF5]/15 text-[#4E8DF5]"
                                : "bg-[#162742] text-[#9BAAC2]"
                          }`}
                        >
                          {p.real_player_tier === "legend" || p.is_legend
                            ? "ICON · 1 OF 1"
                            : p.is_regen
                              ? "Regen"
                              : "Senior"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* SECTION D: ACADEMY & FACILITIES (WITH DIRECT LINKS) */}
        <section aria-labelledby="facilities-heading" className="space-y-6">
          <h2
            id="facilities-heading"
            className="gx-display text-3xl font-bold uppercase text-[#F2F5FA]"
          >
            Academy & Performance Facilities
          </h2>

          <div className="grid gap-6 rounded-xl border border-[#1E3250] bg-[#0F1C30] p-6 sm:p-8 lg:grid-cols-12">
            <div className="flex flex-col justify-between lg:col-span-4">
              <div>
                <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
                  <School size={16} /> Youth Development Complex
                </span>
                <h3 className="gx-display mt-2 text-2xl font-black uppercase text-[#F2F5FA]">
                  {(academy?.level ?? facilities?.academy_level) != null
                    ? `Level ${academy?.level ?? facilities?.academy_level} Academy`
                    : "Academy details unavailable"}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-[#9BAAC2]">
                  The proving ground for generational regens and academy intakes. High academy tier
                  accelerates tactical IQ and potential fulfillment.
                </p>

                <div className="mt-4 space-y-1.5 text-xs text-[#9BAAC2]">
                  <p>
                    Capacity Limit:{" "}
                    <b className="tabular-nums text-[#F2F5FA]">
                      {academy?.capacity != null
                        ? `${academy.capacity.toLocaleString()} prospects`
                        : "Not available"}
                    </b>
                  </p>
                  <p>
                    Active In Pipeline:{" "}
                    <b className="tabular-nums text-[#22C58B]">
                      {academy?.prospect_count != null
                        ? `${academy.prospect_count} prospects`
                        : "Not available"}
                    </b>
                  </p>
                </div>
              </div>

              {/* Direct Facility Navigation Links */}
              <div className="mt-6 flex flex-wrap gap-2">
                <Link
                  to="/app/campus"
                  className="gx-btn gx-btn-secondary flex items-center gap-1.5 text-xs"
                >
                  <Building size={13} />
                  <span>3D Campus</span>
                </Link>
                <Link
                  to="/app/showroom"
                  className="gx-btn gx-btn-secondary flex items-center gap-1.5 text-xs"
                >
                  <Sparkles size={13} />
                  <span>Showroom</span>
                </Link>
                <Link
                  to="/app/academy"
                  className="gx-btn gx-btn-primary flex items-center gap-1.5 text-xs"
                >
                  <School size={13} />
                  <span>Academy Complex</span>
                </Link>
              </div>
            </div>

            {/* Facilities Level Tabular Ledger Strip */}
            <div className="space-y-3 lg:col-span-8">
              {showFallbackFacilityNotice && (
                <div className="rounded-md border border-[#D4AF37]/35 bg-[#050B14] px-4 py-3 text-xs text-[#9BAAC2]">
                  <span className="font-bold text-[#D4AF37]">Facility ratings pending sync:</span>{" "}
                  This dossier is currently loaded from the legacy showroom record, which does not
                  include granular facility tier telemetry.
                </div>
              )}
              <div className="grid grid-cols-2 divide-y divide-[#1E3250] overflow-hidden rounded-lg border border-[#1E3250] bg-[#050B14] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                {[
                  {
                    label: "Training Facility",
                    level: facilities?.training_level ?? null,
                    icon: Building,
                    color: "text-[#22C58B]",
                  },
                  {
                    label: "Academy Complex",
                    level: facilities?.academy_level ?? academy?.level ?? null,
                    icon: School,
                    color: "text-[#D4AF37]",
                  },
                  {
                    label: "Medical Centre",
                    level: facilities?.medical_level ?? null,
                    icon: Stethoscope,
                    color: "text-[#F0523A]",
                  },
                  {
                    label: "Youth Recruitment",
                    level: facilities?.youth_recruitment_level ?? null,
                    icon: Globe,
                    color: "text-[#4E8DF5]",
                  },
                  {
                    label: "Commercial & Branding",
                    level: facilities?.branding_level ?? null,
                    icon: Palette,
                    color: "text-[#E8C766]",
                  },
                  {
                    label: "Stadium Quality",
                    level: stadium?.level ?? null,
                    icon: Building,
                    color: "text-[#4E8DF5]",
                  },
                ].map((item, idx) => (
                  <div
                    key={item.label}
                    className={`flex flex-col justify-between p-4 ${idx >= 3 ? "sm:border-t sm:border-[#1E3250]" : ""}`}
                  >
                    <div className="flex items-center justify-between">
                      <item.icon className={item.color} size={18} />
                      <span className="gx-mono text-xs font-bold tabular-nums text-[#9BAAC2]">
                        {item.level != null ? `L${item.level}/5` : "Unrated"}
                      </span>
                    </div>
                    <div className="mt-4">
                      <p className="text-[11px] font-bold text-[#F2F5FA]">{item.label}</p>
                      <div className="mt-2 flex gap-1">
                        {[1, 2, 3, 4, 5].map((barIdx) => (
                          <div
                            key={barIdx}
                            className={`h-1 flex-1 rounded-full ${item.level != null && barIdx <= item.level ? "bg-[#22C58B]" : "bg-[#1E3250]"}`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Academy Prospects Watchlist */}
          {academy?.prospects && academy.prospects.length > 0 && (
            <div className="rounded-xl border border-[#1E3250] bg-[#0F1C30] p-6">
              <h3 className="mb-4 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#9BAAC2]">
                <Sparkles size={14} className="text-[#22C58B]" /> Academy Watchlist
              </h3>
              <div className="grid divide-y divide-[#1E3250] overflow-hidden rounded-lg border border-[#1E3250] bg-[#050B14] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                {academy.prospects.map((p) => (
                  <div key={p.id} className="p-4">
                    <p className="font-bold text-[#F2F5FA]">{p.name}</p>
                    <p className="mt-0.5 text-xs tabular-nums text-[#9BAAC2]">
                      {p.position} · Age {p.age}
                    </p>
                    <div className="mt-3 flex items-center justify-between text-xs">
                      <span className="font-mono text-[10px] uppercase text-[#6B7E9B]">
                        Potential
                      </span>
                      <span className="font-mono font-bold tabular-nums text-[#22C58B]">
                        {p.potential} POT
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* SECTION E: TEAM TRAVEL & COACH BUSES */}
        <section aria-labelledby="fleet-heading" className="space-y-4">
          <h2 id="fleet-heading" className="gx-display text-3xl font-bold uppercase text-[#F2F5FA]">
            Club Coach Fleet & Assets
          </h2>

          {coach_buses && coach_buses.length > 0 ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {coach_buses.map((bus, idx) => (
                <div
                  key={idx}
                  className="flex flex-col justify-between rounded-xl border border-[#1E3250] bg-[#0F1C30] p-5"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#D4AF37]">
                        <Bus size={15} /> {bus.category?.toUpperCase() || "TEAM TRANSPORT"}
                      </span>
                      {bus.edition_number && (
                        <span className="gx-mono text-[10px] tabular-nums text-[#9BAAC2]">
                          #{bus.edition_number} {bus.supply_cap ? `/ ${bus.supply_cap}` : ""}
                        </span>
                      )}
                    </div>
                    <h3 className="gx-display mt-3 text-xl font-bold text-[#F2F5FA]">{bus.name}</h3>
                  </div>
                  {bus.catalog_price && (
                    <p className="mt-4 font-mono text-xs tabular-nums text-[#E8C766]">
                      Fleet Value: {formatGtx(bus.catalog_price)}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center justify-center gap-3 rounded-xl border border-dashed border-[#1E3250] bg-[#0F1C30] p-8 text-center text-[#9BAAC2]">
              <Bus size={22} className="text-[#6B7E9B]" />
              <span>
                No custom coach buses registered in this club's public transport fleet yet.
              </span>
            </div>
          )}
        </section>

        {/* SECTION F: OWNER SPOTLIGHT */}
        <section aria-labelledby="owner-heading">
          <div className="flex flex-col items-start justify-between gap-6 rounded-xl border border-[#D4AF37]/35 bg-[#0F1C30] p-6 sm:p-8 md:flex-row md:items-center">
            <div className="flex items-center gap-5">
              <div className="flex size-16 shrink-0 items-center justify-center rounded-lg border border-[#D4AF37]/40 bg-[#050B14] text-[#D4AF37] sm:size-20">
                <Users size={32} />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#D4AF37]">
                  Club Ownership
                </p>
                <h3 className="gx-display mt-0.5 text-2xl font-black uppercase text-[#F2F5FA] sm:text-3xl">
                  {owner?.display_name || "GTEX Club Owner"}
                </h3>
                <p className="mt-1 text-xs tabular-nums text-[#9BAAC2]">
                  Controls {owner?.club_count || 1} verified GTEX club
                  {owner?.club_count === 1 ? "" : "s"} · {owner?.luxury_asset_count || 0} registered
                  personal luxury assets
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4">
              {owner?.net_worth && (
                <div className="text-right">
                  <span className="text-[10px] font-bold uppercase text-[#9BAAC2]">
                    Owner Net Worth
                  </span>
                  <p className="gx-mono text-xl font-black tabular-nums text-[#D4AF37]">
                    {formatGtx(owner.net_worth, owner.net_worth_currency || "GTX")}
                  </p>
                </div>
              )}
              <button
                type="button"
                onClick={() => setOwnerModalOpen(true)}
                className="gx-btn gx-btn-primary text-xs"
              >
                Owner Persona
              </button>
            </div>
          </div>
        </section>

        {/* SECTION G: ACHIEVEMENTS & HONOURS */}
        <section aria-labelledby="honours-heading" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2
              id="honours-heading"
              className="gx-display text-3xl font-bold uppercase text-[#F2F5FA]"
            >
              Honours & Achievements
            </h2>
            <span className="gx-mono text-xs tabular-nums text-[#6B7E9B]">{trophies?.length || 0} RECORDS</span>
          </div>

          {trophies && trophies.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {trophies.map((trophy, idx) => {
                const badge = placementBadge(trophy.position);
                return (
                  <div
                    key={trophy.id || idx}
                    className="flex flex-col justify-between rounded-xl border border-[#1E3250] bg-[#0F1C30] p-5 transition-colors hover:border-[#D4AF37]/40"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${badge.tone}`}>
                          {badge.label}
                        </span>
                        <h3 className="gx-display mt-2 text-xl font-bold text-[#F2F5FA]">
                          {trophy.name || trophy.competition}
                        </h3>
                      </div>
                      <Trophy className="mt-1 shrink-0 text-[#D4AF37]" size={22} />
                    </div>
                    {trophy.season && (
                      <div className="mt-4 border-t border-[#1E3250] pt-2 font-mono text-xs text-[#9BAAC2]">
                        Season: {trophy.season}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[#1E3250] bg-[#0F1C30] p-10 text-center text-[#9BAAC2]">
              <Trophy className="mx-auto mb-3 text-[#6B7E9B]" size={32} />
              <p className="font-bold text-[#F2F5FA]">A record still being written</p>
              <p className="mt-1 text-xs text-[#9BAAC2]">
                Honours and podium finishes will update as competitions conclude.
              </p>
            </div>
          )}
        </section>

        {/* SECTION H: 3D SHOWCASE & INSPECTION */}
        <section aria-label="3D Club Inspection">
          <GtexSceneViewport
            sceneId="facility_upgrade"
            compact
            enableSocialSalute
            title={`3D Match & Hangar Inspection · ${club.name}`}
            subtitle={`Visitor Experience · ${location || "Global GTEX Network"}`}
            badgeText="VERIFIED 3D STAGE"
            clubName={club.name}
            primaryColor={primary}
            secondaryColor={secondary}
            subjectName={`${club.name} Stadium & Facilities`}
            quote="Inspect this club's 3D facilities, pitch arena, and matchday presentation."
            stats={[
              { label: "Recorded Honours", value: `${trophies?.length || 0}`, accent: "#D4AF37" },
              {
                label: "Stadium Status",
                value: stadium?.level ? `Tier ${stadium.level}` : "Not rated",
                accent: "#22C58B",
              },
            ]}
          />
        </section>
      </div>

      {/* OWNER MODAL */}
      {ownerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#050B14]/90 p-4">
          <div className="relative w-full max-w-lg rounded-xl border border-[#D4AF37]/35 bg-[#0F1C30] p-6">
            <button
              type="button"
              onClick={() => setOwnerModalOpen(false)}
              className="absolute right-4 top-4 text-[#9BAAC2] hover:text-[#F2F5FA]"
            >
              <X size={20} />
            </button>

            <h2 className="gx-display text-2xl font-black uppercase text-[#F2F5FA]">
              {owner?.display_name || "Club Owner"}
            </h2>
            <p className="mt-0.5 text-xs text-[#D4AF37]">Owner Persona</p>

            <div className="mt-4 grid grid-cols-2 divide-x divide-[#1E3250] overflow-hidden rounded-lg border border-[#1E3250] bg-[#050B14] text-xs">
              <div className="p-3">
                <span className="text-[#9BAAC2]">Clubs Owned</span>
                <p className="gx-mono mt-0.5 text-base font-bold tabular-nums text-[#F2F5FA]">
                  {owner?.club_count || 1}
                </p>
              </div>
              <div className="p-3">
                <span className="text-[#9BAAC2]">Luxury Assets</span>
                <p className="gx-mono mt-0.5 text-base font-bold tabular-nums text-[#F2F5FA]">
                  {owner?.luxury_asset_count || 0}
                </p>
              </div>
            </div>

            {owner?.public_clubs && owner.public_clubs.length > 0 && (
              <div className="mt-4">
                <p className="mb-2 text-xs font-bold text-[#9BAAC2]">Public Club Portfolio</p>
                <div className="space-y-2">
                  {owner.public_clubs.map((c) => (
                    <Link
                      key={c.id}
                      to={`/club/${c.slug || c.id}`}
                      onClick={() => setOwnerModalOpen(false)}
                      className="flex items-center justify-between rounded-lg border border-[#1E3250] bg-[#050B14] p-2.5 text-xs text-[#F2F5FA] hover:border-[#D4AF37]/40"
                    >
                      <span className="font-bold">{c.name}</span>
                      <span className="text-[#9BAAC2]">{c.city || c.country_code}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setOwnerModalOpen(false)}
              className="gx-btn gx-btn-secondary mt-6 w-full text-xs"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* FOOTER */}
      <footer className="border-t border-[#1E3250] px-5 py-8 text-center text-xs text-[#6B7E9B]">
        GTEX · Public Club Dossier · Verified matchday identity, academy records, and honours.
      </footer>
    </main>
  );
}
