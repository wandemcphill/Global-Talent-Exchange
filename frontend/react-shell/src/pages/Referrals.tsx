import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, Share2 } from "lucide-react";
import { toast } from "sonner";
import { api, errMsg } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Loading, Panel } from "@/components/gtex/ui";

const LANE_LABEL: Record<string, string> = {
  user: "Member",
  creator: "Creator",
  coin_trader: "Coin trader",
  club_owner: "Club owner",
};

function money(record: Record<string, string> | undefined): string {
  const entries = Object.entries(record || {});
  if (entries.length === 0) return "0";
  return entries.map(([currency, amount]) => `${currency} ${amount}`).join(" · ");
}

export default function Referrals() {
  const { user } = useAuth();
  const accountType = String(user?.account_type || user?.accountType || "user").toLowerCase();
  const clubs = useQuery({
    queryKey: ["referral-owned-clubs", user?.id],
    queryFn: async () => (await api.get("/owner/onboarding")).data,
    enabled: Boolean(user?.id) && accountType === "user",
    retry: false,
  });
  const ownsClub =
    accountType === "user" && Array.isArray(clubs.data?.clubs) && clubs.data.clubs.length > 0;
  const lane = ownsClub ? "Club owner" : LANE_LABEL[accountType] || "Member";
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const query = useQuery({
    queryKey: ["my-affiliate", user?.id],
    queryFn: async () => (await api.get("/referrals/me/affiliate")).data,
    enabled: Boolean(user?.id),
    retry: false,
  });

  const copy = async (value: string, kind: "code" | "link") => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      toast.success(kind === "code" ? "Referral code copied" : "Referral link copied");
    } catch {
      toast.error("Could not copy. Select the code and copy it manually.");
    }
  };

  if (query.isLoading) return <Loading label="Loading your referral programme..." />;

  const data = query.data;
  const ledgerMetrics = data
    ? [
        { label: "Registrations", value: String(data.registrations), hint: "Accounts attributed", tone: "text-[#F2F5FA]" },
        { label: "Qualifying Deposits", value: String(data.qualifying_deposits), hint: "First deposits only", tone: "text-[#F2F5FA]" },
        { label: "Referred Volume", value: money(data.referred_deposit_volume), hint: "Gross verified fiat", tone: "text-[#9BAAC2]" },
        { label: "Pending", value: money(data.pending_commission), hint: "Awaiting clearance", tone: "text-[#E8C766]" },
        { label: "Approved", value: money(data.approved_commission), hint: "Eligible for payout", tone: "text-[#4E8DF5]" },
        { label: "Paid", value: money(data.paid_commission), hint: "Credited in GTX", tone: "text-[#22C58B]" },
        { label: "Reversed", value: money(data.reversed_commission), hint: "Reversed before payout", tone: "text-[#E5534B]" },
      ]
    : [];

  return (
    <div className="space-y-6 p-4 sm:p-8" data-testid="referrals-screen">
      <section className="rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-6">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="gx-h2 text-[#F2F5FA]">Your Referral Programme</h1>
          <span
            className="gx-chip border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#E8C766]"
            data-testid="referrals-account-lane"
          >
            {lane}
          </span>
        </div>
        <p className="mt-2.5 max-w-3xl text-sm leading-6 text-[#9BAAC2]">
          Members, club owners, creators, and coin traders can each generate a code and a link.
          Anyone who registers with the code, or through the link, is linked to you. On their first
          deposit they receive a {data?.their_rate_percent || "10"}% bonus. You receive{" "}
          {data?.your_rate_percent || "10"}% of that deposit in{" "}
          <span className="font-semibold text-[#22C58B]">GTEX Coin (GTX)</span>, paid straight into
          your balance. You can withdraw it or sell it to a coin trader.
        </p>
      </section>

      {query.isError && (
        <Panel title="Could not load your referral record">
          <p className="text-sm text-[#FCA5A5]" data-testid="referrals-error">
            {errMsg(query.error)}
          </p>
        </Panel>
      )}

      {data && (
        <>
          <Panel title="Partner Code & Attribution Link">
            <p className="text-sm text-[#9BAAC2]">{data.explanation}</p>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#1E3250] bg-[#050B14] px-4 py-3">
                <div className="min-w-0">
                  <span className="block text-[11px] font-medium text-[#6B7E9B]">Referral Code</span>
                  <code
                    className="gx-mono mt-0.5 block text-lg font-bold tracking-wider text-[#F2F5FA]"
                    data-testid="referrals-code"
                  >
                    {data.code}
                  </code>
                </div>
                <button
                  type="button"
                  className="gx-btn gx-btn-primary"
                  onClick={() => copy(data.code, "code")}
                  data-testid="referrals-copy-code"
                >
                  <Copy size={14} /> {copied === "code" ? "Copied" : "Copy code"}
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#1E3250] bg-[#050B14] px-4 py-3">
                <div className="min-w-0 flex-1">
                  <span className="block text-[11px] font-medium text-[#6B7E9B]">Attribution Link</span>
                  <span
                    className="gx-mono mt-0.5 block break-all text-xs text-[#4E8DF5]"
                    data-testid="referrals-link"
                  >
                    {data.link}
                  </span>
                </div>
                <button
                  type="button"
                  className="gx-btn gx-btn-secondary shrink-0"
                  onClick={() => copy(data.link, "link")}
                  data-testid="referrals-copy-link"
                >
                  <Share2 size={14} /> {copied === "link" ? "Copied" : "Copy link"}
                </button>
              </div>
            </div>
          </Panel>

          <section className="overflow-hidden rounded-[10px] border border-[#1E3250] bg-[#0F1C30]">
            <header className="border-b border-[#1E3250] px-5 py-3">
              <h2 className="gx-h3 text-[#F2F5FA]">Commission & Attribution Ledger</h2>
            </header>
            <div className="grid grid-cols-2 divide-y divide-[#1E3250] bg-[#050B14] sm:grid-cols-4 lg:grid-cols-7 lg:divide-x lg:divide-y-0">
              {ledgerMetrics.map((m) => (
                <div key={m.label} className="min-w-0 px-4 py-3.5">
                  <span className="block truncate text-[11px] font-medium text-[#6B7E9B]">
                    {m.label}
                  </span>
                  <span className={`gx-mono mt-1 block truncate text-base font-bold tabular-nums ${m.tone}`}>
                    {m.value}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-[#9BAAC2]">{m.hint}</span>
                </div>
              ))}
            </div>
          </section>

          <Panel title="Payout History">
            {(data.payouts || []).length === 0 ? (
              <p className="text-sm text-[#9BAAC2]">No payouts recorded yet.</p>
            ) : null}
            <ul
              className="divide-y divide-[#1E3250] rounded-[10px] border border-[#1E3250] bg-[#050B14]"
              data-testid="referrals-payouts"
            >
              {(data.payouts || []).map((payout: any) => (
                <li
                  key={payout.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm text-[#F2F5FA]"
                >
                  <span className="gx-mono font-bold tabular-nums text-[#22C58B]">
                    {payout.currency} {payout.total}
                  </span>
                  <span className="gx-chip border-[#1E3250] bg-[#162742] text-[#9BAAC2]">
                    {payout.status}
                  </span>
                  <span className="gx-mono text-xs text-[#9BAAC2]">
                    {payout.reference || "Reference pending"}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        </>
      )}
    </div>
  );
}
