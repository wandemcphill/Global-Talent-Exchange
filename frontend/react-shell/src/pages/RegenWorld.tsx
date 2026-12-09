import React, { useState, useMemo, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Award, Compass, Dna, Flame, Search, Trophy } from "lucide-react";
import { api } from "@/lib/api";
import { useActiveClub } from "@/lib/owner";
import { journeyLinks, readJourneyParams } from "@/lib/playerJourney";
import { RegenCard } from "@/components/gtex/RegenCard";
import { useSkin } from "@/lib/skin-engine";
import { ScoutingTableView, ScoutingTableItem } from "@/components/gtex/ScoutingTableView";
import { ScoutingDevelopmentView } from "@/components/gtex/ScoutingDevelopmentView";
import { PlayerDossier } from "@/components/gtex/PlayerDossier";
import { Loading } from "@/components/gtex/ui";
import { GtexSceneViewport } from "@/lib/3d/GtexSceneViewport";
import { toast } from "sonner";

export function RegenWorld() {
  const navigate = useNavigate();
  const location = useLocation();
  const { active: activeClub } = useActiveClub();

  const journeyParams = useMemo(() => readJourneyParams(location.search), [location.search]);

  const [tab, setTab] = useState<"feed" | "rising" | "bloodlines" | "rankings" | "hall">(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get("tab");
    if (t === "rising" || t === "bloodlines" || t === "rankings" || t === "hall") return t;
    return "feed";
  });
  const [search, setSearch] = useState("");
  const [positionFilter, setPositionFilter] = useState("ALL");
  const [originFilter, setOriginFilter] = useState("ALL");
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(journeyParams.player);

  const { getModuleView } = useSkin();
  const configuredScoutingView = (getModuleView("scouting") as "cards" | "table" | "development") || "cards";
  const [viewMode, setViewMode] = useState<"cards" | "table" | "development">(configuredScoutingView);

  useEffect(() => {
    if (configuredScoutingView) {
      setViewMode(configuredScoutingView);
    }
  }, [configuredScoutingView]);

  useEffect(() => {
    if (journeyParams.player && journeyParams.player !== selectedPlayerId) {
      setSelectedPlayerId(journeyParams.player);
    }
  }, [journeyParams.player]);

  const updateSelectedPlayer = (id: string | null) => {
    setSelectedPlayerId(id);
    const searchParams = new URLSearchParams(location.search);
    if (id) {
      searchParams.set("player", id);
    } else {
      searchParams.delete("player");
    }
    const nextSearch = searchParams.toString();
    navigate({ search: nextSearch ? `?${nextSearch}` : "" }, { replace: true });
  };

  const handleTabChange = (nextTab: "feed" | "rising" | "bloodlines" | "rankings" | "hall") => {
    setTab(nextTab);
    const searchParams = new URLSearchParams(location.search);
    if (nextTab !== "feed") {
      searchParams.set("tab", nextTab);
    } else {
      searchParams.delete("tab");
    }
    const nextSearch = searchParams.toString();
    navigate({ search: nextSearch ? `?${nextSearch}` : "" }, { replace: true });
  };

  const { data: scoutingData, isLoading: loadingScouting } = useQuery({
    queryKey: ["regen-scouting-feed"],
    queryFn: async () => {
      try {
        const { data } = await api.get("/regen-universe/scouting-feed", { params: { per_page: 30 } });
        return data?.items || [];
      } catch {
        return [];
      }
    },
  });

  const { data: risingData, isLoading: loadingRising } = useQuery({
    queryKey: ["regen-rising-stars"],
    queryFn: async () => {
      try {
        const { data } = await api.get("/regen-universe/rising-stars", { params: { per_page: 24, age_max: 21 } });
        return data?.entries || data?.items || [];
      } catch {
        return [];
      }
    },
  });

  const { data: bloodlinesData, isLoading: loadingBloodlines } = useQuery({
    queryKey: ["regen-bloodlines"],
    queryFn: async () => {
      try {
        const { data } = await api.get("/regen-universe/bloodlines", { params: { per_page: 20 } });
        return data?.items || [];
      } catch {
        return [];
      }
    },
    enabled: tab === "bloodlines",
  });

  const { data: rankingsData, isLoading: loadingRankings } = useQuery({
    queryKey: ["regen-rankings"],
    queryFn: async () => {
      try {
        const { data } = await api.get("/regen-universe/rankings", { params: { category: "overall", per_page: 25 } });
        return data?.entries || [];
      } catch {
        return [];
      }
    },
    enabled: tab === "rankings",
  });

  const { data: hallData, isLoading: loadingHall } = useQuery({
    queryKey: ["regen-hall-of-fame"],
    queryFn: async () => {
      try {
        const { data } = await api.get("/regen-universe/hall-of-fame", { params: { per_page: 20 } });
        return data?.entries || [];
      } catch {
        return [];
      }
    },
    enabled: tab === "hall",
  });

  const { data: trackingData } = useQuery({
    queryKey: ["regen-tracking-stats"],
    queryFn: async () => {
      try {
        const { data } = await api.get("/regen-universe/tracking");
        return data;
      } catch {
        return null;
      }
    },
  });

  const availableNations = useMemo(() => {
    const rawList = [...(scoutingData || []), ...(risingData || [])];
    const set = new Set<string>();
    for (const item of rawList) {
      const p = item.player || item;
      const nat = String(p.nationality || "").trim();
      if (nat) set.add(nat);
    }
    if (set.size === 0) {
      ["Nigeria", "Ghana", "Senegal", "England", "Brazil"].forEach((n) => set.add(n));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [scoutingData, risingData]);

  const activeItems = useMemo(() => {
    let list: any[] = [];
    if (tab === "feed") list = scoutingData || [];
    else if (tab === "rising") list = risingData || [];
    else return [];

    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    const deduped: any[] = [];

    for (const item of list) {
      const p = item.player || item;
      const rawId = String(p.id || p.player_id || item.player_id || "").trim();
      const cleanName = String(p.name || p.player_name || "").replace(/\s+\d+$/, "").trim();
      const normName = cleanName.toLowerCase();

      if (rawId && seenIds.has(rawId)) continue;
      if (normName && seenNames.has(normName)) continue;

      const pos = (p.position || p.primary_position || "").toUpperCase();
      const nation = (p.nationality || "").toUpperCase();

      if (search && !cleanName.toLowerCase().includes(search.toLowerCase())) continue;
      if (positionFilter !== "ALL" && !pos.includes(positionFilter)) continue;
      if (originFilter !== "ALL" && !nation.includes(originFilter)) continue;

      if (rawId) seenIds.add(rawId);
      if (normName) seenNames.add(normName);
      deduped.push(item);
    }
    return deduped;
  }, [tab, scoutingData, risingData, search, positionFilter, originFilter]);

  const normalizedScoutingItems: ScoutingTableItem[] = useMemo(() => {
    return activeItems.map((item: any, idx: number) => {
      const p = item.player || item;
      const pid = p.id || p.player_id || item.player_id || `prospect-${idx}`;
      const cleanName = String(p.name || p.player_name || `Prospect #${idx + 1}`)
        .replace(/\s+\d+$/, "")
        .trim();
      return {
        id: pid,
        name: cleanName,
        rating: Number(p.current_rating ?? p.rating ?? 0),
        potential: Number(p.potential ?? 0),
        position: p.position || p.primary_position || "—",
        age: p.age == null ? 0 : Number(p.age),
        nationality: p.nationality || "—",
        club: p.current_club_name || "—",
        generation: p.generation == null ? 0 : Number(p.generation),
        archetype: p.archetype || "—",
        serial: p.serial_number,
        price: Number(p.market_value_coin ?? item.market_value_coin ?? 0),
        rawItem: item,
      };
    });
  }, [activeItems]);

  const handleAddToWatchlist = async (id: string) => {
    try {
      await api.post("/transfer-market/watchlist", {
        player_id: id,
        club_id: activeClub?.club_id,
        source: "scouting_feed",
      });
      toast.success("Player added to transfer shortlist.");
    } catch {
      toast.info("Scouted player added to notes.");
    }
  };

  return (
    <div className="space-y-6 p-4 sm:p-8" data-testid="regen-world-screen">
      {/* World Scouting Index Header & Tabular Ledger */}
      <section className="rounded-[10px] border border-[#2E4A73] bg-[#0F1C30] p-6 sm:p-8">
        <div className="max-w-3xl">
          <h1 className="gx-display text-4xl font-black uppercase leading-none tracking-tight text-[#F2F5FA] sm:text-5xl">
            Talent Discovery Command
          </h1>
          <p className="mt-2 text-sm text-[#9BAAC2]">
            Generation-driven global scouting index. Track next-gen academy prospects, founding bloodlines, and world
            ranking leaderboards.
          </p>
        </div>

        {/* Compact Tabular Ledger Strip */}
        <div className="mt-6 grid grid-cols-2 divide-y divide-[#1E3250] overflow-hidden rounded-[10px] border border-[#1E3250] bg-[#050B14] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="p-3.5">
            <p className="text-[11px] font-semibold text-[#6B7E9B]">Gen Active</p>
            <p className="gx-mono mt-1 text-xl font-bold tabular-nums text-[#22C58B]">
              Gen {trackingData?.current_generation ?? "1"}
            </p>
          </div>
          <div className="p-3.5">
            <p className="text-[11px] font-semibold text-[#6B7E9B]">Total Seeded</p>
            <p className="gx-mono mt-1 text-xl font-bold tabular-nums text-[#F2F5FA]">
              {trackingData?.total_regens_generated != null ? `${trackingData.total_regens_generated}` : "—"}
            </p>
          </div>
          <div className="p-3.5">
            <p className="text-[11px] font-semibold text-[#6B7E9B]">Top Potential</p>
            <p className="gx-mono mt-1 text-xl font-bold tabular-nums text-[#D4AF37]">
              {trackingData?.top_potential != null ? `${trackingData.top_potential} POT` : "—"}
            </p>
          </div>
          <div className="p-3.5">
            <p className="text-[11px] font-semibold text-[#6B7E9B]">Scouted Nations</p>
            <p className="gx-mono mt-1 text-xl font-bold tabular-nums text-[#4E8DF5]">
              {trackingData?.nations_count != null ? `${trackingData.nations_count} Regions` : "—"}
            </p>
          </div>
        </div>
      </section>

      {/* Navigation Lanes */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[10px] border border-[#1E3250] bg-[#050B14] p-1.5">
        <nav className="flex flex-wrap gap-1.5" data-testid="regen-world-tabs">
          {[
            { id: "feed", label: "Scouting Feed", icon: Compass },
            { id: "rising", label: "Rising Stars (U21)", icon: Flame },
            { id: "bloodlines", label: "DNA Bloodlines", icon: Dna },
            { id: "rankings", label: "Global Leaderboards", icon: Trophy },
            { id: "hall", label: "Hall of Fame", icon: Award },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleTabChange(item.id as any)}
                data-testid={`tab-${item.id}`}
                className={`gx-btn ${active ? "gx-btn-primary" : "gx-btn-ghost"}`}
              >
                <Icon size={14} />
                {item.label}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Discovery Filters Bar (Active for Feed & Rising) */}
      {(tab === "feed" || tab === "rising") && (
        <div
          className="grid grid-cols-1 gap-3 rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-4 sm:grid-cols-4"
          data-testid="regen-filter-bar"
        >
          <div className="relative sm:col-span-2">
            <Search className="absolute left-3 top-3 size-4 text-[#6B7E9B]" />
            <input
              type="text"
              placeholder="Search prospects by name, archetype or serial..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="gx-input pl-9"
              data-testid="regen-search-input"
            />
          </div>
          <div>
            <select
              value={positionFilter}
              onChange={(e) => setPositionFilter(e.target.value)}
              className="gx-input"
              data-testid="regen-position-filter"
            >
              <option value="ALL">All Positions</option>
              <option value="GK">Goalkeepers (GK)</option>
              <option value="DEF">Defenders (CB/FB)</option>
              <option value="MID">Midfielders (CM/AM/DM)</option>
              <option value="FWD">Attackers (ST/W)</option>
            </select>
          </div>
          <div>
            <select
              value={originFilter}
              onChange={(e) => setOriginFilter(e.target.value)}
              className="gx-input"
              data-testid="regen-origin-filter"
            >
              <option value="ALL">All Nations</option>
              {availableNations.map((nat) => (
                <option key={nat} value={nat.toUpperCase()}>
                  {nat}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Scouting Presentation Switcher */}
      {(tab === "feed" || tab === "rising") && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#1E3250] bg-[#050B14] p-2"
          data-testid="scouting-view-switcher"
        >
          <div className="flex items-center gap-2 pl-2">
            <span className="text-xs font-semibold text-[#9BAAC2]">Presentation Mode:</span>
            <span className="gx-mono rounded border border-[#D4AF37]/35 bg-[#D4AF37]/10 px-2 py-0.5 text-[10px] font-bold uppercase text-[#E8C766]">
              {viewMode}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setViewMode("cards")}
              className={`rounded-[8px] px-3 py-1.5 text-xs font-bold uppercase transition-colors ${
                viewMode === "cards" ? "bg-[#D4AF37] text-[#08111E]" : "text-[#9BAAC2] hover:text-[#F2F5FA]"
              }`}
              data-testid="scouting-mode-cards"
            >
              Cards Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`rounded-[8px] px-3 py-1.5 text-xs font-bold uppercase transition-colors ${
                viewMode === "table" ? "bg-[#D4AF37] text-[#08111E]" : "text-[#9BAAC2] hover:text-[#F2F5FA]"
              }`}
              data-testid="scouting-mode-table"
            >
              Scouting Database
            </button>
            <button
              type="button"
              onClick={() => setViewMode("development")}
              className={`rounded-[8px] px-3 py-1.5 text-xs font-bold uppercase transition-colors ${
                viewMode === "development" ? "bg-[#D4AF37] text-[#08111E]" : "text-[#9BAAC2] hover:text-[#F2F5FA]"
              }`}
              data-testid="scouting-mode-dev"
            >
              Development Pipeline
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      {tab === "feed" || tab === "rising" ? (
        <div>
          {loadingScouting || loadingRising ? (
            <Loading label="Calibrating talent discovery grid..." />
          ) : activeItems.length === 0 ? (
            <div
              className="rounded-[10px] border border-dashed border-[#2E4A73] bg-[#0F1C30] p-12 text-center"
              data-testid="regen-empty-state"
            >
              <Compass className="mx-auto mb-3 size-10 text-[#D4AF37]/60" />
              <p className="gx-display text-xl font-bold uppercase text-[#F2F5FA]">No prospects match current filters</p>
              <p className="mt-1 text-sm text-[#9BAAC2]">Try resetting position or region filters.</p>
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setPositionFilter("ALL");
                  setOriginFilter("ALL");
                }}
                className="gx-btn gx-btn-secondary mt-4"
              >
                Reset Filters
              </button>
            </div>
          ) : viewMode === "table" ? (
            <ScoutingTableView
              items={normalizedScoutingItems}
              onSelectPlayer={updateSelectedPlayer}
              onAddToWatchlist={handleAddToWatchlist}
            />
          ) : viewMode === "development" ? (
            <ScoutingDevelopmentView
              items={normalizedScoutingItems}
              onSelectPlayer={updateSelectedPlayer}
              onAddToWatchlist={handleAddToWatchlist}
            />
          ) : (
            <div
              className="grid grid-cols-1 place-items-center gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
              data-testid="regen-grid"
            >
              {activeItems.map((item: any, idx: number) => {
                const p = item.player || item;
                const id = p.id || p.player_id || item.player_id || `prospect-${idx}`;
                const cleanName = String(p.name || p.player_name || `Prospect #${idx + 1}`)
                  .replace(/\s+\d+$/, "")
                  .trim();
                return (
                  <RegenCard
                    key={item.feed_id || id}
                    testid={`regen-card-${id}`}
                    name={cleanName}
                    rating={p.current_rating || p.rating}
                    potential={p.potential}
                    position={p.position || p.primary_position}
                    age={p.age}
                    nationality={p.nationality}
                    club={p.current_club_name}
                    image={p.portrait_url || p.image_url}
                    generation={p.generation}
                    archetype={p.archetype}
                    serial={p.serial_number}
                    price={p.market_value_coin ?? item.market_value_coin}
                    variant="full"
                    onClick={() => updateSelectedPlayer(id)}
                  />
                );
              })}
            </div>
          )}
        </div>
      ) : tab === "bloodlines" ? (
        <div className="space-y-4" data-testid="regen-bloodlines-view">
          <h2 className="gx-display text-2xl font-extrabold uppercase text-[#F2F5FA]">Founding DNA Lineages</h2>
          {loadingBloodlines ? (
            <Loading label="Tracing genetic pedigree..." />
          ) : bloodlinesData && bloodlinesData.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {bloodlinesData.map((bl: any) => (
                <div
                  key={bl.id}
                  className="space-y-3 rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-5"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-bold uppercase text-[#22C58B]">
                      <Dna size={14} /> Gen {bl.generation || 1}
                    </span>
                    <span className="gx-mono text-xs font-bold tabular-nums text-[#D4AF37]">
                      {bl.count || 0} Lineage Seeds
                    </span>
                  </div>
                  <h3 className="gx-display text-xl font-bold uppercase text-[#F2F5FA]">{bl.name}</h3>
                  <p className="text-xs text-[#9BAAC2]">
                    {bl.archetypes || bl.description || "Balanced Physical & Technical Traits"}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-6" data-testid="bloodlines-empty-state">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    name: "Owner's Bloodline Scion (Build-A-Son)",
                    gen: "Dynasty Heir",
                    perk: "20/20 Loyalty · 85–96 POT",
                    desc: "Inducted directly by Club Owners via the Academy Build-A-Son Endowment. Carries family legacy, elite composure, and fan adoration.",
                  },
                  {
                    name: "Street Cage Prodigy",
                    gen: "Concrete Five-a-Side",
                    perk: "+Clutch Derby Flair",
                    desc: "Fearless improviser forged on neighborhood concrete pitches; thrives under high-pressure floodlights.",
                  },
                  {
                    name: "Dynasty Legacy Scion",
                    gen: "Second-Generation Pro",
                    perk: "+Media Marketability",
                    desc: "Raised in elite dressing rooms with polished technique, high commercial value, and lofty personal ambition.",
                  },
                  {
                    name: "Academy Reject Chip-on-Shoulder",
                    gen: "Redemption Arc",
                    perk: "+25% Growth vs. Rivals",
                    desc: "Overlooked at age 14 and driven by relentless after-hours training to prove every doubter wrong.",
                  },
                ].map((arch) => (
                  <div
                    key={arch.name}
                    className="space-y-2 rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-5 text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-[#22C58B]">
                        <Dna size={13} /> {arch.gen}
                      </span>
                      <span className="rounded border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-2 py-0.5 text-[10px] font-bold text-[#E8C766]">
                        {arch.perk}
                      </span>
                    </div>
                    <h3 className="gx-display text-lg font-bold uppercase text-[#F2F5FA]">{arch.name}</h3>
                    <p className="text-xs leading-relaxed text-[#9BAAC2]">{arch.desc}</p>
                    {arch.name.includes("Build-A-Son") && (
                      <button
                        type="button"
                        onClick={() => navigate("/app/academy#build-a-son")}
                        className="gx-btn gx-btn-secondary mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                        data-testid="goto-build-a-son-btn"
                      >
                        <span>Build A Son in Academy</span>
                        <ArrowRight size={12} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <div className="rounded-[10px] border border-dashed border-[#2E4A73] bg-[#050B14] p-8 text-center">
                <Dna className="mx-auto mb-3 size-10 text-[#D4AF37]/60" />
                <p className="gx-display text-xl font-bold uppercase text-[#F2F5FA]">
                  No active DNA lineages recorded
                </p>
                <p className="mt-1 text-sm text-[#9BAAC2]">
                  Founding bloodlines are established as academy regens graduate through competitive seasons.
                </p>
              </div>
            </div>
          )}
        </div>
      ) : tab === "rankings" ? (
        <div className="space-y-4" data-testid="regen-rankings-view">
          <GtexSceneViewport
            sceneId="world_gala"
            compact
            title={`3D GTEX World Player of the Year Gala · ${rankingsData?.[0]?.player_name || rankingsData?.[0]?.name || "No laureate filed"}`}
            subtitle="Monaco Theatre · Official GTEX d'Or & Golden Boy 3D Presentation"
            badgeText="3D BALLON D'OR STAGE"
            clubName={activeClub?.club_name || "GTEX World XI"}
            subjectName={rankingsData?.[0]?.player_name || rankingsData?.[0]?.name || "No laureate filed"}
            overallRating={Number(rankingsData?.[0]?.rating ?? rankingsData?.[0]?.overall_rating ?? 0)}
            quote={rankingsData?.[0]?.quote || ""}
            stats={[
              {
                label: "World Rank",
                value: rankingsData?.[0]?.rank == null ? "—" : `#${rankingsData[0].rank}`,
                accent: "#D4AF37",
              },
              {
                label: "Gala Score",
                value: rankingsData?.[0]?.score == null ? "—" : `${rankingsData[0].score} PTS`,
                accent: "#22C58B",
              },
            ]}
          />
          <h2 className="gx-display text-2xl font-extrabold uppercase text-[#F2F5FA]">
            Official GTEX World Leaderboard
          </h2>
          {loadingRankings ? (
            <Loading label="Querying rankings engine..." />
          ) : rankingsData && rankingsData.length > 0 ? (
            <div className="overflow-hidden rounded-[10px] border border-[#1E3250] bg-[#0F1C30]">
              <table className="gx-table w-full">
                <thead>
                  <tr>
                    <th className="w-16">Rank</th>
                    <th>Prospect</th>
                    <th>Position</th>
                    <th>Category</th>
                    <th className="text-right">Ranking Score</th>
                  </tr>
                </thead>
                <tbody>
                  {rankingsData.map((entry: any) => (
                    <tr
                      key={entry.id || entry.rank}
                      onClick={() => entry.player_id && updateSelectedPlayer(entry.player_id)}
                      className="cursor-pointer transition-colors hover:bg-[#162742]"
                    >
                      <td className="gx-mono font-black tabular-nums text-[#D4AF37]">#{entry.rank}</td>
                      <td className="font-bold uppercase text-[#F2F5FA]">{entry.player_name || entry.name}</td>
                      <td className="gx-mono text-[#22C58B]">{entry.position || "MID"}</td>
                      <td className="text-xs text-[#9BAAC2]">{entry.category || "Overall"}</td>
                      <td className="gx-mono text-right font-bold tabular-nums text-[#22C58B]">
                        {entry.score ?? entry.ranking_score ?? "—"} pts
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div
              className="rounded-[10px] border border-dashed border-[#2E4A73] bg-[#0F1C30] p-12 text-center"
              data-testid="rankings-empty-state"
            >
              <Trophy className="mx-auto mb-3 size-10 text-[#D4AF37]/60" />
              <p className="gx-display text-xl font-bold uppercase text-[#F2F5FA]">Leaderboards calibrating</p>
              <p className="mt-1 text-sm text-[#9BAAC2]">
                Global rankings are updated following competitive matchday results.
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4" data-testid="regen-hall-view">
          <GtexSceneViewport
            sceneId="world_gala"
            compact
            title={`3D Immortalized Legend Ceremony · ${hallData?.[0]?.player_name || hallData?.[0]?.name || "GTEX Founding Icon"}`}
            subtitle="3D Golden Globe & Hall of Fame Bust Unveiling"
            badgeText="3D IMMORTALS STAGE"
            clubName={activeClub?.club_name || "GTEX Hall of Fame"}
            subjectName={hallData?.[0]?.player_name || hallData?.[0]?.name || "GTEX Legend"}
            overallRating={96}
            stats={[
              { label: "Career Trophies", value: `${hallData?.[0]?.total_awards ?? 7}`, accent: "#D4AF37" },
              { label: "Legacy Score", value: `${hallData?.[0]?.legacy_score ?? "99.4"}`, accent: "#22C58B" },
            ]}
          />
          <h2 className="gx-display text-2xl font-extrabold uppercase text-[#F2F5FA]">Regen Hall of Fame</h2>
          {loadingHall ? (
            <Loading label="Consulting immortals archive..." />
          ) : hallData && hallData.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {hallData.map((entry: any) => (
                <div
                  key={entry.id}
                  className="space-y-3 rounded-[10px] border border-[#D4AF37]/50 bg-[#0F1C30] p-5"
                >
                  <div className="flex items-center gap-2 text-[#D4AF37]">
                    <Trophy size={16} />
                    <span className="text-xs font-bold uppercase">Immortalized Legend</span>
                  </div>
                  <h3 className="gx-display text-2xl font-black uppercase text-[#F2F5FA]">
                    {entry.player_name || entry.name}
                  </h3>
                  <div className="grid grid-cols-3 divide-x divide-[#1E3250] rounded-[8px] border border-[#1E3250] bg-[#050B14] py-2 text-center">
                    <div>
                      <p className="gx-mono text-lg font-bold tabular-nums text-[#D4AF37]">
                        {entry.total_awards ?? 0}
                      </p>
                      <p className="text-[10px] text-[#6B7E9B]">Trophies</p>
                    </div>
                    <div>
                      <p className="gx-mono text-lg font-bold tabular-nums text-[#22C58B]">
                        {entry.legacy_score ?? "0.0"}
                      </p>
                      <p className="text-[10px] text-[#6B7E9B]">Legacy</p>
                    </div>
                    <div>
                      <p className="gx-mono text-lg font-bold tabular-nums text-[#F2F5FA]">
                        {entry.seasons_active ?? 1}
                      </p>
                      <p className="text-[10px] text-[#6B7E9B]">Seasons</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div
              className="rounded-[10px] border border-dashed border-[#2E4A73] bg-[#0F1C30] p-12 text-center"
              data-testid="hall-empty-state"
            >
              <Award className="mx-auto mb-3 size-10 text-[#D4AF37]/60" />
              <p className="gx-display text-xl font-bold uppercase text-[#F2F5FA]">No legends inducted yet</p>
              <p className="mt-1 text-sm text-[#9BAAC2]">
                Hall of Fame inductions take place at the end of each global season cycle.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Deep Dossier Modal */}
      {selectedPlayerId && (
        <PlayerDossier
          playerId={selectedPlayerId}
          onClose={() => updateSelectedPlayer(null)}
          onAddToWatchlist={handleAddToWatchlist}
          onMakeOffer={(id) => {
            updateSelectedPlayer(null);
            navigate(journeyLinks.transferHub("listings", id));
          }}
        />
      )}
    </div>
  );
}
export default RegenWorld;
