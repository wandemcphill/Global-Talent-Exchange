import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Coins, Flame, ShieldCheck, Sparkles, Trophy, Tv } from "lucide-react";
import { api } from "@/lib/api";
import { fmt, label } from "@/lib/owner";
import { Chip, Coin, Empty, Loading, PageHeader, Panel } from "@/components/gtex/ui";

export default function Jackpot() {
  const { data: status, isLoading: statusLoading } = useQuery({
    queryKey: ["jackpot-status"],
    queryFn: async () => {
      try {
        return (await api.get("/jackpot/state")).data;
      } catch {
        return null;
      }
    },
  });

  const { data: history = [] } = useQuery({
    queryKey: ["jackpot-history"],
    queryFn: async () => {
      try {
        const res = await api.get("/jackpot/history");
        return Array.isArray(res.data) ? res.data : res.data?.items || res.data?.rounds || [];
      } catch {
        return [];
      }
    },
  });

  const { data: waterfall } = useQuery({
    queryKey: ["economy-waterfall"],
    queryFn: async () => {
      try {
        return (await api.get("/owner/economy/waterfall")).data;
      } catch {
        return null;
      }
    },
  });

  if (statusLoading && !waterfall) {
    return <Loading label="Loading GTEX Global Jackpot & Ecosystem Pool" />;
  }

  const jackpotBalance = Number(
    (status?.balance ?? status?.current_balance) ?? waterfall?.jackpot_ecosystem_pool_gtex ?? 0
  );
  const thresholdAmount = Number(status?.threshold_amount ?? 500);
  const progressPct = Math.min(100, Math.round((jackpotBalance / Math.max(1, thresholdAmount)) * 100));
  const roundNumber = status?.round_number ?? 1;
  const distributionMode = status?.distribution_mode ?? "single_winner";
  const contributionRatePct = Math.round(Number(status?.contribution_rate ?? 0.25) * 100);

  return (
    <div className="space-y-6" data-testid="jackpot-page">
      <PageHeader
        title="Global Jackpot & Ecosystem Hub"
        sub="Platform fees from player sales, regen transfers, and gifting rakes are recycled directly back into the GTEX hub: 40% TV Broadcast Rights, 35% Competition Prize Pools, and 25% into the Global Jackpot."
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <Panel
          title={`Live GTEX Jackpot Pool · Round #${roundNumber} (${label(distributionMode)})`}
          testid="jackpot-live-pool-panel"
          className="lg:col-span-8"
        >
          <div className="grid divide-y divide-[#1E3250] rounded-[10px] border border-[#1E3250] bg-[#050B14] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <div className="min-w-0 px-4 py-3.5" data-testid="jackpot-current-balance">
              <span className="block text-[11px] font-medium text-[#6B7E9B]">Current Jackpot Pool</span>
              <div className="mt-1 text-lg font-bold text-[#22C58B]">
                <Coin amount={jackpotBalance} />
              </div>
            </div>
            <div className="min-w-0 px-4 py-3.5" data-testid="jackpot-threshold">
              <span className="block text-[11px] font-medium text-[#6B7E9B]">Trigger Threshold</span>
              <div className="mt-1 text-lg font-bold text-[#F2F5FA]">
                <Coin amount={thresholdAmount} />
              </div>
            </div>
            <div className="min-w-0 px-4 py-3.5" data-testid="jackpot-recycled-share">
              <span className="block text-[11px] font-medium text-[#6B7E9B]">
                Recycled from Platform Fees (25%)
              </span>
              <div className="mt-1 text-lg font-bold text-[#E8C766]">
                <Coin amount={waterfall?.jackpot_ecosystem_pool_gtex ?? jackpotBalance} />
              </div>
            </div>
          </div>

          <div className="mt-6">
            <div className="mb-2 flex items-center justify-between text-xs text-[#9BAAC2]">
              <span className="flex items-center gap-1.5 font-semibold text-[#D4AF37]">
                <Flame size={14} /> Progress to Next Jackpot Trigger
              </span>
              <span className="gx-mono font-bold tabular-nums text-[#F2F5FA]">{progressPct}%</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full border border-[#1E3250] bg-[#050B14]">
              <div
                className="h-full bg-[#D4AF37] transition-all duration-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-[#9BAAC2]">
              Every player transfer, regen sale, and fan gift feeds the global jackpot automatically. Competitions remain free to enter.
            </p>
          </div>
        </Panel>

        <Panel
          title="Automatic Fee Recycling"
          testid="jackpot-funding-policy-panel"
          className="lg:col-span-4"
        >
          <div className="mb-3 rounded-[10px] border border-[#22C58B]/30 bg-[#050B14] p-3.5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#22C58B]">
              <ShieldCheck size={15} /> Zero Direct User Contributions
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#9BAAC2]">
              Users and club owners cannot manually deposit or contribute into the Global Jackpot. The pool is funded exclusively by automated platform fee recycling ({contributionRatePct}% jackpot share).
            </p>
          </div>
          <div className="space-y-2 text-xs text-[#9BAAC2]">
            <p>
              <span className="font-semibold text-[#F2F5FA]">Automatic Eligibility:</span> Active matchdays, transfers, player-share trades, and sanctioned competitions register participation weight automatically.
            </p>
            <p>
              <span className="font-semibold text-[#F2F5FA]">Scheduled Settlement:</span> Payouts trigger automatically on threshold crossing, dynamic probability roll, or the 6-hour scheduled failsafe drop.
            </p>
          </div>
        </Panel>

        <Panel
          title="Where Platform Revenue Goes"
          testid="jackpot-ecosystem-waterfall-panel"
          className="lg:col-span-12"
        >
          <div className="grid divide-y divide-[#1E3250] rounded-[10px] border border-[#1E3250] bg-[#050B14] md:grid-cols-4 md:divide-x md:divide-y-0">
            <div className="px-4 py-4">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#9BAAC2]">
                <Coins size={14} className="text-[#9BAAC2]" /> Total Fees Collected
              </div>
              <p className="gx-mono mt-2 text-2xl font-black tabular-nums text-[#F2F5FA]">
                {fmt(waterfall?.total_platform_fees_gtex ?? 0)}{" "}
                <span className="text-xs font-bold text-[#22C58B]">GTX</span>
              </p>
              <p className="mt-1 text-xs text-[#6B7E9B]">From transfers, regen sales &amp; gifting rakes</p>
            </div>

            <div className="px-4 py-4">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#4E8DF5]">
                <Tv size={14} /> 40% TV &amp; Broadcast Pool
              </div>
              <p className="gx-mono mt-2 text-2xl font-black tabular-nums text-[#F2F5FA]">
                {fmt(waterfall?.tv_broadcast_pool_gtex ?? 0)}{" "}
                <span className="text-xs font-bold text-[#22C58B]">GTX</span>
              </p>
              <p className="mt-1 text-xs text-[#6B7E9B]">Paid to clubs on every completed matchday</p>
            </div>

            <div className="px-4 py-4">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#22C58B]">
                <Trophy size={14} /> 35% Competition Prize Pool
              </div>
              <p className="gx-mono mt-2 text-2xl font-black tabular-nums text-[#22C58B]">
                {fmt(waterfall?.competition_prize_pool_gtex ?? 0)}{" "}
                <span className="text-xs font-bold">GTX</span>
              </p>
              <p className="mt-1 text-xs text-[#6B7E9B]">GTEX-funded matchday win &amp; placement prizes</p>
            </div>

            <div className="px-4 py-4">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#D4AF37]">
                <Sparkles size={14} /> 25% Global Jackpot Pool
              </div>
              <p className="gx-mono mt-2 text-2xl font-black tabular-nums text-[#E8C766]">
                {fmt(waterfall?.jackpot_ecosystem_pool_gtex ?? jackpotBalance)}{" "}
                <span className="text-xs font-bold text-[#22C58B]">GTX</span>
              </p>
              <p className="mt-1 text-xs text-[#6B7E9B]">Triggered when pool crosses threshold</p>
            </div>
          </div>
        </Panel>

        <Panel
          title="Recent Jackpot Rounds & Settlements"
          testid="jackpot-history-panel"
          className="lg:col-span-12"
        >
          {history.length === 0 ? (
            <Empty
              title="Round #1 is currently building"
              body="Once the jackpot pool crosses the trigger threshold, verified winner payouts appear here."
            />
          ) : (
            <div className="divide-y divide-[#1E3250] rounded-[10px] border border-[#1E3250] bg-[#050B14]">
              {history.map((round: any, idx: number) => (
                <div
                  key={round.id || idx}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-sm"
                >
                  <div>
                    <p className="font-bold text-[#F2F5FA]">
                      Round #{round.round_number ?? idx + 1} · <Coin amount={round.balance_at_trigger ?? round.current_balance ?? 0} />
                    </p>
                    <p className="text-xs text-[#9BAAC2]">
                      Trigger: {label(round.trigger_reason || round.status || "threshold")}
                    </p>
                  </div>
                  <Chip tone={round.status === "settled" ? "emerald" : "gold"}>
                    {label(round.status || "open")}
                  </Chip>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
