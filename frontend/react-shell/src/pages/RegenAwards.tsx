import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Crown, Medal, Trophy } from "lucide-react";
import { api } from "@/lib/api";
import { RegenCard } from "@/components/gtex/RegenCard";
import { PlayerDossier } from "@/components/gtex/PlayerDossier";
import { Loading } from "@/components/gtex/ui";
import { GtexSceneViewport } from "@/lib/3d/GtexSceneViewport";
import { toast } from "sonner";

export function RegenAwards() {
  const [selectedSeasonId, setSelectedSeasonId] = useState<string>("latest");
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);

  const { data: seasonsData } = useQuery({
    queryKey: ["regen-seasons"],
    queryFn: async () => {
      try {
        const { data } = await api.get("/regen-universe/seasons");
        return data?.items || [];
      } catch {
        return [];
      }
    },
  });

  const { data: awardsData, isLoading: loadingAwards } = useQuery({
    queryKey: ["regen-awards-results", selectedSeasonId],
    queryFn: async () => {
      try {
        const params: any = {};
        if (selectedSeasonId !== "latest") params.season_id = selectedSeasonId;
        const { data } = await api.get("/regen-universe/awards", { params });
        return data?.items || [];
      } catch {
        return [];
      }
    },
  });

  const awardList = awardsData || [];
  const primaryAward =
    awardList.find((a: any) => a.award?.code === "golden_regen" || a.award?.category === "overall") || awardList[0];
  const featuredWinner = primaryAward?.winners?.[0];

  return (
    <div className="space-y-8 p-4 sm:p-8" data-testid="regen-awards-screen">
      {/* Hall of Honours Ceremony Banner */}
      <section className="rounded-[10px] border border-[#D4AF37]/50 bg-[#0F1C30] p-6 sm:p-10">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-2xl space-y-2">
            <h1 className="gx-display flex items-center gap-3 text-4xl font-black uppercase leading-none tracking-tight text-[#F2F5FA] sm:text-5xl">
              <Crown className="h-8 w-8 shrink-0 text-[#D4AF37]" />
              <span>Annual Regen Awards Gala</span>
            </h1>
            <p className="text-sm text-[#9BAAC2]">
              GTEX Ballon d&apos;Or de Demain — honouring world football&apos;s most extraordinary simulated prodigies,
              record-breaking academy graduates, and tactical savants.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold text-[#9BAAC2]">Ceremony Season:</span>
            <select
              value={selectedSeasonId}
              onChange={(e) => setSelectedSeasonId(e.target.value)}
              className="gx-input max-w-[220px] border-[#D4AF37]/40 text-[#E8C766]"
              data-testid="awards-season-select"
            >
              <option value="latest">Season 2026/27 (Active)</option>
              {seasonsData?.map((s: any) => (
                <option key={s.id} value={s.id}>
                  Season {s.season_number} {s.is_active ? "(Current)" : "(Concluded)"}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* 3D World Player of the Year & Ballon d'Or Stage */}
      <GtexSceneViewport
        sceneId="world_gala"
        title={`3D GTEX Ballon d'Or de Demain · ${featuredWinner?.player_name || "No laureate filed"}`}
        subtitle="Monaco Theatre · Volumetric 3D Golden Globe Pedestal & Spotlight Sweep"
        badgeText="3D BALLON D'OR GALA"
        clubName={featuredWinner?.club_name || "Club not filed"}
        subjectName={featuredWinner?.player_name || "No laureate filed"}
        overallRating={Number(featuredWinner?.rating ?? 0)}
        quote={featuredWinner?.quote || ""}
        stats={[
          {
            label: "Gala Rank",
            value: featuredWinner?.rank == null ? "—" : `#${featuredWinner.rank}`,
            accent: "#D4AF37",
          },
          {
            label: "Award Score",
            value: featuredWinner?.ranking_score == null ? "—" : `${featuredWinner.ranking_score} PTS`,
            accent: "#22C58B",
          },
        ]}
      />

      {/* Featured Ceremony Spotlight Winner */}
      {featuredWinner ? (
        <section className="rounded-[10px] border border-[#D4AF37]/45 bg-[#0F1C30] p-6 sm:p-8">
          <div className="flex flex-col items-center justify-between gap-8 lg:flex-row">
            <div className="max-w-xl space-y-4 text-left">
              <div className="flex items-center gap-2 text-xs font-bold text-[#D4AF37]">
                <Trophy size={15} />
                <span>{primaryAward?.award?.name || "Golden Regen · World Player of the Year"}</span>
              </div>

              <h2 className="gx-display text-3xl font-black uppercase leading-tight text-[#F2F5FA] sm:text-5xl">
                {featuredWinner.player_name || featuredWinner.name}
              </h2>

              <p className="text-sm leading-relaxed text-[#9BAAC2]">
                {primaryAward?.award?.description ||
                  "Awarded to the most dominant U21 prospect across all continental competitions, scoring metrics, and match-engine performance."}
              </p>

              <div className="inline-grid grid-cols-2 divide-x divide-[#1E3250] overflow-hidden rounded-[10px] border border-[#1E3250] bg-[#050B14]">
                {featuredWinner.ranking_score != null && (
                  <div className="px-4 py-2.5">
                    <p className="text-[11px] font-semibold text-[#6B7E9B]">Gala Score</p>
                    <p className="gx-mono text-xl font-bold tabular-nums text-[#D4AF37]">
                      {featuredWinner.ranking_score.toFixed(1)} pts
                    </p>
                  </div>
                )}
                <div className="px-4 py-2.5">
                  <p className="text-[11px] font-semibold text-[#6B7E9B]">Ceremony Rank</p>
                  <p className="gx-mono text-xl font-bold tabular-nums text-[#22C58B]">#1 Laureate</p>
                </div>
              </div>

              {featuredWinner.player_id && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setSelectedPlayerId(featuredWinner.player_id)}
                    className="gx-btn gx-btn-gold px-6 py-2.5 text-xs"
                    data-testid="featured-winner-dossier-btn"
                  >
                    Inspect Laureate Dossier
                  </button>
                </div>
              )}
            </div>

            <div className="flex shrink-0 justify-center">
              <RegenCard
                name={featuredWinner.player_name || featuredWinner.name}
                rating={featuredWinner.rating}
                potential={featuredWinner.potential}
                position={featuredWinner.position}
                variant="full"
                onClick={() => featuredWinner.player_id && setSelectedPlayerId(featuredWinner.player_id)}
                testid="featured-winner-card"
              />
            </div>
          </div>
        </section>
      ) : (
        <section
          className="rounded-[10px] border border-[#D4AF37]/35 bg-[#0F1C30] p-8 text-center"
          data-testid="awards-balloting-banner"
        >
          <Trophy className="mx-auto mb-2 size-12 text-[#D4AF37]/70" />
          <h2 className="gx-display text-2xl font-black uppercase text-[#F2F5FA]">
            Ballon d&apos;Or Ceremony In Session
          </h2>
          <p className="mx-auto mt-1 max-w-lg text-sm text-[#9BAAC2]">
            Global jury deliberation is currently ongoing for this cycle. The laureates will be officially announced
            once season fixtures conclude.
          </p>
        </section>
      )}

      {/* Award Categories & Nominees Grid */}
      <section className="space-y-6">
        <div className="flex items-center justify-between border-b border-[#1E3250] pb-3">
          <div className="flex items-center gap-2">
            <Medal size={20} className="text-[#D4AF37]" />
            <h3 className="gx-display text-2xl font-black uppercase tracking-wide text-[#F2F5FA]">
              Ceremony Categories & Nominees
            </h3>
          </div>
          <span className="text-xs font-semibold text-[#9BAAC2]">Verified Canonical Honors</span>
        </div>

        {loadingAwards ? (
          <Loading label="Compiling certified jury results..." />
        ) : awardList.length > 0 ? (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3" data-testid="awards-category-grid">
            {awardList.map((item: any) => {
              const award = item.award || item;
              const winner = item.winners?.[0] || award.winner;
              const nominees: any[] = item.nominees || (winner ? [winner.player_name || winner.name] : []);
              return (
                <div
                  key={award.id || award.code || award.name}
                  className="space-y-4 rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-5 transition-colors hover:border-[#D4AF37]/50"
                >
                  <div className="flex items-start justify-between">
                    <span className="flex size-9 items-center justify-center rounded-[8px] border border-[#D4AF37]/35 bg-[#050B14] text-[#D4AF37]">
                      <Medal size={18} />
                    </span>
                    <span className="rounded border border-[#D4AF37]/35 bg-[#D4AF37]/10 px-2.5 py-0.5 text-[10px] font-bold text-[#E8C766]">
                      {winner ? "Honoured" : "Nominees Finalised"}
                    </span>
                  </div>

                  <div>
                    <h4 className="gx-display text-xl font-bold uppercase text-[#F2F5FA]">{award.name}</h4>
                    <p className="mt-1 text-xs text-[#9BAAC2]">
                      {award.description || award.criteria || "Official category honour."}
                    </p>
                  </div>

                  {winner && (
                    <div className="border-t border-[#1E3250] pt-3">
                      <p className="mb-2 text-[11px] font-semibold text-[#D4AF37]">Category Winner</p>
                      <RegenCard
                        name={winner.player_name || winner.name}
                        rating={winner.rating || winner.overall}
                        position={winner.position}
                        variant="compact"
                        onClick={() => winner.player_id && setSelectedPlayerId(winner.player_id)}
                      />
                    </div>
                  )}

                  {nominees.length > 0 && (
                    <div className="border-t border-[#1E3250] pt-3">
                      <p className="mb-1.5 text-[11px] font-semibold text-[#6B7E9B]">Final Nominees</p>
                      <ul className="space-y-1 text-xs text-[#9BAAC2]">
                        {nominees.map((nom: any, i: number) => {
                          const nomName = typeof nom === "string" ? nom : nom.player_name || nom.name;
                          return (
                            <li key={i} className="flex items-center gap-1.5 text-[11px]">
                              <span className="size-1 rounded-full bg-[#6B7E9B]" />
                              <span className={i === 0 && winner ? "font-bold text-[#E8C766]" : ""}>{nomName}</span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div
            className="rounded-[10px] border border-dashed border-[#2E4A73] bg-[#0F1C30] p-12 text-center"
            data-testid="awards-empty-state"
          >
            <Trophy className="mx-auto mb-3 size-10 text-[#D4AF37]/60" />
            <p className="gx-display text-xl font-bold uppercase text-[#F2F5FA]">Ceremony balloting in progress</p>
            <p className="mt-1 text-sm text-[#9BAAC2]">
              Honours and category laureates will be verified at the conclusion of active competitive play.
            </p>
          </div>
        )}
      </section>

      {/* Deep Dossier Modal */}
      {selectedPlayerId && (
        <PlayerDossier
          playerId={selectedPlayerId}
          onClose={() => setSelectedPlayerId(null)}
          onAddToWatchlist={() => toast.success("Added laureate to transfer shortlist.")}
          onMakeOffer={(id) => {
            setSelectedPlayerId(null);
            toast.info(`Preparing transfer offer for laureate ${id}.`);
          }}
        />
      )}
    </div>
  );
}
export default RegenAwards;
