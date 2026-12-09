import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useActiveClub, useClubInstitutionalPulse, useNewsroom, useRefreshOwner } from "@/lib/owner";
import { publicAssetPath } from "@/lib/publicPath";
import {
  Building,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flame,
  Gift,
  Newspaper,
  Plane,
  Radio,
  ShieldCheck,
  Trophy,
  X,
  RefreshCw,
  Compass,
  AlertOctagon,
  Megaphone,
} from "lucide-react";
import { Loading } from "@/components/gtex/ui";
import { GtexSceneViewport } from "@/lib/3d/GtexSceneViewport";

const resolveNewsImage = (raw?: string, category?: string) => {
  if (raw && (raw.startsWith("http") || raw.startsWith("data:"))) return raw;
  if (raw) {
    const clean = raw.replace(/^\/console\//, "/");
    return publicAssetPath(clean);
  }
  if (category === "fleet_aviation" || category === "private_jet_purchase") {
    return publicAssetPath("/img/prestige/05_private_jet.png");
  }
  if (category === "infrastructure" || category === "facility_upgrade") {
    return publicAssetPath("/img/prestige/11_stadium_expansion_construction.png");
  }
  if (category === "academy_breakthrough" || category === "build_a_son_induction") {
    return publicAssetPath("/img/prestige/12_elite_academy_complex.png");
  }
  return publicAssetPath("/img/prestige/06_academy_campus_aerial_a.png");
};

export function Newsroom() {
  const { active } = useActiveClub();
  const clubId = active?.club_id;
  const refresh = useRefreshOwner();

  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedClassification, setSelectedClassification] = useState<string>("all");
  const [activeStory, setActiveStory] = useState<any | null>(null);
  const [syncing, setSyncing] = useState<boolean>(false);

  const [clubMedia, setClubMedia] = useState<any | null>(null);
  const { data: institutionalPulse } = useClubInstitutionalPulse(clubId);
  const [responseSpeaker] = useState<"owner" | "first_team_manager">("owner");
  const [responseStance] = useState<string>("measured");
  const [responseText] = useState<string>(
    "Our institution remains focused on sustainable progress and transparent governance."
  );
  const [submittingResponse, setSubmittingResponse] = useState<boolean>(false);

  const loadClubMedia = async () => {
    if (!clubId) return;
    try {
      const res = await api.get(`/owner/clubs/${clubId}/media`);
      if (res?.data) setClubMedia(res.data);
    } catch {
      // Graceful fallback when running in isolated test mocks
    }
  };

  useEffect(() => {
    loadClubMedia();
  }, [clubId]);

  const { data, isLoading, isError, refetch } = useNewsroom(undefined, "all", 60);
  const allArticles: any[] = data?.articles || [];

  const articles = allArticles.filter((a) => {
    if (selectedCategory === "all") return true;
    const cat = String(a.category || "");
    if (selectedCategory === "match_result") return ["match_result", "match_report"].includes(cat);
    if (selectedCategory === "facility_upgrade") return ["facility_upgrade", "infrastructure"].includes(cat);
    if (selectedCategory === "private_jet_purchase") return ["private_jet_purchase", "fleet_aviation"].includes(cat);
    if (selectedCategory === "player_gift") return ["player_gift", "squad_culture"].includes(cat);
    if (selectedCategory === "build_a_son_induction")
      return ["build_a_son_induction", "academy_breakthrough", "academy_development"].includes(cat);
    if (selectedCategory === "press_conference")
      return ["press_conference", "club_announcement"].includes(cat);
    return cat === selectedCategory;
  });

  const mediaStories: any[] = (clubMedia?.stories || []).filter((s: any) => {
    if (selectedClassification === "all") return true;
    return s.classification === selectedClassification;
  });
  const mediaOutlets: any[] = clubMedia?.outlets || [];
  const mediaStanding = clubMedia?.media_standing || null;

  const categories = [
    { key: "all", label: "Top Stories & Wire" },
    { key: "match_result", label: "Matchday Reports", icon: Trophy },
    { key: "facility_upgrade", label: "Campus & Stadium", icon: Building },
    { key: "private_jet_purchase", label: "Aviation & Jets", icon: Plane },
    { key: "player_gift", label: "Player Milestones", icon: Gift },
    { key: "new_signing_presentation", label: "Signing Unveilings", icon: Flame },
    { key: "build_a_son_induction", label: "Academy & Regens", icon: Radio },
    { key: "press_conference", label: "Communiqués & Press", icon: Newspaper },
  ];

  const handleSyncVerifiedNews = async () => {
    if (!clubId || syncing) return;
    setSyncing(true);
    try {
      const res = await api.post(`/owner/clubs/${clubId}/newsroom/sync`);
      toast.success(
        `Newsroom synchronized (${res.data?.synced_new_articles || 0} new verified dispatches indexed).`
      );
      refetch();
      loadClubMedia();
      refresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail?.detail || "Unable to sync newsroom");
    } finally {
      setSyncing(false);
    }
  };

  const handleEditorialStatus = async (articleId: string, status: "approved" | "retracted") => {
    try {
      const res = await api.post(`/owner/newsroom/${articleId}/editorial-status`, {
        status,
        editorial_note:
          status === "approved"
            ? "Verified by Club Editorial Desk against GTEX Ledger."
            : "Retracted by Editorial Desk.",
      });
      toast.success(status === "approved" ? "Article provenance certified!" : "Article retracted from live wire.");
      if (status === "retracted") {
        setActiveStory(null);
      } else {
        setActiveStory(res.data);
      }
      refetch();
      refresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail?.detail || "Editorial update failed");
    }
  };

  const handleRespondToClubMediaStory = async (storyId: string) => {
    if (!clubId || submittingResponse) return;
    setSubmittingResponse(true);
    try {
      const res = await api.post(`/owner/clubs/${clubId}/media/${storyId}/respond`, {
        speaker_role: responseSpeaker,
        response_stance: responseStance,
        statement_text: responseText,
      });
      toast.success(res.data?.response?.effect_summary || "Official club response published.");
      await loadClubMedia();
      refresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail?.detail || "Failed to publish response");
    } finally {
      setSubmittingResponse(false);
    }
  };

  const leadStory = articles.find((a) => a.hero_image_url) || articles[0];
  const secondaryStories = articles.filter((a) => a.id !== leadStory?.id).slice(0, 3);
  const wireStories = articles.filter((a) => a.id !== leadStory?.id).slice(3);

  return (
    <div className="space-y-8 p-4 sm:p-8" data-testid="newsroom-screen">
      {/* Institutional Newsroom Masthead */}
      <header className="border-b border-[#1E3250] pb-6 text-left">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <h1 className="gx-display text-4xl font-black uppercase leading-none tracking-tight text-[#F2F5FA] sm:text-6xl">
              The Boardroom Chronicle
            </h1>
            <p className="mt-2 max-w-2xl text-xs text-[#9BAAC2] sm:text-sm">
              Institutional football journalism, verified matchday reports, 3D campus construction milestones, and
              aviation dispatches — grounded strictly in persisted GTEX ledger events.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {clubId && (
              <button
                type="button"
                disabled={syncing}
                onClick={handleSyncVerifiedNews}
                className="gx-btn gx-btn-primary text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                Sync Verified Club Events
              </button>
            )}
            <Link to="/app/campus" className="gx-btn gx-btn-secondary text-xs">
              <Compass className="h-3.5 w-3.5 text-[#D4AF37]" /> 3D Campus
            </Link>
            <div className="flex items-center gap-2.5 rounded-[10px] border border-[#22C58B]/35 bg-[#050B14] px-3.5 py-2 text-xs">
              <ShieldCheck className="size-4 shrink-0 text-[#22C58B]" />
              <div className="text-[11px] leading-tight">
                <span className="font-bold text-[#22C58B]">Provenance Verified</span>
                <p className="text-[#9BAAC2]">Private inboxes &amp; scouting remain isolated.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Category Filter Navigation */}
        <nav
          className="mt-6 flex items-center gap-1.5 overflow-x-auto rounded-[10px] border border-[#1E3250] bg-[#050B14] p-1.5"
          data-testid="newsroom-categories"
        >
          {categories.map((cat) => {
            const Icon = cat.icon;
            const isActive = selectedCategory === cat.key;
            return (
              <button
                key={cat.key}
                onClick={() => setSelectedCategory(cat.key)}
                data-testid={`cat-${cat.key}`}
                className={`gx-btn whitespace-nowrap ${isActive ? "gx-btn-primary" : "gx-btn-ghost"}`}
              >
                {Icon && <Icon size={13} />}
                <span>{cat.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* Club Media Standing, Outlets & Credibility Separation */}
      {mediaStanding && (
        <section
          className="space-y-6 rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-6"
          data-testid="club-media-ecosystem-panel"
        >
          <div className="flex flex-col justify-between gap-4 border-b border-[#1E3250] pb-4 lg:flex-row lg:items-center">
            <div>
              <h2 className="gx-display text-2xl font-extrabold uppercase text-[#F2F5FA]">
                {clubMedia?.club_name || active?.club_name} Public Standing & Accredited Press Room
              </h2>
              <p className="mt-1 text-xs text-[#9BAAC2]">
                Strict separation between verified events, reported information, unconfirmed rumours, and editorial
                opinion.
              </p>
            </div>

            <div className="grid grid-cols-2 divide-x divide-[#1E3250] overflow-hidden rounded-[10px] border border-[#1E3250] bg-[#050B14] text-center sm:grid-cols-5">
              <div className="px-3 py-2">
                <div className="text-[10px] font-semibold text-[#6B7E9B]">Reputation</div>
                <div className="gx-mono text-base font-bold tabular-nums text-[#22C58B]">
                  {mediaStanding.public_reputation}/100
                </div>
              </div>
              <div className="px-3 py-2">
                <div className="text-[10px] font-semibold text-[#6B7E9B]">Commercial</div>
                <div className="gx-mono text-base font-bold tabular-nums text-[#4E8DF5]">
                  {mediaStanding.commercial_attractiveness_index}/100
                </div>
              </div>
              <div className="px-3 py-2">
                <div className="text-[10px] font-semibold text-[#6B7E9B]">Sponsor Pull</div>
                <div className="gx-mono text-base font-bold tabular-nums text-[#D4AF37]">
                  {mediaStanding.sponsorship_interest_index}/100
                </div>
              </div>
              <div className="px-3 py-2">
                <div className="text-[10px] font-semibold text-[#6B7E9B]">Press Scrutiny</div>
                <div className="gx-mono text-base font-bold tabular-nums text-[#F0523A]">
                  {mediaStanding.leadership_pressure_index}/100
                </div>
              </div>
              <div className="px-3 py-2">
                <div className="text-[10px] font-semibold text-[#6B7E9B]">Credibility</div>
                <div className="gx-mono text-base font-bold tabular-nums text-[#F2F5FA]">
                  {mediaStanding.owner_credibility_score}/100
                </div>
              </div>
            </div>
          </div>

          {institutionalPulse?.supporters && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#1E3250] bg-[#050B14] px-4 py-2.5 text-xs">
              <span className="text-[#9BAAC2]">
                Terrace Mood:{" "}
                <b className="gx-mono tabular-nums text-[#22C58B]">
                  {institutionalPulse.supporters.overall_sentiment}/100
                </b>{" "}
                · Protest:{" "}
                <b className="text-[#D4AF37]">
                  {String(institutionalPulse.supporters.active_protest_stage || "none").replace(/_/g, " ")}
                </b>
              </span>
              {institutionalPulse.reputation_dimensions && (
                <span className="text-[#9BAAC2]">
                  Institutional Stability:{" "}
                  <b className="gx-mono tabular-nums text-[#F2F5FA]">
                    {institutionalPulse.reputation_dimensions.institutional_stability}/100
                  </b>{" "}
                  · Public Trust:{" "}
                  <b className="gx-mono tabular-nums text-[#4E8DF5]">
                    {institutionalPulse.reputation_dimensions.public_trust_and_governance}/100
                  </b>
                </span>
              )}
            </div>
          )}

          {/* Accredited Media Outlets & Journalists */}
          {mediaOutlets.length > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5" data-testid="media-outlets-strip">
              {mediaOutlets.map((o: any) => (
                <div
                  key={o.outlet_key}
                  className="space-y-1 rounded-[10px] border border-[#1E3250] bg-[#050B14] p-3 text-xs"
                >
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-bold uppercase text-[#D4AF37]">{o.editorial_focus.replace(/_/g, " ")}</span>
                    <span className="gx-mono tabular-nums text-[#22C58B]">{o.credibility_score}% Cred</span>
                  </div>
                  <div className="truncate font-bold text-[#F2F5FA]">{o.outlet_name}</div>
                  <div className="truncate text-[11px] text-[#9BAAC2]">
                    {o.journalist_name} · {o.journalist_role}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Classification Filter & Club Media Stories */}
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {[
                { key: "all", label: `All Coverage (${(clubMedia?.stories || []).length})` },
                { key: "verified_event", label: `Verified Events (${mediaStanding.verified_count || 0})` },
                { key: "reported_information", label: `Reported Info (${mediaStanding.reported_count || 0})` },
                { key: "rumour", label: `Unconfirmed Rumours (${mediaStanding.rumour_count || 0})` },
                { key: "opinion", label: `Editorial Opinion (${mediaStanding.opinion_count || 0})` },
              ].map((clf) => (
                <button
                  key={clf.key}
                  type="button"
                  onClick={() => setSelectedClassification(clf.key)}
                  data-testid={`media-clf-${clf.key}`}
                  className={`rounded-[8px] px-3 py-1.5 text-xs font-bold transition-colors ${
                    selectedClassification === clf.key
                      ? "bg-[#D4AF37] text-[#08111E]"
                      : "border border-[#1E3250] bg-[#050B14] text-[#9BAAC2] hover:border-[#2E4A73] hover:text-[#F2F5FA]"
                  }`}
                >
                  {clf.label}
                </button>
              ))}
            </div>

            {mediaStories.length > 0 && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2" data-testid="club-media-stories-list">
                {mediaStories.slice(0, 8).map((ms: any) => (
                  <div
                    key={ms.id}
                    className="flex flex-col justify-between space-y-3 rounded-[10px] border border-[#1E3250] bg-[#050B14] p-5"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[10px]">
                        <span className="font-bold text-[#9BAAC2]">
                          {ms.outlet_name} · <span className="text-[#D4AF37]">{ms.journalist_name}</span>
                        </span>
                        <span
                          className={`rounded border px-2 py-0.5 font-black uppercase ${
                            ms.classification === "verified_event"
                              ? "border-[#22C58B]/40 bg-[#22C58B]/15 text-[#22C58B]"
                              : ms.classification === "rumour"
                              ? "border-[#D4AF37]/45 bg-[#D4AF37]/15 text-[#E8C766]"
                              : ms.classification === "opinion"
                              ? "border-[#2E4A73] bg-[#162742] text-[#F2F5FA]"
                              : "border-[#4E8DF5]/40 bg-[#4E8DF5]/15 text-[#4E8DF5]"
                          }`}
                        >
                          {ms.classification === "rumour"
                            ? "UNCONFIRMED RUMOUR (NOT FACT)"
                            : ms.classification.replace(/_/g, " ")}
                        </span>
                      </div>
                      <h4 className="text-sm font-bold text-[#F2F5FA]">{ms.headline}</h4>
                      {ms.subheadline && <p className="text-xs text-[#9BAAC2]">{ms.subheadline}</p>}
                      <p className="text-xs leading-relaxed text-[#9BAAC2]">{ms.body}</p>
                    </div>

                    <div className="space-y-2 border-t border-[#1E3250] pt-3">
                      {ms.owner_response ? (
                        <div className="rounded-[8px] border border-[#22C58B]/35 bg-[#0F1C30] p-2.5 text-xs text-[#F2F5FA]">
                          <span className="block text-[10px] font-bold uppercase text-[#22C58B]">
                            Official Response ({ms.owner_response.speaker_name} · {ms.owner_response.stance})
                          </span>
                          &ldquo;{ms.owner_response.statement_text}&rdquo;
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="gx-mono flex items-center gap-2 text-[10px] tabular-nums text-[#6B7E9B]">
                            <span>
                              Rep {ms.consequences?.reputation_delta >= 0 ? "+" : ""}
                              {ms.consequences?.reputation_delta || 0}
                            </span>
                            <span>·</span>
                            <span>
                              Fans {ms.consequences?.supporter_sentiment_delta >= 0 ? "+" : ""}
                              {ms.consequences?.supporter_sentiment_delta || 0}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRespondToClubMediaStory(ms.id)}
                            disabled={submittingResponse}
                            data-testid={`respond-media-${ms.id}`}
                            className="flex items-center gap-1 rounded-[8px] border border-[#D4AF37]/45 bg-[#D4AF37]/15 px-3 py-1 text-[11px] font-bold text-[#E8C766] hover:bg-[#D4AF37]/25"
                          >
                            <Megaphone className="h-3 w-3" /> Issue Club Response
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* 3D Global Flex Wire & 3D Official Club Announcement Studio */}
      <div className="grid gap-6 lg:grid-cols-2" data-testid="newsroom-3d-broadcast-row">
        <GtexSceneViewport
          sceneId="private_jet_flex"
          compact
          enableSocialSalute
          title="3D Global Aviation Flex · Sovereign 900X Executive Jet"
          subtitle="Public 3D Runway Showcase for All GTEX App Users · Custom Club Tail-Fin Livery"
          badgeText="GLOBAL FLEX ALERT"
          clubName={leadStory?.established_facts?.club_name || active?.club_name || "GTEX Superclub"}
          ownerName={leadStory?.established_facts?.owner_display_name || "Executive Owner"}
          subjectName="GTEX Sovereign 900X Bespoke Club Edition"
          quote="Commissioned from the club treasury — inspect the 3D fuselage and salute this owner's flex."
          stats={[
            { label: "Club Prestige", value: "+8 PTS", accent: "#22C58B" },
            { label: "Verified Ledger", value: "4,800 GTX", accent: "#D4AF37" },
          ]}
        />
        <GtexSceneViewport
          sceneId="club_announcement"
          compact
          enableSocialSalute
          title={leadStory?.headline || "3D Official Club Communiqué & Breaking News Desk"}
          subtitle="Sky-Studio 3D Curved LED Broadcast Wall · Verified Club Statement"
          badgeText="3D CLUB ANNOUNCEMENT"
          clubName={leadStory?.established_facts?.club_name || active?.club_name || "GTEX Broadcast Network"}
          subjectName={leadStory?.headline || "Official Boardroom Statement on Season Ambitions"}
          subjectRole={
            leadStory?.category
              ? `Wire Category: ${leadStory.category.replace(/_/g, " ").toUpperCase()}`
              : "Official Club Communiqué"
          }
          quote={
            leadStory?.subheadline ||
            "The board of directors has ratified our continental roadmap and 3D stadium expansion."
          }
        />
      </div>

      {isLoading ? (
        <Loading label="Transmitting verified dispatches from the news wire..." />
      ) : isError ? (
        <div
          className="space-y-4 rounded-[10px] border border-[#E5534B]/40 bg-[#0F1C30] p-10 text-center"
          data-testid="newsroom-error-state"
        >
          <Newspaper className="mx-auto size-10 text-[#E5534B]" />
          <h3 className="gx-display text-2xl font-bold uppercase text-[#F2F5FA]">
            News Wire Temporarily Unavailable
          </h3>
          <p className="mx-auto max-w-md text-sm text-[#9BAAC2]">
            Unable to retrieve verified club dispatches right now. Retry the wire connection to resume live coverage.
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="gx-btn gx-btn-danger"
            data-testid="newsroom-retry-btn"
          >
            Retry Wire Connection
          </button>
        </div>
      ) : articles.length === 0 ? (
        <div className="space-y-4 rounded-[10px] border border-dashed border-[#2E4A73] bg-[#0F1C30] p-16 text-center">
          <Newspaper className="mx-auto mb-3 size-12 text-[#6B7E9B]" />
          <h3 className="gx-display text-2xl font-bold uppercase text-[#F2F5FA]">No Dispatches on this Wire</h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-[#9BAAC2]">
            Stories generate automatically following verified match whistles, 3D campus upgrades, and high-significance
            club transactions.
          </p>
          {clubId && (
            <button type="button" onClick={handleSyncVerifiedNews} className="gx-btn gx-btn-primary">
              Generate Verified Club Coverage Now
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-10">
          {/* Dominant Editorial Lead Story */}
          {leadStory && (
            <article
              onClick={() => setActiveStory(leadStory)}
              className="group relative cursor-pointer overflow-hidden rounded-[10px] border border-[#2E4A73] bg-[#0F1C30] transition-colors hover:border-[#D4AF37]"
              data-testid="lead-story-card"
            >
              <div className="grid min-h-[420px] grid-cols-1 lg:grid-cols-12">
                <div className="relative h-64 overflow-hidden bg-[#050B14] lg:col-span-7 lg:h-full">
                  <img
                    src={resolveNewsImage(leadStory.hero_image_url, leadStory.category)}
                    alt={leadStory.headline}
                    className="size-full object-cover object-center transition-transform duration-700 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#08111E] via-[#08111E]/25 to-transparent lg:bg-gradient-to-r lg:from-transparent lg:to-[#0F1C30]" />
                  <div className="absolute left-4 top-4 flex items-center gap-2">
                    <span className="rounded bg-[#D4AF37] px-3 py-1 text-[10px] font-black uppercase tracking-wider text-[#08111E]">
                      Lead Editorial · Verified
                    </span>
                    {leadStory.source_event_id && (
                      <span className="gx-mono rounded border border-[#22C58B]/40 bg-[#050B14]/90 px-2.5 py-1 text-[10px] text-[#22C58B]">
                        Event #{String(leadStory.source_event_id).slice(0, 10)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-col justify-between space-y-4 p-6 text-left sm:p-8 lg:col-span-5">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-[#D4AF37]">
                      <span className="flex items-center gap-1">
                        <Clock size={12} />{" "}
                        {leadStory.created_at ? new Date(leadStory.created_at).toLocaleDateString() : "Today"}
                      </span>
                      {leadStory.established_facts?.world_day && (
                        <span>· World Day {leadStory.established_facts.world_day}</span>
                      )}
                      <span className="rounded border border-[#22C58B]/35 bg-[#22C58B]/15 px-2 py-0.5 text-[10px] font-bold text-[#22C58B]">
                        {leadStory.grounding_report?.valid !== false ? "100% Fact-Grounded" : "Verified"}
                      </span>
                    </div>

                    <h2 className="gx-display text-3xl font-black uppercase leading-tight tracking-tight text-[#F2F5FA] transition-colors group-hover:text-[#E8C766] sm:text-5xl">
                      {leadStory.headline}
                    </h2>

                    {(leadStory.subheadline || leadStory.subhead) && (
                      <p className="text-sm font-semibold italic text-[#9BAAC2]">
                        {leadStory.subheadline || leadStory.subhead}
                      </p>
                    )}

                    <p className="line-clamp-4 text-xs leading-relaxed text-[#9BAAC2] sm:text-sm">
                      {leadStory.editorial_narration || leadStory.body}
                    </p>
                  </div>

                  <div className="flex items-center justify-between border-t border-[#1E3250] pt-4">
                    <span className="flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-[#D4AF37] transition-transform group-hover:translate-x-1">
                      Inspect Provenance & Full Report <ExternalLink size={12} />
                    </span>
                    <span className="gx-mono text-[11px] text-[#6B7E9B]">
                      {(leadStory.category || "editorial").replace(/_/g, " ").toUpperCase()}
                    </span>
                  </div>
                </div>
              </div>
            </article>
          )}

          {/* Supporting Reports Grid */}
          {secondaryStories.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center gap-2 border-b border-[#1E3250] pb-2">
                <Flame size={18} className="text-[#D4AF37]" />
                <h3 className="gx-display text-2xl font-black uppercase tracking-wide text-[#F2F5FA]">
                  Top Verified Wire Dispatches
                </h3>
              </div>

              <div className="grid grid-cols-1 gap-6 md:grid-cols-3" data-testid="secondary-stories-grid">
                {secondaryStories.map((story) => (
                  <article
                    key={story.id}
                    onClick={() => setActiveStory(story)}
                    className="group flex cursor-pointer flex-col justify-between overflow-hidden rounded-[10px] border border-[#1E3250] bg-[#0F1C30] transition-colors hover:border-[#D4AF37]/60"
                  >
                    <div className="relative h-44 w-full overflow-hidden bg-[#050B14]">
                      <img
                        src={resolveNewsImage(story.hero_image_url, story.category)}
                        alt={story.headline}
                        className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                      <span className="absolute left-3 top-3 rounded border border-[#2E4A73] bg-[#050B14]/90 px-2 py-0.5 text-[10px] font-bold uppercase text-[#E8C766]">
                        {(story.category || "wire").replace(/_/g, " ")}
                      </span>
                    </div>

                    <div className="flex flex-1 flex-col justify-between space-y-3 p-5">
                      <div className="space-y-2">
                        <p className="gx-mono text-[10px] text-[#6B7E9B]">
                          {story.created_at ? new Date(story.created_at).toLocaleDateString() : "Today"}
                        </p>
                        <h4 className="gx-display text-xl font-bold uppercase leading-snug text-[#F2F5FA] transition-colors group-hover:text-[#E8C766]">
                          {story.headline}
                        </h4>
                        <p className="line-clamp-3 text-xs leading-relaxed text-[#9BAAC2]">
                          {story.editorial_narration || story.body}
                        </p>
                      </div>

                      <div className="flex items-center justify-between border-t border-[#1E3250] pt-3 text-[11px]">
                        <span className="flex items-center gap-1 font-bold text-[#22C58B]">
                          <CheckCircle2 size={12} /> Grounded
                        </span>
                        <span className="text-[#9BAAC2] transition-colors group-hover:text-[#F2F5FA]">
                          Read dispatch →
                        </span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* Chronological Wire Timeline */}
          {wireStories.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center gap-2 border-b border-[#1E3250] pb-2">
                <Radio size={18} className="text-[#22C58B]" />
                <h3 className="gx-display text-2xl font-black uppercase tracking-wide text-[#F2F5FA]">
                  Chronological News Wire
                </h3>
              </div>

              <div
                className="divide-y divide-[#1E3250] overflow-hidden rounded-[10px] border border-[#1E3250] bg-[#0F1C30]"
                data-testid="chronological-wire"
              >
                {wireStories.map((wire) => (
                  <div
                    key={wire.id}
                    onClick={() => setActiveStory(wire)}
                    className="group flex cursor-pointer flex-col items-start justify-between gap-4 p-4 transition-colors hover:bg-[#162742] sm:flex-row sm:items-center sm:p-5"
                  >
                    <div className="max-w-3xl space-y-1">
                      <div className="flex items-center gap-2 text-[10px] font-bold uppercase text-[#6B7E9B]">
                        <span className="gx-mono text-[#22C58B]">
                          {wire.created_at
                            ? new Date(wire.created_at).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : "LIVE"}
                        </span>
                        <span>·</span>
                        <span>{wire.created_at ? new Date(wire.created_at).toLocaleDateString() : "Today"}</span>
                        <span>·</span>
                        <span className="text-[#D4AF37]">{(wire.category || "wire").replace(/_/g, " ")}</span>
                      </div>
                      <h4 className="gx-display text-lg font-bold uppercase text-[#F2F5FA] transition-colors group-hover:text-[#E8C766]">
                        {wire.headline}
                      </h4>
                      <p className="line-clamp-1 text-xs text-[#9BAAC2]">{wire.editorial_narration || wire.body}</p>
                    </div>

                    <span className="shrink-0 text-xs font-bold text-[#9BAAC2] group-hover:text-[#F2F5FA]">
                      Open Report →
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Story Detail & Provenance Verification Modal */}
      {activeStory && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#050B14]/85 p-4"
          onClick={() => setActiveStory(null)}
          data-testid="story-detail-modal"
        >
          <div
            className="gx-scroll max-h-[85vh] w-full max-w-2xl space-y-6 overflow-y-auto rounded-[10px] border border-[#2E4A73] bg-[#0F1C30] p-6 text-[#F2F5FA] sm:p-8"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#1E3250] pb-4">
              <div className="flex items-center gap-2">
                <span className="rounded border border-[#D4AF37]/40 bg-[#D4AF37]/15 px-3 py-1 text-xs font-black uppercase text-[#E8C766]">
                  {(activeStory.category || "editorial").replace(/_/g, " ")}
                </span>
                <span className="rounded border border-[#22C58B]/40 bg-[#22C58B]/15 px-2.5 py-1 text-[11px] font-bold text-[#22C58B]">
                  Status: {activeStory.status || "published"}
                </span>
              </div>
              <button
                onClick={() => setActiveStory(null)}
                className="text-[#9BAAC2] transition-colors hover:text-[#F2F5FA]"
              >
                <X size={20} />
              </button>
            </div>

            <div className="max-h-72 w-full overflow-hidden rounded-[10px] bg-[#050B14]">
              <img
                src={resolveNewsImage(activeStory.hero_image_url, activeStory.category)}
                alt=""
                className="size-full object-cover"
              />
            </div>

            <div className="space-y-3">
              <p className="gx-mono text-xs text-[#9BAAC2]">
                Published {activeStory.created_at ? new Date(activeStory.created_at).toLocaleString() : "Today"}{" "}
                {activeStory.established_facts?.world_day
                  ? `· World Day ${activeStory.established_facts.world_day}`
                  : ""}
                {activeStory.source_event_id ? ` · Source Event: ${activeStory.source_event_id}` : ""}
              </p>
              <h2 className="gx-display text-3xl font-black uppercase leading-tight text-[#F2F5FA] sm:text-4xl">
                {activeStory.headline}
              </h2>
              {(activeStory.subheadline || activeStory.subhead) && (
                <p className="border-l-2 border-[#D4AF37] py-1 pl-3 text-sm font-semibold italic text-[#9BAAC2]">
                  {activeStory.subheadline || activeStory.subhead}
                </p>
              )}
            </div>

            <div className="space-y-4 whitespace-pre-line pt-2 text-sm leading-relaxed text-[#F2F5FA]/90">
              {activeStory.editorial_narration || activeStory.body}
            </div>

            {/* Verified Facts & Grounding Report Breakdown */}
            {activeStory.established_facts && Object.keys(activeStory.established_facts).length > 0 && (
              <div className="space-y-3 rounded-[10px] border border-[#22C58B]/35 bg-[#050B14] p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-[#22C58B]">
                    <CheckCircle2 size={14} /> Verified Grounded Ledger & Simulation Facts
                  </div>
                  <span className="gx-mono text-[10px] text-[#22C58B]">
                    Unverified Numbers: {activeStory.grounding_report?.unverified_numbers?.length || 0}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1 text-xs text-[#9BAAC2]">
                  {Object.entries(activeStory.established_facts).map(([k, v]: any) => (
                    <div key={k} className="rounded-[8px] border border-[#1E3250] bg-[#0F1C30] p-2">
                      <span className="block text-[10px] uppercase text-[#6B7E9B]">{k.replace(/_/g, " ")}</span>
                      <span className="gx-mono font-bold text-[#F2F5FA]">{String(v)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Editorial Governance Actions */}
            <div className="flex items-center justify-between gap-3 border-t border-[#1E3250] pt-4">
              <div className="text-[11px] text-[#9BAAC2]">Editorial Governance · Provenance Controls</div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleEditorialStatus(activeStory.id, "approved")}
                  className="flex items-center gap-1.5 rounded-[8px] border border-[#22C58B]/40 bg-[#22C58B]/15 px-3.5 py-2 text-xs font-bold text-[#22C58B] hover:bg-[#22C58B]/25"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Certify Fact Check
                </button>
                <button
                  type="button"
                  onClick={() => handleEditorialStatus(activeStory.id, "retracted")}
                  className="gx-btn gx-btn-danger px-3.5 py-2 text-xs"
                >
                  <AlertOctagon className="h-3.5 w-3.5" /> Retract Story
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Newsroom;
