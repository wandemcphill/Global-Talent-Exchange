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
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#162638] pb-3">
        <Link
          to="/app"
          className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400 transition-colors hover:text-white"
        >
          <ArrowLeft size={14} /> Back to GTEX
        </Link>
        <span className="gx-mono text-[11px] uppercase tracking-widest text-emerald-400">
          P2P Exchange · Escrow Settlement
        </span>
      </div>
      <section className="min-w-0 border border-[#1d3345] bg-[#07111c] p-5 sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <span className="flex size-11 shrink-0 items-center justify-center border border-[#d4a24c]/35 bg-[#050c15] text-[#d4a24c]">
            <CandlestickChart size={22} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="gx-eyebrow mb-1.5 text-[#d4a24c]">
              User wallet · optional trader capability
            </p>
            <h1 className="gx-display text-2xl font-black uppercase tracking-tight text-white sm:text-3xl">
              Trade GTEX Coin. Apply to operate a desk.
            </h1>
            <p className="mt-2.5 max-w-3xl text-sm leading-6 text-slate-300">
              Coin traders are the better-value way to buy and sell{" "}
              <span className="font-semibold text-emerald-400">GTEX Coin</span>. Buying and selling
              through a verified trader guarantees more value for money than paying the platform
              treasury rate. Members use this desk for their own orders. Running a desk is a
              separate approved application.
            </p>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-1 gap-3 border-t border-[#162638] pt-4 text-xs sm:grid-cols-3">
          <div className="min-w-0">
            <span className="block text-[10px] uppercase tracking-wider text-slate-500">
              Primary Rail
            </span>
            <span className="gx-mono tabular-nums font-semibold text-emerald-400">
              GTEX Coin (GTX) · Verified P2P
            </span>
          </div>
          <div className="min-w-0">
            <span className="block text-[10px] uppercase tracking-wider text-slate-500">
              Settlement Protection
            </span>
            <span className="font-medium text-slate-200">
              Escrow-locked orders · Live trader quotes
            </span>
          </div>
          <div className="min-w-0">
            <span className="block text-[10px] uppercase tracking-wider text-slate-500">
              Desk Capability
            </span>
            <span className="font-medium text-amber-300">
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
