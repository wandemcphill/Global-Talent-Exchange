import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRightLeft, Lock, Megaphone, ShieldAlert, Wallet } from "lucide-react";
import { depositCoinPreview, withdrawalNairaPreview } from "@/lib/depositPreview";
import { displayFiledNumber, filedAmount, filedSum, filedTotal } from "@/lib/filedMetric";
import { api, errMsg } from "@/lib/api";
import { publicUrl } from "@/lib/publicPath";
import { fmt, label, useRefreshOwner } from "@/lib/owner";
import { nairaText, setMoneyRates, useMoneyRates } from "@/lib/money";
import { Btn, Chip, Coin, Empty, Loading, PageHeader, Panel, Stat } from "@/components/gtex/ui";
import { CoinTraderDesk } from "@/components/gtex/CoinTraderDesk";

function Balances({ w, rates, clubCashTotal }: any) {
  const live = useMoneyRates();
  const nairaPerGtex = Number(rates?.naira_per_gtex) || live.nairaPerGtex;
  const nairaPerFan = Number(rates?.naira_per_fan) || live.nairaPerFan;
  const subLedgerRows: Array<[string, string, string]> = [
    ["withdrawable", "Withdrawable", "text-[#22C58B]"],
    ["non_withdrawable", "Non-withdrawable", "text-[#F2F5FA]"],
    ["earned", "Earned", "text-[#F2F5FA]"],
    ["deposited", "Deposited", "text-[#F2F5FA]"],
    ["promotional", "Promotional", "text-[#EFA83B]"],
    ["pending_review", "Pending review", "text-[#EFA83B]"],
    ["exchange_activity", "Exchange & traders", "text-[#9BAAC2]"],
  ];

  return (
    <Panel
      title="Dual-Currency Treasury Statement"
      eyebrow="Personal owner wallet · separate from club cash"
      testid="balances-panel"
      className="lg:col-span-12"
      action={
        <div className="gx-mono flex flex-wrap items-center gap-2 text-[11px] text-[#9BAAC2]">
          <span className="rounded-md border border-[#1E3250] bg-[#050B14] px-2.5 py-1">
            1 GTX = <b className="text-[#22C58B]">₦{fmt(nairaPerGtex)}</b>
          </span>
          <span className="rounded-md border border-[#1E3250] bg-[#050B14] px-2.5 py-1">
            1 FAN = <b className="text-[#E8C766]">₦{fmt(nairaPerFan, 2)}</b>
          </span>
        </div>
      }
    >
      {/* Primary Dual-Currency Statement Split */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* GTEX Coin — Operational Emerald (#22C58B) */}
        <div className="rounded-[10px] border border-[#22C58B]/35 bg-[#050B14] p-4 sm:p-5 lg:col-span-8">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1E3250] pb-4">
            <div>
              <div className="flex items-center gap-2">
                <Wallet size={15} className="text-[#22C58B]" />
                <p className="text-xs font-semibold text-[#9BAAC2]">
                  GTEX Coin — Personal Settlement Wallet
                </p>
              </div>
              <div
                className="gx-mono tabular-nums mt-2 text-2xl font-black text-[#F2F5FA] sm:text-3xl"
                data-testid="balance-gtex-total"
              >
                {filedAmount(w.gtex_total) == null ? "Not filed" : <Coin amount={w.gtex_total} />}
              </div>
            </div>
            <div className="rounded-[8px] border border-[#1E3250] bg-[#0F1C30] px-3 py-2 text-right">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#9BAAC2]">
                Club Cash (Separate)
              </p>
              <p className="gx-mono tabular-nums mt-0.5 text-sm font-bold text-[#22C58B]">
                {clubCashTotal == null ? "Not filed" : `${fmt(clubCashTotal)} GTX`}
              </p>
            </div>
          </div>

          {/* Compact 1px-Divided Sub-Ledger Breakdown */}
          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {subLedgerRows.map(([k, rowLabel, colorCls]) => (
              <div
                key={k}
                data-testid={`balance-${k}`}
                className="min-w-0 border-l border-[#1E3250] pl-3"
              >
                <dt className="truncate text-[11px] font-medium text-[#9BAAC2]">{rowLabel}</dt>
                <dd className={`gx-mono tabular-nums mt-0.5 text-sm font-bold ${colorCls}`}>
                  {displayFiledNumber(w[k])}{" "}
                  <span className="text-[10px] font-semibold text-[#22C58B]">GTX</span>
                </dd>
                <span className="gx-mono block text-[10px] text-[#6B7E9B]">
                  {filedAmount(w[k]) == null ? "Not filed" : nairaText(w[k], "GTEX")}
                </span>
              </div>
            ))}
          </dl>
        </div>

        {/* Fan Coin — Champagne Gold (#E8C766) */}
        <div className="flex flex-col justify-between rounded-[10px] border border-[#E8C766]/35 bg-[#050B14] p-4 sm:p-5 lg:col-span-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#9BAAC2]">
                Fan Coin — Wages & Utility Reserve
              </p>
              <Chip tone="gold">Non-withdrawable</Chip>
            </div>
            <div
              className="gx-mono tabular-nums mt-2 text-2xl font-black text-[#E8C766] sm:text-3xl"
              data-testid="balance-fan-total"
            >
              {filedAmount(w.fan_total) == null ? "Not filed" : <Coin amount={w.fan_total} currency="FAN" />}
            </div>
            <div className="mt-3 flex items-start gap-2 rounded-[8px] border border-[#E8C766]/25 bg-[#0F1C30] p-3 text-xs leading-5 text-[#9BAAC2]">
              <Lock size={14} className="mt-0.5 shrink-0 text-[#E8C766]" />
              <span>
                Fan Coin pays player wages and staff salaries and is{" "}
                <strong className="text-[#F2F5FA]">never withdrawable</strong>.{" "}
                <span className="gx-mono text-[#E8C766]">{fmt(live.fanPerGtex)} FAN</span> equals{" "}
                <span className="gx-mono text-[#22C58B]">1 GTX</span>.
              </span>
            </div>
          </div>

          <p className="mt-4 border-t border-[#1E3250] pt-3 text-[11px] leading-5 text-[#6B7E9B]">
            GTEX Coin buys players, facilities, and shares. Promotional GTX can be spent but not
            withdrawn. Buying and selling through verified coin traders guarantees better value.
          </p>
        </div>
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
  const gtxCoins = depositCoinPreview({
    amountNgn: amount,
    rate: rates?.deposit_rate,
    direction: rates?.deposit_direction,
  });
  const naira = Number(amount);
  const fanCoins = fanRate > 0 && Number.isFinite(naira) && naira > 0 ? naira / fanRate : null;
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
      title="Deposit Funds"
      eyebrow={`${providerLabel} · NGN Settlement`}
      testid="deposit-panel"
      className="lg:col-span-5"
      action={mode === "live" ? <Chip tone="red">Live payments</Chip> : undefined}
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
            className={`gx-btn flex-1 py-1.5 text-xs ${
              provider === p ? "gx-btn-primary" : "gx-btn-secondary"
            }`}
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
        ).map(([item, itemLabel]) => (
          <button
            key={item}
            type="button"
            data-testid={`deposit-currency-${item}`}
            onClick={() => setCurrency(item)}
            className={`gx-btn flex-1 py-1.5 text-xs ${
              currency === item
                ? item === "gtex"
                  ? "border border-[#22C58B]/60 bg-[#22C58B]/15 text-[#22C58B]"
                  : "border border-[#E8C766]/60 bg-[#E8C766]/15 text-[#E8C766]"
                : "gx-btn-secondary"
            }`}
          >
            {itemLabel}
          </button>
        ))}
      </div>
      <label className="gx-label" htmlFor="deposit-amount-input">
        Amount (₦)
      </label>
      <input
        id="deposit-amount-input"
        data-testid="deposit-amount-input"
        className="gx-input gx-mono tabular-nums"
        type="number"
        min={100}
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      <p className="mt-2.5 text-xs leading-5 text-[#9BAAC2]" data-testid="deposit-preview">
        This payment buys{" "}
        <b className="gx-mono tabular-nums text-[#22C58B]">
          {gtxCoins == null ? "Not filed" : `${fmt(gtxCoins, 2)} GTX`}
        </b>{" "}
        at{" "}
        <span className="gx-mono tabular-nums text-[#F2F5FA]">
          {rate > 0 ? `₦${fmt(rate)}` : "Not filed"}
        </span>{" "}
        per GTEX Coin, or{" "}
        <b className="gx-mono tabular-nums text-[#E8C766]">
          {fanCoins == null ? "Fan Coin once a rate is set" : `${fmt(fanCoins, 2)} FAN`}
        </b>
        {fanRate > 0 ? (
          <>
            {" "}
            at <span className="gx-mono tabular-nums text-[#F2F5FA]">₦{fmt(fanRate, 2)}</span> per
            Fan Coin
          </>
        ) : (
          ""
        )}
        . Selected:{" "}
        <span
          className={
            buyingFan ? "font-semibold text-[#E8C766]" : "font-semibold text-[#22C58B]"
          }
        >
          {buyingFan ? "Fan Coin" : "GTEX Coin"}
        </span>
        .
      </p>
      <p
        className="mt-2.5 rounded-[8px] border border-[#D4AF37]/30 bg-[#050B14] p-3 text-xs leading-5 text-[#E8C766]"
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
        disabled={(!configured?.[provider] && configured !== true) || (!buyingFan && gtxCoins == null) || (buyingFan && fanRate <= 0)}
        onClick={go}
        data-testid="deposit-button"
      >
        Pay with {providerLabel} for {buyingFan ? "Fan Coin" : "GTEX Coin"}
      </Btn>
      {!configured?.[provider] && configured !== true && (
        <p className="mt-2 text-xs text-[#EFA83B]" data-testid="payment-provider-not-configured">
          {providerLabel} is not configured for live deposits. Select an enabled provider or use a
          verified Coin Trader.
        </p>
      )}
      <p className="mt-2 text-[11px] leading-5 text-[#6B7E9B]">
        GTEX Coin lands in your wallet as deposited coin. Fan Coin lands in your wallet and cannot
        be withdrawn. After {providerLabel} verifies the payment, the selected currency is credited.
      </p>
    </Panel>
  );
}

