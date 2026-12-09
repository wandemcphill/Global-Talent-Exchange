import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Megaphone, ShieldAlert } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { publicUrl } from "@/lib/publicPath";
import { fmt, label, useRefreshOwner } from "@/lib/owner";
import { nairaText, setMoneyRates, useMoneyRates } from "@/lib/money";
import { Btn, Chip, Coin, Empty, Loading, PageHeader, Panel, Stat } from "@/components/gtex/ui";
import { CoinTraderDesk } from "@/components/gtex/CoinTraderDesk";
import { TelemetrySparklineCard } from "@/components/gtex/ApexWidgets";

function Balances({ w, rates }: any) {
  const live = useMoneyRates();
  const nairaPerGtex = Number(rates?.naira_per_gtex) || live.nairaPerGtex;
  const nairaPerFan = Number(rates?.naira_per_fan) || live.nairaPerFan;
  const rows = [
    ["withdrawable", "Withdrawable", "good"],
    ["non_withdrawable", "Non-withdrawable", "default"],
    ["earned", "Earned", "default"],
    ["deposited", "Deposited", "default"],
    ["promotional", "Promotional", "warn"],
    ["pending_review", "Pending review", "warn"],
    ["exchange_activity", "Exchange & traders", "default"],
  ];
  return (
    <Panel
      eyebrow="Owner wallet · labelled balances"
      title="Balances"
      testid="balances-panel"
      className="lg:col-span-12"
    >
      <div className="mb-5">
        <TelemetrySparklineCard
          title="REAL-TIME TREASURY VELOCITY"
          subtitle="Unified GTEX Coin & Commercial Liquidity Curve"
          amount={Number(w.gtex_total || 0)}
          currency="GTX"
        />
      </div>
      <div className="grid grid-cols-2 gap-3 border-t border-[#162638] pt-4 md:grid-cols-4 lg:grid-cols-8">
        <Stat
          label="GTEX Coin total"
          value={
            <span className="gx-mono tabular-nums text-emerald-400">
              <Coin amount={w.gtex_total} />
            </span>
          }
          testid="balance-gtex-total"
        />
        <Stat
          label="Fan Coin"
          value={
            <span className="gx-mono tabular-nums text-amber-300">
              <Coin amount={w.fan_total} currency="FAN" />
            </span>
          }
          testid="balance-fan-total"
        />
        {rows.map(([k, l, tone]) => (
          <Stat
            key={k}
            label={l}
            value={
              <span className="gx-mono tabular-nums">
                {fmt(w[k])} <span className="text-emerald-400">GTX</span>{" "}
                <span className="text-slate-400">{nairaText(w[k], "GTEX")}</span>
              </span>
            }
            tone={tone}
            testid={`balance-${k}`}
          />
        ))}
      </div>
      <div className="mt-4 border-t border-[#162638] pt-3 text-xs leading-5 text-slate-400">
        <span className="gx-mono tabular-nums text-emerald-400">1 GTX = ₦{fmt(nairaPerGtex)}</span>{" "}
        and{" "}
        <span className="gx-mono tabular-nums text-amber-300">1 FAN = ₦{fmt(nairaPerFan, 2)}</span>.{" "}
        <span className="gx-mono tabular-nums text-amber-300">{fmt(live.fanPerGtex)} Fan Coin</span>{" "}
        equals <span className="gx-mono tabular-nums text-emerald-400">1 GTEX Coin</span>. Player
        wages and staff salaries are paid in Fan Coin. GTEX Coin buys players, facilities, and
        shares. Fan Coin is never withdrawable. Promotional GTX can be spent but not withdrawn. GTEX
        Coin total is your personal wallet. A credit from GTEX appears in that total. Club cash
        further down is a separate balance. Buying and selling through coin traders guarantees more
        value for money.
      </div>
    </Panel>
  );
}

