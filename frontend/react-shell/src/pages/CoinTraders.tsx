import React from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, CandlestickChart } from "lucide-react";
import { CoinTraderDesk } from "@/components/gtex/CoinTraderDesk";
import { ProductIntroVideo } from "@/components/gtex/ProductIntroVideo";
import { useAuth } from "@/lib/auth";

export default function CoinTraders() {
  const auth = useAuth();
  const user = auth?.user;
  const accountType = String(user?.account_type || user?.accountType || "").toLowerCase();
  const isTrader = accountType === "coin_trader";

  return (
    <div className="min-w-0 overflow-x-hidden space-y-5 p-4 sm:p-6 lg:p-8" data-testid="coin-traders-screen">
      {isTrader && <ProductIntroVideo audience="trader" />}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E3250] pb-3">
        <Link
          to="/app"
          className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#9BAAC2] transition-colors hover:text-[#F2F5FA]"
        >
          <ArrowLeft size={14} /> Back to GTEX
        </Link>
        <span className="gx-mono text-[11px] font-semibold tracking-wide text-[#22C58B]">
          P2P Exchange · Escrow Settlement
        </span>
      </div>
      <section className="min-w-0 rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-[#D4AF37]/35 bg-[#050B14] text-[#D4AF37]">
            <CandlestickChart size={22} />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="gx-h2 text-[#F2F5FA]">
              Trade GTEX Coin. Apply to Operate a Desk.
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-[#9BAAC2]">
              Coin traders are the better-value way to buy and sell{" "}
              <span className="font-semibold text-[#22C58B]">GTEX Coin (GTX)</span> and{" "}
              <span className="font-semibold text-[#E8C766]">Fan Coin (FAN)</span>. Buying and
              selling through a verified trader guarantees more value for money than paying the
              platform treasury rate. Members use this desk for their own orders; running a desk is
              a separate approved application.
            </p>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-1 divide-y divide-[#1E3250] rounded-[10px] border border-[#1E3250] bg-[#050B14] text-xs sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="min-w-0 px-4 py-3">
            <span className="block text-[11px] font-medium text-[#6B7E9B]">Primary Rail</span>
            <span className="gx-mono mt-0.5 block tabular-nums font-semibold text-[#22C58B]">
              GTX · Verified P2P Liquidity
            </span>
          </div>
          <div className="min-w-0 px-4 py-3">
            <span className="block text-[11px] font-medium text-[#6B7E9B]">
              Settlement Protection
            </span>
            <span className="mt-0.5 block font-medium text-[#F2F5FA]">
              Escrow-locked orders · Live trader quotes
            </span>
          </div>
          <div className="min-w-0 px-4 py-3">
            <span className="block text-[11px] font-medium text-[#6B7E9B]">Desk Capability</span>
            <span className="mt-0.5 block font-medium text-[#E8C766]">
              Separate approved merchant application
            </span>
          </div>
        </div>
      </section>
      <div className="min-w-0">
        <CoinTraderDesk />
      </div>
    </div>
  );
}
