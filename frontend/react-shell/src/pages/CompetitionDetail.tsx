import React, { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, Coins, Crown, Flame, Medal, Sparkles, Tv, Trophy } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { fmt, label, useControlCenter, useRefreshOwner } from "@/lib/owner";
import { Btn, Chip, Coin, Loading, PageHeader, Panel } from "@/components/gtex/ui";
import { GtexSceneViewport } from "@/lib/3d/GtexSceneViewport";
import { MatchdayLineupBroadcast } from "@/components/gtex/MatchdayLineupBroadcast";

function Standings({ rows, myIds }: any) {
  return (
    <div className="gx-scroll overflow-x-auto rounded-lg border border-[#162638] bg-[#050c15]">
      <table className="gx-table w-full min-w-[560px]" data-testid="standings-table">
        <thead>
          <tr className="border-b border-[#162638] bg-[#07111c]">
            <th>#</th>
            <th>Club</th>
            <th className="text-right">P</th>
            <th className="text-right">W</th>
            <th className="text-right">D</th>
            <th className="text-right">L</th>
            <th className="text-right">GD</th>
            <th className="text-right">Pts</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#162638]">
          {rows.map((r: any, i: number) => {
            const rank = r.final_position || i + 1;
            const gd = Number(r.gf || 0) - Number(r.ga || 0);
            return (
              <tr
                key={r.club_id}
                className={myIds.includes(r.club_id) ? "bg-[#34d399]/10 font-bold" : ""}
              >
                <td
                  className={`gx-mono tabular-nums font-bold ${
                    rank === 1 ? "text-[#d4a24c]" : "text-slate-400"
                  }`}
                >
                  {rank}
                </td>
                <td className="font-medium text-white">
                  {r.is_ai ? (
                    <span>
                      {r.club_name} <span className="text-[10px] text-slate-500">AI</span>
                    </span>
                  ) : (
                    <Link
                      to={`/club/${encodeURIComponent(r.slug || r.club_id)}`}
                      className="text-white hover:text-[#34d399] hover:underline"
                    >
                      {r.club_name}
                    </Link>
                  )}{" "}
                  {r.eliminated && <Chip tone="red">Out</Chip>}
                </td>
                <td className="gx-mono tabular-nums text-right">{r.played}</td>
                <td className="gx-mono tabular-nums text-right">{r.won}</td>
                <td className="gx-mono tabular-nums text-right">{r.drawn}</td>
                <td className="gx-mono tabular-nums text-right">{r.lost}</td>
                <td
                  className={`gx-mono tabular-nums text-right ${
                    gd > 0 ? "text-[#34d399]" : gd < 0 ? "text-rose-400" : "text-slate-400"
                  }`}
                >
                  {gd > 0 ? `+${gd}` : gd}
                </td>
                <td className="gx-mono tabular-nums text-right font-bold text-[#34d399]">
                  {r.points}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PlayPanel({ comp, clubId, lineup, setLineup }: any) {
  const navigate = useNavigate();
  const refresh = useRefreshOwner();
  const [mentality, setMentality] = useState("balanced");
  const [busy, setBusy] = useState(false);
  const next = comp.fixtures.find((m: any) => m.status === "scheduled" && [m.home_club_id, m.away_club_id].includes(clubId));
  const play = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/owner/competitions/${comp.id}/play-next`, { club_id: clubId, mentality, lineup_mode: lineup });
      refresh();
      const matchAlreadySimulated =
        data?.execution !== "canonical_fixture" &&
        ["played", "completed", "settled"].includes(String(data?.match?.status || "").toLowerCase());
      navigate(
        matchAlreadySimulated
          ? `/app/match/${data.match.id}?club=${clubId}`
          : `/app/match/${data.match.id}?club=${clubId}&live=1`,
      );
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const forfeit = async () => {
    if (!next || !window.confirm("Forfeiting costs a 0-3 loss, -3 points and an integrity flag. Continue?")) return;
    try {
      const { data } = await api.post(`/owner/matches/${next.id}/forfeit`, { club_id: clubId });
      toast.warning(data.penalty);
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  if (comp.status === "finished") return <p className="text-sm text-slate-400">Competition finished. Prizes were paid to club treasuries via the ledger (held if under integrity review).</p>;
  return (
    <div data-testid="play-panel" className="space-y-4">
      <div className="rounded-md border border-[#162638] bg-[#050c15] px-3.5 py-2.5 text-sm text-slate-300">
        {next ? (
          <span>
            Next: <b className="text-white">{next.home_name}</b> vs{" "}
            <b className="text-white">{next.away_name}</b>{" "}
            <span className="gx-mono tabular-nums text-xs text-[#34d399]">
              (Round {next.round})
            </span>
          </span>
        ) : comp.status === "open" ? (
          "Kick-off fills remaining slots with AI clubs and generates the schedule."
        ) : (
          "No fixture for your club this round."
        )}
      </div>
      <div>
        <p className="gx-label">Mentality (light owner control)</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {["defensive", "balanced", "attacking"].map((m) => (
            <button
              key={m}
              data-testid={`mentality-${m}`}
              onClick={() => setMentality(m)}
              className={`gx-btn ${mentality === m ? "gx-btn-primary" : "gx-btn-secondary"}`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="gx-label">Lineup</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {["strongest", "rotate"].map((m) => (
            <button
              key={m}
              data-testid={`lineup-${m}`}
              onClick={() => setLineup(m)}
              className={`gx-btn ${lineup === m ? "gx-btn-primary" : "gx-btn-secondary"}`}
            >
              {m}
            </button>
          ))}
        </div>
        {lineup === "rotate" && comp.prize_sensitive && (
          <p className="mt-2 text-xs text-[#d4a24c]">
            Rotating in a prize-sensitive competition is monitored. Repeated weakening (or against a
            sister club) triggers an integrity review.
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2 border-t border-[#162638] pt-3">
        <Btn
          onClick={play}
          disabled={busy || (!next && comp.status !== "open")}
          data-testid="play-next-button"
        >
          {busy ? "Simulating…" : "Play next match"}
        </Btn>
        {next && (
          <Btn variant="danger" onClick={forfeit} data-testid="forfeit-button">
            Forfeit
          </Btn>
        )}
      </div>
    </div>
  );
}

export default function CompetitionDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const refresh = useRefreshOwner();
  const { data: cc } = useControlCenter();
  const { data: comp, isLoading } = useQuery({ queryKey: ["competition", id], queryFn: async () => (await api.get(`/owner/competitions/${id}`)).data });
  const { data: hostedFinance } = useQuery({
    queryKey: ["hosted-competition-finance", id],
    queryFn: async () => {
      try {
        return (await api.get(`/hosted-competitions/${id}/finance`)).data;
      } catch {
        return null;
      }
    },
    enabled: Boolean(id),
  });
  const [settling, setSettling] = useState(false);
  const [fixtureQuery, setFixtureQuery] = useState("");
  const [lineupMode, setLineupMode] = useState<"strongest" | "rotate">("strongest");

  if (isLoading || !comp) return <Loading />;
  const myIds = comp.my_club_ids || [];
  const myClub = myIds[0] || cc?.clubs?.[0]?.club_id;
  const myClubName =
    comp.standings?.find((r: any) => r.club_id === myClub)?.club_name ||
    cc?.clubs?.find((c: any) => c.club_id === myClub)?.club_name ||
    "Your Club";
  const nextFixture =
    comp.fixtures.find(
      (m: any) => m.status === "scheduled" && [m.home_club_id, m.away_club_id].includes(myClub),
    ) || comp.fixtures.find((m: any) => m.status === "scheduled");
  const fixtureNeedle = fixtureQuery.trim().toLowerCase();
  const visibleFixtures = (comp.fixtures || []).filter((m: any) => {
    if (!fixtureNeedle) return true;
    return `${m.home_name} ${m.away_name} ${m.status}`.toLowerCase().includes(fixtureNeedle);
  });
  const rounds: Record<string, any[]> = {};
  visibleFixtures.forEach((m: any) => { (rounds[m.round] = rounds[m.round] || []).push(m); });

  const totalPool = Number(hostedFinance?.net_reward_pool ?? comp.prize_pool ?? 0);
  const firstPrize = Math.round(totalPool * 0.5);
  const runnerUpPrize = Math.round(totalPool * 0.3);
  const thirdPrize = Math.max(0, totalPool - firstPrize - runnerUpPrize);
  const leaderClub = comp.standings?.[0]?.club_name || "TBD";
  const runnerUpClub = comp.standings?.[1]?.club_name || "TBD";
  const thirdClub = comp.standings?.[2]?.club_name || "TBD";

  const handleFinalizeHostedSettlement = async () => {
    if (!id) return;
    setSettling(true);
    try {
      await api.post(`/hosted-competitions/${id}/finalize`, {
        note: "Owner competition prize & settlement finalization",
      });
      toast.success("Competition settlement finalized and prize payouts credited to club ledgers!");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["competition", id] }),
        qc.invalidateQueries({ queryKey: ["hosted-competition-finance", id] }),
      ]);
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSettling(false);
    }
  };

  return (
    <div data-testid="competition-detail-page" className="min-w-0 space-y-6 overflow-x-hidden">
      <PageHeader
        eyebrow={`${comp.host_type === "gtex" ? "GTEX-hosted" : "User-hosted"} · ${comp.format}`}
        title={comp.name}
        sub={comp.description}
        action={
          <div className="flex divide-x divide-[#162638] overflow-hidden rounded-lg border border-[#162638] bg-[#050c15]">
            <div className="px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Entry</p>
              <span className="gx-mono tabular-nums text-sm font-bold text-[#34d399]">FREE</span>
            </div>
            <div className="px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Prize pool
              </p>
              <Coin amount={comp.prize_pool} className="tabular-nums" />
            </div>
            <div className="px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Round</p>
              <span className="gx-mono tabular-nums text-sm font-bold text-white">
                {comp.current_round}/{comp.total_rounds || "-"}
              </span>
            </div>
          </div>
        }
      />
      <GtexSceneViewport
        sceneId="competition_final"
        compact
        title={`3D Competition Finals Plinth & Trophy Lift · ${comp.name}`}
        subtitle={`Current Podium Leader: ${leaderClub} vs ${runnerUpClub} · Round ${comp.current_round}/${comp.total_rounds || "-"}`}
        badgeText="3D FINALS TROPHY PLINTH"
        clubName={leaderClub}
        subjectName={comp.name}
        quote="Under the stadium pyrotechnics, one club will lift the 3D Championship Trophy and claim 50% of the prize pool."
        stats={[
          { label: "1st Place (50%)", value: `${fmt(firstPrize)} GTX`, accent: "#F5B83D" },
          { label: "2nd Place (30%)", value: `${fmt(runnerUpPrize)} GTX`, accent: "#38BDF8" },
          { label: "3rd Place (20%)", value: `${fmt(thirdPrize)} GTX`, accent: "#00E676" },
        ]}
      />
      <div className="grid gap-6 lg:grid-cols-12">
        <Panel eyebrow="Table" title="Standings" className="lg:col-span-7" testid="standings-panel"><Standings rows={comp.standings} myIds={myIds} /></Panel>
        <Panel eyebrow="Pre-match" title="Owner decisions" className="lg:col-span-5" live testid="owner-match-panel">
          {comp.history_read_only ? (
            <p className="text-sm text-slate-400">This competition is already on the record. There is no fixture left to play.</p>
          ) : myIds.length ? (
            <PlayPanel comp={comp} clubId={myClub} lineup={lineupMode} setLineup={setLineupMode} />
          ) : (
            <p className="text-sm text-slate-400">You haven't entered this competition.</p>
          )}
        </Panel>
        {comp.status !== "finished" && (myIds.length > 0 || Boolean(nextFixture)) && (
          <Panel
            eyebrow="Matchday Broadcast · Official Team Sheet"
            title="Pre-Match Starting XI & Lineup Suggestion"
            className="lg:col-span-12"
            live
            testid="competition-matchday-lineup-panel"
          >
            <MatchdayLineupBroadcast
              homeClubId={nextFixture ? nextFixture.home_club_id : myClub}
              homeClubName={nextFixture ? nextFixture.home_name : myClubName}
              awayClubId={nextFixture ? nextFixture.away_club_id : comp.standings?.find((r: any) => r.club_id !== myClub)?.club_id}
              awayClubName={nextFixture ? nextFixture.away_name : comp.standings?.find((r: any) => r.club_id !== myClub)?.club_name}
              editableClubId={myIds.length ? myClub : undefined}
              competitionName={comp.name}
              roundLabel={nextFixture ? `ROUND ${nextFixture.round}` : "OPENING MATCHDAY"}
              matchdayNumber={nextFixture?.round || comp.current_round || 1}
              lineupMode={lineupMode}
            />
          </Panel>
        )}
        {/* Ecosystem Waterfall & Prize Settlement Desk */}
        <Panel
          eyebrow="Ecosystem Economics & Prize Settlement"
          title="TV Rights, Podium Payouts & Settlement Waterfall"
          className="lg:col-span-12"
          testid="competition-waterfall-panel"
        >
          <div className="grid grid-cols-1 divide-y divide-[#162638] overflow-hidden rounded-lg border border-[#162638] bg-[#050c15] sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
            <div className="p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                Competition Prize Pool
              </p>
              <p className="gx-mono tabular-nums mt-1 text-xl font-bold text-[#d4a24c]">
                {fmt(comp.prize_pool)} <span className="text-xs">GTX</span>
              </p>
              <p className="mt-0.5 text-[10px] text-slate-400">
                {comp.host_type === "gtex"
                  ? "Funded by GTEX. Entry is free."
                  : "Entry is free. The purse is the amount the host filed."}
              </p>
            </div>
            <div className="p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                TV & Broadcast Rights
              </p>
              <p className="gx-mono tabular-nums mt-1 text-xl font-bold text-cyan-300">
                {comp.broadcast_pool == null ? (
                  "Not filed"
                ) : (
                  <>
                    {fmt(comp.broadcast_pool)} <span className="text-xs">GTX</span>
                  </>
                )}
              </p>
              <p className="mt-0.5 text-[10px] text-slate-400">Recorded rights fee</p>
            </div>
            <div className="p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                Participation Grants
              </p>
              <p className="gx-mono tabular-nums mt-1 text-xl font-bold text-[#34d399]">
                {comp.participation_grant == null ? (
                  "None"
                ) : (
                  <>
                    {fmt(comp.participation_grant)} <span className="text-xs">GTX / club</span>
                  </>
                )}
              </p>
              <p className="mt-0.5 text-[10px] text-slate-400">No entry fee is charged</p>
            </div>
            <div className="p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                Jackpot Contribution
              </p>
              <p className="gx-mono tabular-nums mt-1 text-xl font-bold text-slate-200">
                {comp.jackpot_contribution == null ? (
                  "Not filed"
                ) : (
                  <>
                    {fmt(comp.jackpot_contribution)} <span className="text-xs">GTX</span>
                  </>
                )}
              </p>
              <p className="mt-0.5 text-[10px] text-slate-400">
                Only a filed contribution is shown
              </p>
            </div>
          </div>

          {/* Podium Settlement Split */}
          <div className="mt-4 grid gap-3 sm:grid-cols-3" data-testid="competition-settlement-tiers">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[#d4a24c]/40 bg-[#050c15] p-3.5">
              <div className="min-w-0">
                <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#d4a24c]">
                  <Crown size={12} /> 1st Place Champion (50%)
                </p>
                <p className="mt-0.5 truncate text-xs font-bold text-white">{leaderClub}</p>
              </div>
              <span className="gx-mono tabular-nums shrink-0 text-base font-bold text-[#d4a24c]">
                {fmt(firstPrize)} GTX
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[#162638] bg-[#050c15] p-3.5">
              <div className="min-w-0">
                <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-300">
                  <Medal size={12} /> 2nd Place Runner-Up (30%)
                </p>
                <p className="mt-0.5 truncate text-xs font-bold text-white">{runnerUpClub}</p>
              </div>
              <span className="gx-mono tabular-nums shrink-0 text-base font-bold text-slate-200">
                {fmt(runnerUpPrize)} GTX
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[#162638] bg-[#050c15] p-3.5">
              <div className="min-w-0">
                <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#34d399]">
                  <Trophy size={12} /> 3rd / Semi-Finalist (20%)
                </p>
                <p className="mt-0.5 truncate text-xs font-bold text-white">{thirdClub}</p>
              </div>
              <span className="gx-mono tabular-nums shrink-0 text-base font-bold text-[#34d399]">
                {fmt(thirdPrize)} GTX
              </span>
            </div>
          </div>

          <div className="mt-4 flex flex-col justify-between gap-2 rounded-lg border border-[#162638] border-l-2 border-l-[#34d399] bg-[#050c15] p-3 text-xs text-slate-200 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2">
              <Sparkles size={15} className="shrink-0 text-[#34d399]" />
              <span>
                Settlement Status:{" "}
                <b className="uppercase text-white">
                  {label(comp.status === "finished" ? "settled_to_ledger" : "prize_pending")}
                </b>{" "}
                · Podium split <span className="gx-mono tabular-nums">50% / 30% / 20%</span> of the
                filed prize
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {comp.status !== "finished" && (
                <span
                  className="inline-flex items-center gap-1 text-[11px] text-[#34d399]"
                  data-testid="auto-settlement-note"
                >
                  <CheckCircle2 size={13} /> Prizes auto-settle to club treasuries when the final
                  fixture is played.
                </span>
              )}
              <Link to="/app/jackpot" className="gx-btn gx-btn-secondary w-fit px-3 py-1 text-[11px]">
                View Global Jackpot →
              </Link>
            </div>
          </div>
        </Panel>
        <Panel eyebrow="Schedule" title="Fixtures" className="lg:col-span-12" testid="fixtures-panel">
          <input
            className="gx-input mb-4"
            placeholder="Filter by club or opponent"
            value={fixtureQuery}
            onChange={(e) => setFixtureQuery(e.target.value)}
            data-testid="fixture-filter"
          />
          <div className="grid gap-4 md:grid-cols-3">
            {Object.entries(rounds).map(([r, ms]) => (
              <div
                key={r}
                className="overflow-hidden rounded-lg border border-[#162638] bg-[#050c15]"
              >
                <div className="flex items-center justify-between border-b border-[#162638] bg-[#07111c] px-3 py-2">
                  <p className="gx-eyebrow gx-mono tabular-nums">Round {r}</p>
                  <span className="gx-mono tabular-nums text-[10px] text-slate-400">
                    {ms.length} {ms.length === 1 ? "match" : "matches"}
                  </span>
                </div>
                <div className="divide-y divide-[#162638]">
                  {ms.map((m: any) => (
                    <Link
                      key={m.id}
                      to={`/app/match/${m.id}?club=${myClub || ""}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-sm text-slate-200 transition-colors hover:bg-[#07111c] hover:text-white"
                      data-testid={`fixture-${m.id}`}
                    >
                      <span className="truncate">
                        {m.home_name} – {m.away_name}
                      </span>
                      <span className="gx-mono tabular-nums shrink-0 font-bold text-[#34d399]">
                        {m.status === "scheduled" ? "vs" : `${m.home_goals}-${m.away_goals}`}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            ))}
            {comp.fixtures.length === 0 && (
              <p className="text-sm text-slate-500">Schedule is generated at kick-off.</p>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