function Deposit({ configured, rates, mode }: any) {
  const [amount, setAmount] = useState("5000");
  const [provider, setProvider] = useState<"korapay" | "paystack">("korapay");
  const [providerTouched, setProviderTouched] = useState(false);
  const [currency, setCurrency] = useState<"gtex" | "fan">("gtex");

  useEffect(() => {
    if (providerTouched || !configured || configured === true) return;
    if (!configured.korapay && configured.paystack) {
      setProvider("paystack");
    } else if (!configured.paystack && configured.korapay) {
      setProvider("korapay");
    }
  }, [configured, providerTouched]);

  const rate = Number(rates?.deposit_rate || 0);
  const fanRate = Number(rates?.fan_coin_deposit_rate || rates?.naira_per_fan || 0);
  const naira = Number(amount || 0);
  const gtxCoins =
    rates?.deposit_direction === "coin_per_fiat" ? naira * rate : naira / (rate || 1);
  const fanCoins = fanRate > 0 ? naira / fanRate : 0;
  const buyingFan = currency === "fan";
  const providerLabel = provider === "korapay" ? "KoraPay" : "Paystack";
  const go = async () => {
    if (buyingFan && fanRate <= 0) {
      toast.error("Fan Coin does not have a naira rate yet.");
      return;
    }
    try {
      const { data } = await api.post("/owner/deposits/init", {
        amount_ngn: Number(amount),
        provider,
        currency,
        callback_url: `${window.location.origin}${publicUrl(`/payment/callback?provider=${provider}`)}`,
      });
      window.location.href = data.authorization_url;
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  return (
    <Panel
      eyebrow={`${providerLabel} · NGN`}
      title="Deposit"
      testid="deposit-panel"
      className="lg:col-span-4"
    >
      <div className="mb-3 flex gap-2">
        {(["korapay", "paystack"] as const).map((p) => (
          <button
            key={p}
            type="button"
            data-testid={`deposit-provider-${p}`}
            onClick={() => {
              setProviderTouched(true);
              setProvider(p);
            }}
            className={`gx-btn flex-1 py-1 text-xs ${provider === p ? "gx-btn-primary" : "gx-btn-secondary"}`}
          >
            {p === "korapay" ? "KoraPay" : "Paystack"}
          </button>
        ))}
      </div>
      <div className="mb-3 flex gap-2">
        {(
          [
            ["gtex", "GTEX Coin"],
            ["fan", "Fan Coin"],
          ] as const
        ).map(([item, label]) => (
          <button
            key={item}
            type="button"
            data-testid={`deposit-currency-${item}`}
            onClick={() => setCurrency(item)}
            className={`gx-btn flex-1 py-1 text-xs ${
              currency === item
                ? item === "gtex"
                  ? "border border-emerald-400/50 bg-emerald-500/15 text-emerald-300"
                  : "border border-[#d4a24c]/50 bg-[#d4a24c]/15 text-amber-300"
                : "gx-btn-secondary"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <label className="gx-label">Amount (₦)</label>
      <input
        data-testid="deposit-amount-input"
        className="gx-input gx-mono tabular-nums"
        type="number"
        min={100}
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      <p className="mt-2 text-xs text-slate-400" data-testid="deposit-preview">
        This payment buys{" "}
        <b className="gx-mono tabular-nums text-emerald-400">{fmt(gtxCoins, 2)} GTX</b> at{" "}
        <span className="gx-mono tabular-nums">₦{fmt(rate)}</span> per GTEX Coin, or{" "}
        <b className="gx-mono tabular-nums text-amber-300">
          {fanRate > 0 ? `${fmt(fanCoins, 2)} FAN` : "Fan Coin once a rate is set"}
        </b>
        {fanRate > 0 ? (
          <>
            {" "}
            at <span className="gx-mono tabular-nums">₦{fmt(fanRate, 2)}</span> per Fan Coin
          </>
        ) : (
          ""
        )}
        . You selected{" "}
        <span className={buyingFan ? "font-semibold text-amber-300" : "font-semibold text-emerald-400"}>
          {buyingFan ? "Fan Coin" : "GTEX Coin"}
        </span>
        . {mode === "live" && <Chip tone="red">Live payments</Chip>}
      </p>
      <p
        className="mt-2 border border-[#d4a24c]/30 bg-[#050c15] p-2.5 text-xs leading-5 text-amber-200"
        data-testid="deposit-trader-value"
      >
        Buying and selling through verified coin traders guarantees more value for money. Coin
        traders buy GTEX Coin at <span className="gx-mono tabular-nums">₦50</span>, and a{" "}
        <span className="gx-mono tabular-nums">₦500,000</span> purchase includes{" "}
        <span className="gx-mono tabular-nums">300</span> extra coins. A{" "}
        <span className="gx-mono tabular-nums">₦1,000,000</span> purchase includes{" "}
        <span className="gx-mono tabular-nums">700</span> extra coins.
      </p>
      <Btn
        className="mt-3 w-full"
        disabled={!configured?.[provider] && configured !== true}
        onClick={go}
        data-testid="deposit-button"
      >
        Pay with {providerLabel} for {buyingFan ? "Fan Coin" : "GTEX Coin"}
      </Btn>
      {!configured?.[provider] && configured !== true && (
        <p className="mt-2 text-xs text-amber-300" data-testid="payment-provider-not-configured">
          {providerLabel} is not configured for live deposits. Select an enabled provider or use a
          verified Coin Trader.
        </p>
      )}
      <p className="mt-2 text-xs text-slate-500">
        GTEX Coin lands in your wallet as deposited coin. Fan Coin lands in your wallet and cannot be
        withdrawn. Staff contracts are paid in Fan Coin. After {providerLabel} verifies the payment,
        the coin you selected is credited.
      </p>
    </Panel>
  );
}

function Withdraw({ rates }: any) {
  const wRate = Number(rates?.withdrawal_rate || 0);
  const toNgn = (c: number) =>
    rates?.withdrawal_direction === "coin_per_fiat" ? c / (wRate || 1) : c * wRate;
  const refresh = useRefreshOwner();
  const [f, setF] = useState<any>({
    amount_coin: "",
    bank_name: "",
    account_number: "",
    account_name: "",
  });
  const { data: elig } = useQuery({
    queryKey: ["finance", "elig", f.amount_coin],
    queryFn: async () =>
      (
        await api.get("/owner/withdrawals/eligibility", {
          params: { amount: Number(f.amount_coin) || 1 },
        })
      ).data,
  });
  const submit = async () => {
    try {
      await api.post("/owner/withdrawals", { ...f, amount_coin: Number(f.amount_coin) });
      toast.success("Withdrawal submitted for review");
      refresh();
    } catch (e: any) {
      toast.error(errMsg(e));
    }
  };
  return (
    <Panel
      eyebrow="Payout · reviewed"
      title="Withdraw"
      testid="withdraw-panel"
      className="lg:col-span-8"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
        <input
          data-testid="withdraw-amount-input"
          className="gx-input gx-mono tabular-nums"
          placeholder="Amount (GTX)"
          value={f.amount_coin}
          onChange={(e) => setF({ ...f, amount_coin: e.target.value })}
        />
        <input
          data-testid="withdraw-bank-input"
          className="gx-input"
          placeholder="Bank"
          value={f.bank_name}
          onChange={(e) => setF({ ...f, bank_name: e.target.value })}
        />
        <input
          data-testid="withdraw-account-number-input"
          className="gx-input gx-mono tabular-nums"
          placeholder="10-digit NUBAN"
          value={f.account_number}
          onChange={(e) => setF({ ...f, account_number: e.target.value })}
        />
        <input
          data-testid="withdraw-account-name-input"
          className="gx-input"
          placeholder="Account name"
          value={f.account_name}
          onChange={(e) => setF({ ...f, account_name: e.target.value })}
        />
      </div>
      {elig && (
        <div
          className="mt-4 flex flex-wrap gap-2 border-t border-[#162638] pt-3"
          data-testid="withdraw-eligibility"
        >
          {Object.entries(elig.checks).map(([k, v]: any) => (
            <Chip key={k} tone={v ? "emerald" : "red"}>
              {label(k)}
            </Chip>
          ))}
          <Chip tone="blue">
            <span className="gx-mono tabular-nums">Integrity {elig.integrity_score}</span>
          </Chip>
          <Chip>
            <span className="gx-mono tabular-nums">
              KYC {elig.kyc_status} · required above {fmt(elig.kyc_threshold)}
            </span>
          </Chip>
        </div>
      )}
      <Btn
        className="mt-4 gx-mono tabular-nums"
        disabled={!elig?.eligible || !f.amount_coin}
        onClick={submit}
        data-testid="withdraw-submit-button"
      >
        Request withdrawal{f.amount_coin ? ` · ₦${fmt(toNgn(Number(f.amount_coin)))}` : ""}
      </Btn>
      <p className="mt-2 text-xs text-slate-500">
        Payouts follow the platform processor mode (manual bank transfer): an admin reviews every
        request, then pays it out to your bank account.
      </p>
      <p className="mt-2 text-xs text-slate-500">
        Every withdrawal goes to manual fraud review. Available in:{" "}
        {elig?.supported_countries?.join(", ")}. Only earned and deposited GTEX Coin is
        withdrawable.
      </p>
    </Panel>
  );
}

function SupportUnits({ data }: any) {
  const refresh = useRefreshOwner();
  const { data: world } = useQuery({
    queryKey: ["world-clubs"],
    queryFn: async () => (await api.get("/owner/world/clubs")).data.clubs,
  });
  const [club, setClub] = useState("");
  const [units, setUnits] = useState("1");
  const buy = async () => {
    try {
      const { data: r } = await api.post("/owner/support-units/buy", {
        club_id: club,
        units: Number(units),
      });
      toast.success(`You now hold ${r.units} units · ${r.tier}`);
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  return (
    <Panel
      eyebrow="Secondary · supporter status"
      title="Club Support Units"
      testid="support-units-panel"
      className="lg:col-span-6"
    >
      <div className="mb-4 flex gap-2 rounded-sm border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-200">
        <ShieldAlert size={16} className="shrink-0" />
        Support Units are supporter memberships. They are not shares, not an investment, and carry
        no dividends, returns or ownership rights. Any reward pools are discretionary and follow
        published platform rules.
      </div>
      <div className="flex flex-wrap gap-2">
        <select
          data-testid="support-club-select"
          className="gx-input flex-1"
          value={club}
          onChange={(e) => setClub(e.target.value)}
        >
          <option value="">Choose a club</option>
          {(world || []).map((c: any) => (
            <option key={c.club_id} value={c.club_id}>
              {c.club_name}
              {c.multi_club_group ? " (multi-club group)" : ""}
            </option>
          ))}
        </select>
        <input
          data-testid="support-units-input"
          className="gx-input gx-mono tabular-nums w-24"
          type="number"
          min={1}
          value={units}
          onChange={(e) => setUnits(e.target.value)}
        />
        <Btn
          variant="gold"
          disabled={!club}
          onClick={buy}
          data-testid="support-buy-button"
          className="gx-mono tabular-nums"
        >
          Support · {fmt(Number(units) * data.support_unit_price)} GTX
        </Btn>
      </div>
      <div className="mt-4 divide-y divide-[#162638] border border-[#162638] bg-[#050c15]">
        {data.support_units.map((h: any) => (
          <div key={h.club_id} className="p-3 text-sm">
            <p className="text-white">
              {h.club_name} · <span className="gx-mono tabular-nums">{h.units} units</span>{" "}
              <Chip tone="gold">{h.tier}</Chip>
            </p>
            <p className="mt-1 text-xs text-slate-400">{h.benefits.join(" · ")}</p>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function FanCoin({ data }: any) {
  const refresh = useRefreshOwner();
  const [amt, setAmt] = useState("100");
  const buy = async () => {
    try {
      const { data: r } = await api.post("/owner/fan-coin/buy", { amount: Number(amt) });
      toast.success(`+${fmt(r.fan_coin)} Fan Coin`);
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  return (
    <Panel
      eyebrow="Secondary · fan rail"
      title="Fan Coin"
      testid="fan-coin-panel"
      className="lg:col-span-6"
    >
      <p className="mb-3 text-sm text-slate-400">
        Convert <span className="font-semibold text-emerald-400">GTEX Coin</span> to{" "}
        <span className="font-semibold text-amber-300">Fan Coin</span> at{" "}
        <span className="gx-mono tabular-nums text-emerald-400">1 GTX</span> ={" "}
        <span className="gx-mono tabular-nums text-amber-300">{data.fan_coin_per_gtex} FAN</span> (
        <span className="gx-mono tabular-nums">{nairaText(1, "GTEX")}</span> ={" "}
        <span className="gx-mono tabular-nums">{nairaText(data.fan_coin_per_gtex, "FAN")}</span>).
        Wages are paid from Fan Coin. Fan Coin is non-withdrawable.
      </p>
      <div className="flex gap-2">
        <input
          data-testid="fan-coin-amount-input"
          className="gx-input gx-mono tabular-nums"
          type="number"
          min={1}
          value={amt}
          onChange={(e) => setAmt(e.target.value)}
        />
        <Btn variant="secondary" onClick={buy} data-testid="fan-coin-buy-button">
          Convert
        </Btn>
      </div>
    </Panel>
  );
}

function LedgerTable({ rows }: any) {
  return (
    <Panel
      eyebrow="Single source of truth"
      title="Unified ledger"
      testid="ledger-panel"
      className="lg:col-span-12"
    >
      {rows.length === 0 ? (
        <Empty title="No ledger events yet" />
      ) : (
        <div className="gx-scroll max-h-[520px] overflow-auto border border-[#162638] bg-[#050c15]">
          <table className="gx-table w-full min-w-[980px]">
            <thead>
              <tr>
                <th>Time</th>
                <th>Event</th>
                <th>From → To</th>
                <th>Cur</th>
                <th>Gross</th>
                <th>Fee</th>
                <th>Net</th>
                <th>Class</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e: any) => (
                <tr key={e.id} data-testid={`ledger-row-${e.id}`}>
                  <td className="gx-mono tabular-nums text-xs text-slate-500">
                    {new Date(e.created_at).toLocaleString("en-NG")}
                  </td>
                  <td className="capitalize text-white">
                    {label(e.event_type)}
                    <span className="block text-xs text-slate-500">{e.memo}</span>
                  </td>
                  <td className="gx-mono text-[11px] text-slate-400">
                    {e.source_account.split(":")[0]} → {e.destination_account.split(":")[0]}
                  </td>
                  <td>
                    <Chip tone={e.currency === "FAN_COIN" ? "gold" : "emerald"}>
                      {e.currency === "FAN_COIN" ? "FAN" : "GTX"}
                    </Chip>
                  </td>
                  <td className="gx-mono tabular-nums">{fmt(e.gross_amount, 2)}</td>
                  <td className="gx-mono tabular-nums text-slate-500">{fmt(e.platform_fee, 2)}</td>
                  <td
                    className={`gx-mono tabular-nums font-semibold ${
                      e.currency === "FAN_COIN" ? "text-amber-300" : "text-emerald-400"
                    }`}
                  >
                    {fmt(e.net_amount, 2)}
                  </td>
                  <td className="text-xs capitalize">{label(e.balance_class)}</td>
                  <td>
                    <Chip
                      tone={
                        e.status === "completed"
                          ? "emerald"
                          : e.status === "reversed"
                            ? "red"
                            : "gold"
                      }
                    >
                      {label(e.status)}
                    </Chip>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function SponsorNegotiationDesk({ clubs }: { clubs: any[] }) {
  const [selectedClub, setSelectedClub] = useState("");
  const activeClubId = selectedClub || clubs?.[0]?.club_id || "";

  const { data: sponsorData, isLoading } = useQuery({
    queryKey: ["sponsor-offers", activeClubId],
    queryFn: async () => (await api.get(`/owner/clubs/${activeClubId}/sponsors/offers`)).data,
    enabled: Boolean(activeClubId),
  });

  // Canonical Sponsorship Placement & Ads Feed integration
  const { data: stadiumPlacements } = useQuery({
    queryKey: ["sponsorship-placements", activeClubId],
    queryFn: async () => {
      try {
        const res = await api.post("/sponsorship/placements", {
          home_club_id: activeClubId,
          region_code: "NG",
        });
        return res.data?.placements || [];
      } catch {
        return [];
      }
    },
    enabled: Boolean(activeClubId),
  });

  const { data: sponsoredFeed } = useQuery({
    queryKey: ["sponsored-feed", activeClubId],
    queryFn: async () => {
      try {
        return (await api.get("/v2/feed/sponsored", { params: { limit: 4 } })).data;
      } catch {
        return null;
      }
    },
    enabled: Boolean(activeClubId),
  });

  if (!activeClubId) return null;

  return (
    <Panel
      eyebrow="Commercial Operations · Seasonal Revenue & Stadium Ad Surfaces"
      title="Existing sponsorship contracts"
      testid="sponsor-negotiation-desk"
      className="lg:col-span-12"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gtex-graphite pb-4">
        <div className="flex flex-wrap items-center gap-3">
          {clubs && clubs.length > 1 && (
            <select
              className="gx-input w-52"
              value={activeClubId}
              onChange={(e) => setSelectedClub(e.target.value)}
              data-testid="sponsor-club-select"
            >
              {clubs.map((c: any) => (
                <option key={c.club_id} value={c.club_id}>
                  {c.club_name}
                </option>
              ))}
            </select>
          )}
          {sponsorData && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-400">
                General Manager: <b className="text-white">{sponsorData.gm_name}</b> (Negotiation{" "}
                {sponsorData.gm_negotiation}/20)
              </span>
              <span className="text-slate-600">·</span>
              <span className="text-slate-400">
                Prestige:{" "}
                <b className="text-amber-300">
                  {sponsorData.club_prestige} ({sponsorData.prestige_tier})
                </b>
              </span>
              {Boolean(sponsorData.active_win_bonus_clause_gtex) && (
                <>
                  <span className="text-slate-600">·</span>
                  <span className="text-emerald-400 font-semibold">
                    Active Win Bonus: +{fmt(sponsorData.active_win_bonus_clause_gtex)} GTX
                  </span>
                </>
              )}
            </div>
          )}
        </div>
        <p className="text-xs text-slate-400">
          Sponsor offers are closed for club owners. Existing contracts stay on the books. New
          commercial packages are not sold here.
        </p>
      </div>

      {isLoading || !sponsorData ? (
        <Loading label="Loading sponsorship contracts" />
      ) : (
        <div className="mt-4 space-y-5">
          {sponsorData.active_deals && sponsorData.active_deals.length > 0 && (
            <div className="border border-[#162638] bg-[#050c15] p-4">
              <h5 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-300">
                Active Sponsorship Contracts
              </h5>
              <div className="grid gap-2 sm:grid-cols-2">
                {sponsorData.active_deals.map((deal: any) => (
                  <div
                    key={deal.id}
                    className="flex items-center justify-between border border-[#162638] bg-[#07111c] p-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-white">{deal.sponsor_name}</p>
                      <p className="text-[11px] text-slate-400">
                        {deal.slot} ·{" "}
                        <span className="gx-mono tabular-nums text-emerald-400">
                          {fmt(deal.per_match_gross)} GTX
                        </span>{" "}
                        / match
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <Chip tone="emerald">{deal.status}</Chip>
                      <p className="gx-mono tabular-nums mt-1 text-[10px] text-slate-400">
                        {deal.matches_remaining} matches left
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Canonical Stadium Ad Surfaces & Sponsored Broadcast Feed */}
          <div
            className="space-y-3 border border-[#162638] bg-[#050c15] p-4"
            data-testid="stadium-ad-placements"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-cyan-300">
                <Megaphone size={14} /> Canonical Stadium Surface Ad Placements
                (/sponsorship/placements)
              </span>
              <Chip tone="cyan">{stadiumPlacements?.length || 0} booked surfaces</Chip>
            </div>
            {!(stadiumPlacements && stadiumPlacements.length > 0) ? (
              <p className="text-xs text-slate-400">No stadium surfaces are booked.</p>
            ) : null}
            <div className="grid gap-2 text-xs sm:grid-cols-2 md:grid-cols-4">
              {(stadiumPlacements || []).map((pl: any, idx: number) => (
                <div
                  key={`${pl.surface}-${idx}`}
                  className="border border-[#162638] bg-[#07111c] p-2.5"
                >
                  <p className="text-[10px] font-bold uppercase text-slate-400">
                    {label(pl.surface)}
                  </p>
                  <p className="mt-0.5 font-bold text-white">{pl.sponsor_name}</p>
                  <p className="gx-mono tabular-nums mt-0.5 text-[10px] text-emerald-400">
                    {pl.campaign_code} · {label(pl.source || "active")}
                  </p>
                </div>
              ))}
            </div>
            {sponsoredFeed?.items?.length > 0 && (
              <p className="text-[11px] text-slate-400">
                Sponsored Broadcast Feed Active:{" "}
                <span className="gx-mono tabular-nums text-white">{sponsoredFeed.items.length}</span>{" "}
                promoted highlight clips generating matchday ad impressions.
              </p>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}

function ClubShareholderDesk({ clubs }: { clubs: any[] }) {
  const [selectedClub, setSelectedClub] = useState("");
  const activeClubId = selectedClub || clubs?.[0]?.club_id || "";
  const refresh = useRefreshOwner();
  const [dividendAmount, setDividendAmount] = useState("");
  const [takeoverUnits, setTakeoverUnits] = useState("10");
  const [distributing, setDistributing] = useState(false);
  const [bidding, setBidding] = useState(false);

  const {
    data: shData,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: ["club-shareholders", activeClubId],
    queryFn: async () => (await api.get(`/owner/clubs/${activeClubId}/shareholders`)).data,
    enabled: Boolean(activeClubId),
  });

  // Canonical Club Sale Market Valuation
  const { data: canonicalValuation } = useQuery({
    queryKey: ["club-sale-valuation", activeClubId],
    queryFn: async () => {
      try {
        return (await api.get(`/clubs/${activeClubId}/valuation`)).data;
      } catch {
        return null;
      }
    },
    enabled: Boolean(activeClubId),
  });

  const handleDistribute = async () => {
    if (!activeClubId) return;
    setDistributing(true);
    try {
      const body = dividendAmount ? { amount_gtex: Number(dividendAmount) } : {};
      const { data: res } = await api.post(
        `/owner/clubs/${activeClubId}/shareholders/distribute-dividend`,
        body,
      );
      toast.success(
        `Distributed ${fmt(res.total_distributed_gtex)} GTX dividend across ${res.recipient_count} shareholders!`,
      );
      setDividendAmount("");
      await refetch();
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setDistributing(false);
    }
  };

  const handleTakeoverBid = async () => {
    if (!activeClubId) return;
    setBidding(true);
    try {
      const unitsNum = Number(takeoverUnits) || 10;
      const { data: res } = await api.post(
        `/owner/clubs/${activeClubId}/shareholders/takeover-bid`,
        {
          units: unitsNum,
        },
      );
      toast.success(
        `Acquired ${res.units} units in ${res.club_name || shData?.club_name}! Tier: ${res.tier}`,
      );
      await refetch();
      refresh();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBidding(false);
    }
  };

  if (!activeClubId) return null;

  return (
    <Panel
      eyebrow="Governance, Equity & Dividends"
      title="Club Equity, Minority Share Dividends & Takeover Desk"
      testid="club-shareholder-dividend-desk"
      className="lg:col-span-12"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gtex-graphite pb-4">
        <div className="flex flex-wrap items-center gap-3">
          {clubs && clubs.length > 1 && (
            <select
              className="gx-input w-52"
              value={activeClubId}
              onChange={(e) => setSelectedClub(e.target.value)}
              data-testid="shareholder-club-select"
            >
              {clubs.map((c: any) => (
                <option key={c.club_id} value={c.club_id}>
                  {c.club_name}
                </option>
              ))}
            </select>
          )}
          {shData && (
            <span className="text-xs text-slate-300">
              Valuation:{" "}
              <b className="gx-mono tabular-nums text-emerald-400">
                {fmt(canonicalValuation?.estimated_valuation_coin ?? shData.valuation_gtex)} GTX
              </b>{" "}
              · Prestige{" "}
              <span className="gx-mono tabular-nums text-amber-300">
                {shData.prestige} ({shData.prestige_tier})
              </span>
            </span>
          )}
        </div>
        <p className="text-xs text-slate-400">
          Minority support units entitle fans and co-owners to seasonal TV/competition prize
          dividend pools.
        </p>
      </div>

      {isLoading || !shData ? (
        <Loading label="Reading club shareholder registry" />
      ) : (
        <div className="mt-4 space-y-6">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Stat
              label="Total Minority Units"
              value={`${fmt(shData.total_minority_units)} Units`}
              testid="sh-total-units"
            />
            <Stat
              label="Accrued Dividend Pool"
              value={<Coin amount={shData.accrued_dividend_pool_gtex} />}
              tone="good"
              testid="sh-accrued-pool"
            />
            <Stat
              label="Shareholder Count"
              value={fmt(shData.shareholder_count)}
              testid="sh-count"
            />
            <Stat
              label="Your Holding / Takeover Goal"
              value={`${fmt(shData.my_units)} / ${fmt(shData.minority_takeover_threshold_units)}`}
              tone={shData.my_units >= shData.minority_takeover_threshold_units ? "good" : "warn"}
              testid="sh-my-units"
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-3 border border-[#162638] bg-[#050c15] p-4">
              <div>
                <h5 className="text-sm font-bold text-white">Distribute Seasonal Dividend</h5>
                <p className="mt-0.5 text-xs text-slate-400">
                  Distribute funds from the accrued TV rights and prize pool (
                  <span className="gx-mono tabular-nums text-emerald-400">
                    {fmt(shData.accrued_dividend_pool_gtex)} GTX
                  </span>
                  ) proportionally to all minority shareholders.
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="number"
                  min={100}
                  max={25000}
                  className="gx-input gx-mono tabular-nums flex-1"
                  placeholder={`Amount (defaults to ${fmt(shData.accrued_dividend_pool_gtex)} GTX)`}
                  value={dividendAmount}
                  onChange={(e) => setDividendAmount(e.target.value)}
                  data-testid="dividend-amount-input"
                />
                <Btn
                  variant="gold"
                  disabled={distributing}
                  onClick={handleDistribute}
                  data-testid="distribute-dividend-btn"
                >
                  {distributing ? "Distributing…" : "Distribute Seasonal Dividend"}
                </Btn>
              </div>
            </div>

            <div className="space-y-3 border border-[#162638] bg-[#050c15] p-4">
              <div>
                <h5 className="text-sm font-bold text-white">
                  Acquire Minority Stake / Takeover Units
                </h5>
                <p className="mt-0.5 text-xs text-slate-400">
                  Purchase additional minority equity units to increase your dividend entitlement
                  and work toward the{" "}
                  <span className="gx-mono tabular-nums text-white">
                    {shData.minority_takeover_threshold_units}-unit
                  </span>{" "}
                  co-chair takeover threshold.
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="number"
                  min={1}
                  max={500}
                  className="gx-input gx-mono tabular-nums sm:w-28"
                  value={takeoverUnits}
                  onChange={(e) => setTakeoverUnits(e.target.value)}
                  data-testid="takeover-units-input"
                />
                <Btn
                  variant="primary"
                  className="flex-1"
                  disabled={bidding}
                  onClick={handleTakeoverBid}
                  data-testid="takeover-bid-btn"
                >
                  {bidding ? "Acquiring…" : "Acquire Minority Stake / Takeover Units"}
                </Btn>
              </div>
            </div>
          </div>

          <div className="border border-[#162638] bg-[#050c15] p-4">
            <h5 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-300">
              Club Shareholder Registry ({shData.shareholders?.length || 0} Investors)
            </h5>
            {!shData.shareholders || shData.shareholders.length === 0 ? (
              <p className="py-3 text-center text-xs text-slate-400">
                No minority shareholders registered yet.
              </p>
            ) : (
              <div className="gx-scroll overflow-x-auto">
                <table className="gx-table w-full min-w-[640px]">
                  <thead>
                    <tr>
                      <th>Shareholder</th>
                      <th>Units Held</th>
                      <th>Share %</th>
                      <th>Tier</th>
                      <th>Est. Seasonal Dividend</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shData.shareholders.map((sh: any) => (
                      <tr key={sh.user_id} data-testid={`shareholder-row-${sh.user_id}`}>
                        <td className="font-semibold text-white">{sh.username}</td>
                        <td className="gx-mono tabular-nums">{fmt(sh.units)}</td>
                        <td className="gx-mono tabular-nums text-cyan-300">{sh.share_pct}%</td>
                        <td>
                          {sh.tier ? (
                            <Chip tone="gold">{sh.tier}</Chip>
                          ) : (
                            <span className="text-xs text-slate-500">—</span>
                          )}
                        </td>
                        <td className="gx-mono tabular-nums text-emerald-400">
                          {fmt(sh.estimated_dividend_gtex)} GTX
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}

export default function Finance() {
  const { data, isLoading } = useQuery({
    queryKey: ["finance"],
    queryFn: async () => (await api.get("/owner/finance")).data,
  });
  if (data?.naira_per_gtex) {
    setMoneyRates({
      nairaPerGtex: Number(data.naira_per_gtex),
      nairaPerFan: Number(data.naira_per_fan),
      fanPerGtex: Number(data.fan_coin_per_gtex),
    });
  }
  if (isLoading || !data) return <Loading label="Reading the ledger" />;
  return (
    <div data-testid="finance-page" className="min-w-0 overflow-x-hidden">
      <PageHeader
        eyebrow="Finance · Treasury & Settlement Ledger"
        title="Money, clearly labelled"
        sub="Every coin amount shows its naira value. Wages are Fan Coin. Transfer fees and shares stay in GTEX Coin."
      />
      <div className="grid min-w-0 gap-6 lg:grid-cols-12">
        <Balances w={data.wallet} rates={data} />
        {data.ecosystem_waterfall && (
          <Panel
            eyebrow="Ecosystem Revenue Recycling · Giving Back to Club Owners"
            title="TV Broadcast, Competition Grants & Jackpot Waterfall"
            className="lg:col-span-12"
            testid="finance-ecosystem-waterfall"
          >
            <div className="grid gap-4 md:grid-cols-4">
              <Stat
                label="40% TV Broadcast Pool"
                value={<Coin amount={data.ecosystem_waterfall.tv_broadcast_pool_gtex ?? 0} />}
              />
              <Stat
                label="35% Competition Prize Pool"
                value={<Coin amount={data.ecosystem_waterfall.competition_prize_pool_gtex ?? 0} />}
              />
              <Stat
                label="25% Global Jackpot Pool"
                value={<Coin amount={data.ecosystem_waterfall.jackpot_ecosystem_pool_gtex ?? 0} />}
              />
              <Stat
                label="Your Club TV & Grant Earnings"
                value={
                  <Coin
                    amount={
                      Number(data.ecosystem_waterfall.club_tv_revenue_gtex || 0) +
                      Number(data.ecosystem_waterfall.club_competition_grants_gtex || 0)
                    }
                  />
                }
                tone="good"
              />
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <span>
                Platform fees from transfers, regen sales, and gifting rakes recycle back into TV
                rights, competition grants, and the GTEX Jackpot.
              </span>
              <Link to="/app/jackpot" className="text-amber-300 hover:underline font-semibold">
                Open Global Jackpot Hub →
              </Link>
            </div>
          </Panel>
        )}
        {data.clubs.map((c: any) => (
          <Panel
            key={c.club_id}
            eyebrow="Club treasury"
            title={c.club_name}
            className="lg:col-span-6"
            testid={`treasury-${c.club_id}`}
          >
            <div className="grid grid-cols-3 gap-4">
              <Stat label="Cash" value={<Coin amount={c.cash_gtex} />} />
              <Stat label="Distributable" value={<Coin amount={c.distributable} />} />
              <Stat label="Held payouts" value={<Coin amount={c.pending_payouts} />} />
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[#162638] pt-3">
              <Stat
                label="Deposited"
                value={
                  <span className="gx-mono tabular-nums">
                    {fmt(c.deposited ?? c.funding_breakdown?.deposited ?? 0)}
                  </span>
                }
                tone="good"
              />
              <Stat
                label="Promotional"
                value={
                  <span className="gx-mono tabular-nums">
                    {fmt(c.promotional ?? c.funding_breakdown?.promotional ?? 0)}
                  </span>
                }
                tone="warn"
              />
              <Stat
                label="Earned"
                value={
                  <span className="gx-mono tabular-nums">
                    {fmt(c.earned ?? c.funding_breakdown?.earned ?? 0)}
                  </span>
                }
              />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1.5 border-t border-[#162638] pt-3 text-sm">
              {Object.entries(c.earnings_sources).map(([k, v]: any) => (
                <div key={k} className="flex justify-between gap-2">
                  <span className="truncate capitalize text-slate-400">{label(k)}</span>
                  <span className="gx-mono tabular-nums shrink-0 text-emerald-400">{fmt(v)}</span>
                </div>
              ))}
            </div>
          </Panel>
        ))}
        <SponsorNegotiationDesk clubs={data.clubs} />
        <ClubShareholderDesk clubs={data.clubs} />
        <Deposit
          configured={data.payment_providers || data.paystack_configured}
          rates={data.treasury_rates}
          mode={data.paystack_mode}
        />
        <Withdraw rates={data.treasury_rates} />
        {data.withdrawals.length > 0 && (
          <Panel
            eyebrow="History"
            title="Withdrawals"
            className="lg:col-span-12"
            testid="withdrawals-history"
          >
            <div className="divide-y divide-[#162638] border border-[#162638] bg-[#050c15]">
              {data.withdrawals.map((w: any) => (
                <p
                  key={w.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm text-slate-300"
                >
                  <span className="gx-mono tabular-nums">
                    <span className="font-semibold text-emerald-400">{fmt(w.amount_coin)} GTX</span>{" "}
                    → {w.bank_name} ****{w.account_last4}
                  </span>
                  <Chip
                    tone={
                      w.status === "approved" ? "emerald" : w.status === "rejected" ? "red" : "gold"
                    }
                  >
                    {label(w.status)}
                  </Chip>
                </p>
              ))}
            </div>
          </Panel>
        )}
        <LedgerTable rows={data.ledger} />
        <FanCoin data={data} />
        <SupportUnits data={data} />
        <CoinTraderDesk />
      </div>
    </div>
  );
}