function Withdraw({ rates }: any) {
  const refresh = useRefreshOwner();
  const [f, setF] = useState<any>({
    amount_coin: "",
    bank_name: "",
    account_number: "",
    account_name: "",
  });
  const coinAmount = filedAmount(f.amount_coin);
  const nairaQuote = withdrawalNairaPreview({
    amountCoin: String(f.amount_coin ?? ""),
    rate: rates?.withdrawal_rate,
    direction: rates?.withdrawal_direction,
  });
  const { data: elig } = useQuery({
    queryKey: ["finance", "elig", f.amount_coin],
    enabled: coinAmount != null && coinAmount > 0,
    queryFn: async () =>
      (
        await api.get("/owner/withdrawals/eligibility", {
          params: { amount: coinAmount },
        })
      ).data,
  });
  const submit = async () => {
    if (coinAmount == null || coinAmount <= 0 || nairaQuote == null) {
      toast.error("Enter a coin amount after the withdrawal rate has loaded.");
      return;
    }
    try {
      await api.post("/owner/withdrawals", { ...f, amount_coin: coinAmount });
      toast.success("Withdrawal submitted for review");
      refresh();
    } catch (e: any) {
      toast.error(errMsg(e));
    }
  };
  return (
    <Panel
      title="Withdraw to Bank"
      eyebrow="Manual fraud & settlement review · GTEX Coin only"
      testid="withdraw-panel"
      className="lg:col-span-7"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="gx-label" htmlFor="withdraw-amount-input">
            Amount (GTX)
          </label>
          <input
            id="withdraw-amount-input"
            data-testid="withdraw-amount-input"
            className="gx-input gx-mono tabular-nums"
            placeholder="Amount (GTX)"
            value={f.amount_coin}
            onChange={(e) => setF({ ...f, amount_coin: e.target.value })}
          />
        </div>
        <div>
          <label className="gx-label" htmlFor="withdraw-bank-input">
            Bank Name
          </label>
          <input
            id="withdraw-bank-input"
            data-testid="withdraw-bank-input"
            className="gx-input"
            placeholder="Bank"
            value={f.bank_name}
            onChange={(e) => setF({ ...f, bank_name: e.target.value })}
          />
        </div>
        <div>
          <label className="gx-label" htmlFor="withdraw-account-number-input">
            10-Digit NUBAN
          </label>
          <input
            id="withdraw-account-number-input"
            data-testid="withdraw-account-number-input"
            className="gx-input gx-mono tabular-nums"
            placeholder="10-digit NUBAN"
            value={f.account_number}
            onChange={(e) => setF({ ...f, account_number: e.target.value })}
          />
        </div>
        <div>
          <label className="gx-label" htmlFor="withdraw-account-name-input">
            Account Name
          </label>
          <input
            id="withdraw-account-name-input"
            data-testid="withdraw-account-name-input"
            className="gx-input"
            placeholder="Account name"
            value={f.account_name}
            onChange={(e) => setF({ ...f, account_name: e.target.value })}
          />
        </div>
      </div>

      {elig && (
        <div
          className="mt-4 flex flex-wrap gap-2 border-t border-[#1E3250] pt-3"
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

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <Btn
          className="gx-mono tabular-nums"
          disabled={!elig?.eligible || coinAmount == null || coinAmount <= 0 || nairaQuote == null}
          onClick={submit}
          data-testid="withdraw-submit-button"
        >
          Request withdrawal{nairaQuote == null ? "" : ` · ₦${fmt(nairaQuote)}`}
        </Btn>
        <span className="text-[11px] text-[#6B7E9B]">
          Only earned and deposited GTEX Coin is withdrawable.
        </span>
      </div>

      <p className="mt-3 border-t border-[#1E3250] pt-3 text-[11px] leading-5 text-[#6B7E9B]">
        Payouts follow the platform processor mode (manual bank transfer): an admin reviews every
        request before settlement. Available in: {elig?.supported_countries?.join(", ") || "NG"}.
      </p>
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
      title="Convert GTEX Coin to Fan Coin"
      eyebrow="Treasury conversion desk · non-withdrawable utility rail"
      testid="fan-coin-panel"
      className="lg:col-span-6"
    >
      <p className="mb-3 text-sm leading-6 text-[#9BAAC2]">
        Convert <span className="font-semibold text-[#22C58B]">GTEX Coin</span> to{" "}
        <span className="font-semibold text-[#E8C766]">Fan Coin</span> at{" "}
        <span className="gx-mono tabular-nums text-[#22C58B]">1 GTX</span> ={" "}
        <span className="gx-mono tabular-nums text-[#E8C766]">{data.fan_coin_per_gtex} FAN</span> (
        <span className="gx-mono tabular-nums text-[#F2F5FA]">{nairaText(1, "GTEX")}</span> ={" "}
        <span className="gx-mono tabular-nums text-[#F2F5FA]">
          {nairaText(data.fan_coin_per_gtex, "FAN")}
        </span>
        ). Wages are paid from Fan Coin. Fan Coin is non-withdrawable.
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
          <ArrowRightLeft size={13} />
          <span>Convert</span>
        </Btn>
      </div>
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
      title="Club Support Units"
      eyebrow="Supporter memberships · non-equity"
      testid="support-units-panel"
      className="lg:col-span-6"
    >
      <div className="mb-4 flex gap-2 rounded-[8px] border border-[#EFA83B]/30 bg-[#050B14] p-3 text-xs leading-5 text-[#E8C766]">
        <ShieldAlert size={16} className="mt-0.5 shrink-0 text-[#EFA83B]" />
        <span>
          Support Units are supporter memberships. They are not shares, not an investment, and carry
          no dividends, returns or ownership rights. Any reward pools are discretionary and follow
          published platform rules.
        </span>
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
      {data.support_units?.length > 0 && (
        <div className="mt-4 divide-y divide-[#1E3250] rounded-[8px] border border-[#1E3250] bg-[#050B14]">
          {data.support_units.map((h: any) => (
            <div key={h.club_id} className="p-3 text-sm">
              <p className="text-[#F2F5FA]">
                {h.club_name} · <span className="gx-mono tabular-nums">{h.units} units</span>{" "}
                <Chip tone="gold">{h.tier}</Chip>
              </p>
              <p className="mt-1 text-xs text-[#9BAAC2]">{h.benefits.join(" · ")}</p>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

function LedgerTable({ rows }: any) {
  return (
    <Panel
      title="Chronological Transaction Ledger"
      eyebrow="Single source of truth · auditable settlement log"
      testid="ledger-panel"
      className="lg:col-span-12"
      action={
        <span className="gx-mono text-xs text-[#9BAAC2]">
          {rows.length} {rows.length === 1 ? "entry" : "entries"}
        </span>
      }
    >
      {rows.length === 0 ? (
        <Empty title="No ledger events yet" body="Deposits, wages, transfers, and settlements will appear here chronologically." />
      ) : (
        <div className="gx-scroll max-h-[520px] overflow-auto rounded-[8px] border border-[#1E3250] bg-[#050B14]">
          <table className="gx-table w-full min-w-[960px]">
            <thead className="sticky top-0 z-10">
              <tr>
                <th>Timestamp</th>
                <th>Event</th>
                <th>From → To</th>
                <th>Currency</th>
                <th className="text-right">Gross</th>
                <th className="text-right">Fee</th>
                <th className="text-right">Net</th>
                <th>Class</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e: any) => (
                <tr key={e.id} data-testid={`ledger-row-${e.id}`}>
                  <td className="gx-mono tabular-nums whitespace-nowrap text-xs text-[#6B7E9B]">
                    {new Date(e.created_at).toLocaleString("en-NG")}
                  </td>
                  <td className="capitalize text-[#F2F5FA]">
                    {label(e.event_type)}
                    {e.memo && <span className="block text-xs text-[#6B7E9B]">{e.memo}</span>}
                  </td>
                  <td className="gx-mono text-[11px] text-[#9BAAC2]">
                    {e.source_account.split(":")[0]} → {e.destination_account.split(":")[0]}
                  </td>
                  <td>
                    <Chip tone={e.currency === "FAN_COIN" ? "gold" : "emerald"}>
                      {e.currency === "FAN_COIN" ? "FAN" : "GTX"}
                    </Chip>
                  </td>
                  <td className="gx-mono tabular-nums text-right">{fmt(e.gross_amount, 2)}</td>
                  <td className="gx-mono tabular-nums text-right text-[#6B7E9B]">
                    {fmt(e.platform_fee, 2)}
                  </td>
                  <td
                    className={`gx-mono tabular-nums text-right font-semibold ${
                      e.currency === "FAN_COIN" ? "text-[#E8C766]" : "text-[#22C58B]"
                    }`}
                  >
                    {fmt(e.net_amount, 2)}
                  </td>
                  <td className="text-xs capitalize text-[#9BAAC2]">{label(e.balance_class)}</td>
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
      title="Existing Sponsorship Contracts"
      eyebrow="Commercial operations · seasonal revenue & stadium ad surfaces"
      testid="sponsor-negotiation-desk"
      className="lg:col-span-12"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E3250] pb-4">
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
              <span className="text-[#9BAAC2]">
                General Manager: <b className="text-[#F2F5FA]">{sponsorData.gm_name}</b>{" "}
                (Negotiation {sponsorData.gm_negotiation}/20)
              </span>
              <span className="text-[#2E4A73]">·</span>
              <span className="text-[#9BAAC2]">
                Prestige:{" "}
                <b className="text-[#E8C766]">
                  {sponsorData.club_prestige} ({sponsorData.prestige_tier})
                </b>
              </span>
              {Boolean(sponsorData.active_win_bonus_clause_gtex) && (
                <>
                  <span className="text-[#2E4A73]">·</span>
                  <span className="font-semibold text-[#22C58B]">
                    Active Win Bonus: +{fmt(sponsorData.active_win_bonus_clause_gtex)} GTX
                  </span>
                </>
              )}
            </div>
          )}
        </div>
        <p className="text-xs text-[#9BAAC2]">
          Sponsor offers are closed for club owners. Existing contracts stay on the books.
        </p>
      </div>

      {isLoading || !sponsorData ? (
        <Loading label="Loading sponsorship contracts" />
      ) : (
        <div className="mt-4 space-y-4">
          {sponsorData.active_deals && sponsorData.active_deals.length > 0 && (
            <div className="rounded-[8px] border border-[#1E3250] bg-[#050B14] p-4">
              <h5 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#9BAAC2]">
                Active Sponsorship Contracts
              </h5>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {sponsorData.active_deals.map((deal: any) => (
                  <div
                    key={deal.id}
                    className="flex items-center justify-between rounded-[8px] border border-[#1E3250] bg-[#0F1C30] p-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#F2F5FA]">{deal.sponsor_name}</p>
                      <p className="text-[11px] text-[#9BAAC2]">
                        {deal.slot} ·{" "}
                        <span className="gx-mono tabular-nums text-[#22C58B]">
                          {fmt(deal.per_match_gross)} GTX
                        </span>{" "}
                        / match
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <Chip tone="emerald">{deal.status}</Chip>
                      <p className="gx-mono tabular-nums mt-1 text-[10px] text-[#6B7E9B]">
                        {deal.matches_remaining} matches left
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div
            className="space-y-3 rounded-[8px] border border-[#1E3250] bg-[#050B14] p-4"
            data-testid="stadium-ad-placements"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#4E8DF5]">
                <Megaphone size={14} /> Stadium Surface Ad Placements
              </span>
              <Chip tone="blue">{stadiumPlacements?.length || 0} booked surfaces</Chip>
            </div>
            {!(stadiumPlacements && stadiumPlacements.length > 0) ? (
              <p className="text-xs text-[#9BAAC2]">No stadium surfaces are booked.</p>
            ) : (
              <div className="grid gap-2 text-xs sm:grid-cols-2 md:grid-cols-4">
                {(stadiumPlacements || []).map((pl: any, idx: number) => (
                  <div
                    key={`${pl.surface}-${idx}`}
                    className="rounded-[8px] border border-[#1E3250] bg-[#0F1C30] p-2.5"
                  >
                    <p className="text-[10px] font-bold uppercase text-[#9BAAC2]">
                      {label(pl.surface)}
                    </p>
                    <p className="mt-0.5 font-bold text-[#F2F5FA]">{pl.sponsor_name}</p>
                    <p className="gx-mono tabular-nums mt-0.5 text-[10px] text-[#22C58B]">
                      {pl.campaign_code} · {label(pl.source || "active")}
                    </p>
                  </div>
                ))}
              </div>
            )}
            {sponsoredFeed?.items?.length > 0 && (
              <p className="text-[11px] text-[#9BAAC2]">
                Sponsored Broadcast Feed Active:{" "}
                <span className="gx-mono tabular-nums text-[#F2F5FA]">
                  {sponsoredFeed.items.length}
                </span>{" "}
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
      title="Club Equity, Minority Share Dividends & Takeover Desk"
      eyebrow="Governance, equity & seasonal distributions"
      testid="club-shareholder-dividend-desk"
      className="lg:col-span-12"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E3250] pb-4">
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
            <span className="text-xs text-[#9BAAC2]">
              Valuation:{" "}
              <b className="gx-mono tabular-nums text-[#22C58B]">
                {fmt(canonicalValuation?.estimated_valuation_coin ?? shData.valuation_gtex)} GTX
              </b>{" "}
              · Prestige{" "}
              <span className="gx-mono tabular-nums text-[#E8C766]">
                {shData.prestige} ({shData.prestige_tier})
              </span>
            </span>
          )}
        </div>
        <p className="text-xs text-[#9BAAC2]">
          Minority support units entitle fans and co-owners to seasonal TV/competition prize
          dividend pools.
        </p>
      </div>

      {isLoading || !shData ? (
        <Loading label="Reading club shareholder registry" />
      ) : (
        <div className="mt-4 space-y-5">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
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
            <div className="space-y-3 rounded-[8px] border border-[#1E3250] bg-[#050B14] p-4">
              <div>
                <h5 className="text-sm font-bold text-[#F2F5FA]">Distribute Seasonal Dividend</h5>
                <p className="mt-0.5 text-xs text-[#9BAAC2]">
                  Distribute funds from the accrued TV rights and prize pool (
                  <span className="gx-mono tabular-nums text-[#22C58B]">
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

            <div className="space-y-3 rounded-[8px] border border-[#1E3250] bg-[#050B14] p-4">
              <div>
                <h5 className="text-sm font-bold text-[#F2F5FA]">
                  Acquire Minority Stake / Takeover Units
                </h5>
                <p className="mt-0.5 text-xs text-[#9BAAC2]">
                  Purchase additional minority equity units toward the{" "}
                  <span className="gx-mono tabular-nums text-[#F2F5FA]">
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

          <div className="rounded-[8px] border border-[#1E3250] bg-[#050B14] p-4">
            <h5 className="mb-3 text-xs font-bold uppercase tracking-wider text-[#9BAAC2]">
              Club Shareholder Registry ({shData.shareholders?.length || 0} Investors)
            </h5>
            {!shData.shareholders || shData.shareholders.length === 0 ? (
              <p className="py-3 text-center text-xs text-[#9BAAC2]">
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
                        <td className="font-semibold text-[#F2F5FA]">{sh.username}</td>
                        <td className="gx-mono tabular-nums">{fmt(sh.units)}</td>
                        <td className="gx-mono tabular-nums text-[#4E8DF5]">{sh.share_pct}%</td>
                        <td>
                          {sh.tier ? (
                            <Chip tone="gold">{sh.tier}</Chip>
                          ) : (
                            <span className="text-xs text-[#6B7E9B]">—</span>
                          )}
                        </td>
                        <td className="gx-mono tabular-nums text-[#22C58B]">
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

  const totalClubCash = filedTotal((data.clubs || []).map((c: any) => c.cash_gtex));

  return (
    <div data-testid="finance-page" className="min-w-0 overflow-x-hidden">
      <PageHeader
        title="Treasury & Settlement Desk"
        eyebrow="Dual-Currency Private Banking Ledger"
        sub="Every coin amount displays its Naira equivalent. Wages settle in Fan Coin; transfers and club equity settle in GTEX Coin."
      />
      <div className="grid min-w-0 gap-6 lg:grid-cols-12">
        <Balances w={data.wallet} rates={data} clubCashTotal={totalClubCash} />

        {/* Split Settlement Desk: Deposit + Withdraw */}
        <Deposit
          configured={data.payment_providers || data.paystack_configured}
          rates={data.treasury_rates}
          mode={data.paystack_mode}
        />
        <Withdraw rates={data.treasury_rates} />

        {/* Conversion & Supporter Rails */}
        <FanCoin data={data} />
        <SupportUnits data={data} />

        {/* Club Treasury Accounts */}
        {data.clubs.map((c: any) => (
          <Panel
            key={c.club_id}
            title={c.club_name}
            eyebrow="Club treasury account"
            className="lg:col-span-6"
            testid={`treasury-${c.club_id}`}
          >
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Cash" value={<Coin amount={c.cash_gtex} />} tone="good" />
              <Stat label="Distributable" value={<Coin amount={c.distributable} />} />
              <Stat label="Held payouts" value={<Coin amount={c.pending_payouts} />} tone="warn" />
            </div>
            <div className="mt-3 grid grid-cols-3 gap-3 border-t border-[#1E3250] pt-3">
              <Stat
                label="Deposited"
                value={displayFiledNumber(c.deposited ?? c.funding_breakdown?.deposited)}
                tone="good"
              />
              <Stat
                label="Promotional"
                value={displayFiledNumber(c.promotional ?? c.funding_breakdown?.promotional)}
                tone="warn"
              />
              <Stat
                label="Earned"
                value={displayFiledNumber(c.earned ?? c.funding_breakdown?.earned)}
              />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1.5 border-t border-[#1E3250] pt-3 text-sm">
              {Object.entries(c.earnings_sources).map(([k, v]: any) => (
                <div key={k} className="flex justify-between gap-2">
                  <span className="truncate capitalize text-[#9BAAC2]">{label(k)}</span>
                  <span className="gx-mono tabular-nums shrink-0 text-[#22C58B]">{fmt(v)}</span>
                </div>
              ))}
            </div>
          </Panel>
        ))}

        {/* Ecosystem Revenue Waterfall */}
        {data.ecosystem_waterfall && (
          <Panel
            title="TV Broadcast, Competition Grants & Jackpot Waterfall"
            eyebrow="Ecosystem revenue recycling for club owners"
            className="lg:col-span-12"
            testid="finance-ecosystem-waterfall"
          >
            <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
              <Stat
                label="TV Broadcast Pool"
                value={
                  data.ecosystem_waterfall.tv_broadcast_pool_gtex == null
                    ? "Not filed"
                    : <Coin amount={data.ecosystem_waterfall.tv_broadcast_pool_gtex} />
                }
              />
              <Stat
                label="Competition Prize Pool"
                value={
                  data.ecosystem_waterfall.competition_prize_pool_gtex == null
                    ? "Not filed"
                    : <Coin amount={data.ecosystem_waterfall.competition_prize_pool_gtex} />
                }
              />
              <Stat
                label="Global Jackpot Pool"
                value={
                  data.ecosystem_waterfall.jackpot_ecosystem_pool_gtex == null
                    ? "Not filed"
                    : <Coin amount={data.ecosystem_waterfall.jackpot_ecosystem_pool_gtex} />
                }
              />
              <Stat
                label="Your Club TV & Grant Earnings"
                value={
                  filedSum([
                    data.ecosystem_waterfall.club_tv_revenue_gtex,
                    data.ecosystem_waterfall.club_competition_grants_gtex,
                  ]) == null
                    ? "Not filed"
                    : <Coin amount={filedSum([
                        data.ecosystem_waterfall.club_tv_revenue_gtex,
                        data.ecosystem_waterfall.club_competition_grants_gtex,
                      ]) as number} />
                }
                tone="good"
              />
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#9BAAC2]">
              <span>
                Platform fees from transfers, regen sales, and gifting rakes recycle back into TV
                rights, competition grants, and the GTEX Jackpot.
              </span>
              <Link to="/app/jackpot" className="font-semibold text-[#D4AF37] hover:underline">
                Open Global Jackpot Hub →
              </Link>
            </div>
          </Panel>
        )}

        {/* Withdrawals History */}
        {data.withdrawals.length > 0 && (
          <Panel
            title="Withdrawal Requests"
            eyebrow="Payout settlement history"
            className="lg:col-span-12"
            testid="withdrawals-history"
          >
            <div className="divide-y divide-[#1E3250] rounded-[8px] border border-[#1E3250] bg-[#050B14]">
              {data.withdrawals.map((w: any) => (
                <p
                  key={w.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm text-[#F2F5FA]"
                >
                  <span className="gx-mono tabular-nums">
                    <span className="font-semibold text-[#22C58B]">{fmt(w.amount_coin)} GTX</span>{" "}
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

        {/* Auditable Transaction Ledger */}
        <LedgerTable rows={data.ledger} />

        {/* Commercial & Equity Desks */}
        <SponsorNegotiationDesk clubs={data.clubs} />
        <ClubShareholderDesk clubs={data.clubs} />
        <CoinTraderDesk />
      </div>
    </div>
  );
}
