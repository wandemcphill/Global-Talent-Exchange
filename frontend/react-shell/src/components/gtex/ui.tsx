import React from "react";
import { fmt } from "@/lib/owner";
import { nairaText, useMoneyRates, type CoinKind } from "@/lib/money";

export function Panel({ title, eyebrow, action, children, className = "", testid, live }: any) {
  return (
    <section
      data-testid={testid}
      className={`gx-panel gx-rise overflow-hidden rounded-[10px] border border-[#1E3250] bg-[#0F1C30] ${
        live ? "gx-panel-live" : ""
      } ${className}`}
    >
      {(title || eyebrow || action) && (
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#1E3250] pb-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {live && (
                <span
                  className="gx-live-dot inline-block h-2 w-2 shrink-0 rounded-full bg-[#F0523A]"
                  aria-label="Live"
                />
              )}
              {title && <h3 className="gx-h3 truncate tracking-wide">{title}</h3>}
            </div>
            {eyebrow && (
              <p className="mt-0.5 text-xs font-medium text-[#9BAAC2]">{eyebrow}</p>
            )}
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </header>
      )}
      <div>{children}</div>
    </section>
  );
}

export function Btn({ variant = "primary", className = "", children, ...rest }: any) {
  return (
    <button className={`gx-btn gx-btn-${variant} ${className}`} {...rest}>
      {children}
    </button>
  );
}

export function Coin({ amount, currency = "GTEX", className = "", testid }: any) {
  const rates = useMoneyRates();
  const isFan = currency === "FAN";
  const isNgn = currency === "NGN";
  const kind: CoinKind = isFan ? "FAN" : "GTEX";
  const badgeStyle = isFan
    ? "text-[#E8C766] bg-[#E8C766]/15 border-[#E8C766]/35"
    : "text-[#22C58B] bg-[#22C58B]/15 border-[#22C58B]/35";
  const naira = isNgn ? null : nairaText(amount, kind);

  return (
    <span
      data-testid={testid}
      className={`gx-mono tabular-nums font-bold text-[#F2F5FA] inline-flex items-baseline gap-1.5 ${className}`}
    >
      <span>
        {isNgn ? "₦" : ""}
        {fmt(amount)}
      </span>
      {!isNgn && (
        <span
          className={`rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wider border ${badgeStyle}`}
        >
          {isFan ? "FAN" : "GTX"}
        </span>
      )}
      {naira && (
        <span
          className="text-[10px] font-medium text-[#9BAAC2]"
          data-naira-per-gtex={rates.nairaPerGtex}
        >
          {naira}
        </span>
      )}
    </span>
  );
}

export function Stat({ label, value, hint, delta, tone = "default", testid }: any) {
  const tones: Record<string, string> = {
    default: "text-[#F2F5FA]",
    good: "text-[#22C58B]",
    warn: "text-[#EFA83B]",
    bad: "text-[#E5534B]",
    pitch: "text-[#4E8DF5]",
    gold: "text-[#D4AF37]",
  };

  return (
    <div
      data-testid={testid}
      className="min-w-0 rounded-[10px] border border-[#1E3250] bg-[#050B14] px-3.5 py-3 transition-colors hover:border-[#2E4A73]"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-[11px] font-medium text-[#9BAAC2]">{label}</p>
        {delta != null && (
          <span className="gx-mono tabular-nums shrink-0 text-[10px] font-semibold text-[#9BAAC2]">
            {delta}
          </span>
        )}
      </div>
      <div
        className={`gx-mono tabular-nums mt-1 truncate text-lg font-bold tracking-tight sm:text-xl ${
          tones[tone] || tones.default
        }`}
      >
        {value}
      </div>
      {hint && <p className="mt-1 truncate text-[11px] text-[#6B7E9B]">{hint}</p>}
    </div>
  );
}

export function Chip({ children, tone = "slate", testid }: any) {
  const tones: Record<string, string> = {
    slate: "border-[#1E3250] bg-[#162742]/70 text-[#9BAAC2]",
    default: "border-[#1E3250] bg-[#162742]/70 text-[#9BAAC2]",
    emerald: "border-[#22C58B]/40 text-[#22C58B] bg-[#22C58B]/15",
    gold: "border-[#D4AF37]/45 text-[#E8C766] bg-[#D4AF37]/15",
    red: "border-[#E5534B]/45 text-[#FCA5A5] bg-[#E5534B]/15",
    cyan: "border-[#4E8DF5]/40 text-[#4E8DF5] bg-[#4E8DF5]/15",
    blue: "border-[#4E8DF5]/40 text-[#4E8DF5] bg-[#4E8DF5]/15",
  };
  return (
    <span data-testid={testid} className={`gx-chip ${tones[tone] || tones.slate}`}>
      {children}
    </span>
  );
}

export function TraitBar({ label, value, max = 20, testid }: any) {
  if (value == null || value === "") {
    return (
      <div data-testid={testid} className="space-y-1">
        <div className="flex items-center justify-between text-[11px] font-semibold text-[#9BAAC2]">
          <span>{label}</span>
          <span>—</span>
        </div>
      </div>
    );
  }
  const numeric = Number(value);
  const scale = Number(max) > 0 ? Number(max) : 99;
  const pct = Math.max(0, Math.min(100, (numeric / scale) * 100));
  const fillColor =
    pct >= 75 ? "bg-[#22C58B]" : pct >= 45 ? "bg-[#4E8DF5]" : "bg-[#EFA83B]";

  return (
    <div data-testid={testid}>
      <div className="mb-1 flex justify-between text-[11px] font-semibold text-[#9BAAC2]">
        <span>{label}</span>
        <span className="gx-mono tabular-nums text-[#F2F5FA]">
          {value}/{max}
        </span>
      </div>
      <div className="relative h-2 overflow-hidden rounded-full border border-[#1E3250] bg-[#050B14]">
        <div
          className={`absolute inset-y-0 left-0 rounded-full ${fillColor} transition-[width] duration-300`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function Empty({ title, body, action, testid }: any) {
  return (
    <div
      data-testid={testid}
      className="rounded-[10px] border border-dashed border-[#2E4A73] bg-[#050B14] p-8 text-center"
    >
      <p className="gx-display text-xl font-black uppercase text-[#F2F5FA]">{title}</p>
      {body && (
        <p className="mx-auto mt-1.5 max-w-md text-sm text-[#9BAAC2] leading-relaxed">{body}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Loading({ label = "Loading" }: any) {
  return (
    <div
      data-testid="loading-state"
      className="flex items-center gap-3 p-8 text-sm font-semibold text-[#9BAAC2]"
    >
      <span className="gx-live-dot h-2.5 w-2.5 rounded-full bg-[#D4AF37]" />
      <span>{label}…</span>
    </div>
  );
}

export function PageHeader({ eyebrow, title, sub, action }: any) {
  return (
    <header className="mb-6 flex flex-col gap-4 rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="gx-h2 leading-none tracking-tight text-[#F2F5FA]">{title}</h1>
          {eyebrow && (
            <span className="text-xs font-medium text-[#9BAAC2]">{eyebrow}</span>
          )}
        </div>
        {sub && (
          <p className="mt-1.5 max-w-2xl text-sm font-normal text-[#9BAAC2] leading-relaxed">
            {sub}
          </p>
        )}
      </div>
      {action && <div className="flex shrink-0 flex-wrap items-center gap-2.5">{action}</div>}
    </header>
  );
}
