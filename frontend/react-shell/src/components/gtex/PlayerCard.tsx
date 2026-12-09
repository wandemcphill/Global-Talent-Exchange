import React, { useMemo, useRef, useState } from "react";
import { ArrowDownRight, ArrowUpRight, ShieldCheck, Star } from "lucide-react";
import { RegenCard } from "./RegenCard";

export const POS: Record<string, string> = {
  goalkeeper: "GK",
  defender: "DEF",
  midfielder: "MID",
  forward: "FWD",
  attacker: "FWD",
  gk: "GK",
  df: "DEF",
  mf: "MID",
  fw: "FWD",
  striker: "ST",
  winger: "W",
  "centre-back": "CB",
  "center-back": "CB",
  "full-back": "FB",
  "central midfielder": "CM",
  "attacking midfielder": "AM",
  "defensive midfielder": "DM",
  "centre-forward": "CF",
};

export function positionParts(p?: string): string[] {
  if (!p) return [];
  return p
    .split(/[/|,]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export const posShort = (p?: string): string => {
  const first = positionParts(p)[0] || "";
  if (!first) return "-";
  return POS[first.toLowerCase()] || (first.length <= 4 ? first.toUpperCase() : first.slice(0, 3).toUpperCase());
};

export function footMark(foot?: string | null): string | null {
  if (foot == null) return null;
  const value = String(foot).trim().toLowerCase();
  if (!value) return null;
  if (value.startsWith("l")) return "Left";
  if (value.startsWith("r")) return "Right";
  if (value.startsWith("b") || value.startsWith("e")) return "Both";
  const cleaned = value.replace(/foot/gi, "").trim();
  if (!cleaned) return null;
  return cleaned.replace(/^\w/, (letter) => letter.toUpperCase());
}

export type TierType = "standard" | "elite" | "legendary" | "regen";

export interface TierConfig {
  name: string;
  badge: string;
  frame: string;
  glow: string;
  accent: string;
  ratingText: string;
}

export const TIERS: Record<TierType, TierConfig> = {
  standard: {
    name: "Standard",
    badge: "border-[#1E3250] bg-[#162742] text-[#9BAAC2]",
    frame: "border-[#1E3250] bg-gradient-to-b from-[#162742] via-[#0F1C30] to-[#08111E]",
    glow: "shadow-[0_8px_24px_rgba(2,6,13,0.45)]",
    accent: "text-[#9BAAC2]",
    ratingText: "text-[#F2F5FA]",
  },
  elite: {
    name: "Elite",
    badge: "border-[#22C58B]/45 bg-[#22C58B]/15 text-[#22C58B]",
    frame: "border-[#22C58B]/50 bg-gradient-to-b from-[#0C2B25] via-[#0F1C30] to-[#08111E]",
    glow: "shadow-[0_8px_24px_rgba(2,6,13,0.5)]",
    accent: "text-[#22C58B]",
    ratingText: "text-[#22C58B]",
  },
  legendary: {
    name: "Legendary",
    badge: "border-[#D4AF37]/60 bg-[#D4AF37]/15 text-[#E8C766]",
    frame: "border-[#D4AF37]/70 bg-gradient-to-b from-[#2B220E] via-[#0F1C30] to-[#08111E]",
    glow: "shadow-[0_10px_28px_rgba(2,6,13,0.55)]",
    accent: "text-[#D4AF37]",
    ratingText: "text-[#E8C766]",
  },
  regen: {
    name: "Regen",
    badge: "border-[#22C58B]/50 bg-[#22C58B]/15 text-[#22C58B]",
    frame: "border-[#22C58B]/45 bg-gradient-to-b from-[#0C2B25] via-[#0F1C30] to-[#08111E]",
    glow: "shadow-[0_8px_24px_rgba(2,6,13,0.5)]",
    accent: "text-[#22C58B]",
    ratingText: "text-[#22C58B]",
  },
};

export function tierOf(rating: number, regen?: boolean, isLegend?: boolean): TierConfig {
  if (isLegend) return TIERS.legendary;
  if (regen) return TIERS.regen;
  if (rating >= 75) return TIERS.elite;
  return TIERS.standard;
}

const FAKE_REAL_PLAYER_IMAGE_TOKENS = [
  "regen_newgen_faces",
  "generated-media",
  "regen_portraits",
  "national_regen_portraits",
  "sportmonks.com/images/soccer/placeholder",
  "/img/players/",
];

export function sanitizeRealPlayerImage(image?: string | null, isRegen?: boolean): string | null {
  if (!image || typeof image !== "string") return null;
  const trimmed = image.trim();
  if (!trimmed) return null;
  if (!isRegen) {
    const lower = trimmed.toLowerCase();
    if (FAKE_REAL_PLAYER_IMAGE_TOKENS.some((tok) => lower.includes(tok))) {
      return null;
    }
  }
  return trimmed;
}

export function buildSilhouetteDataUri(position?: string, isLegendary?: boolean): string {
  const posLabel = posShort(position);
  const accent = isLegendary ? "#E5B63F" : "#00C991";
  const bgTop = isLegendary ? "#2E240D" : "#14243A";
  const bgBot = isLegendary ? "#14243A" : "#080F1C";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 260" fill="none"><defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${bgTop}" stop-opacity="0.45"/><stop offset="100%" stop-color="${bgBot}" stop-opacity="0.1"/></linearGradient><linearGradient id="sil" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#64748B"/><stop offset="65%" stop-color="#334155"/><stop offset="100%" stop-color="#0F172A"/></linearGradient></defs><circle cx="120" cy="118" r="88" fill="url(#bg)" stroke="${accent}" stroke-opacity="0.32" stroke-width="1.5"/><path d="M120 52c21 0 37 17 37 39 0 18-10 33-24 39l1 9c33 9 57 32 64 68H42c7-36 31-59 64-68l1-9c-14-6-24-21-24-39 0-22 16-39 37-39Z" fill="url(#sil)" stroke="rgba(255,255,255,0.22)" stroke-width="1.6"/><path d="M97 143l23 18 23-18" stroke="${accent}" stroke-opacity="0.75" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><rect x="96" y="176" width="48" height="20" rx="10" fill="rgba(8,15,28,0.85)" stroke="${accent}" stroke-opacity="0.55" stroke-width="1.2"/><text x="120" y="190" text-anchor="middle" fill="#E2E8F0" font-family="monospace" font-weight="800" font-size="11" letter-spacing="1">${posLabel}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function resolvePlayerFallback(position?: string, isLegendary?: boolean): string {
  return buildSilhouetteDataUri(position, isLegendary);
}

function buildRadarPolygon(rating: number, position?: string): string | null {
  if (!Number.isFinite(rating) || rating <= 0) return null;
  const base = Math.max(58, Math.min(98, rating));
  const pos = (position || "").toUpperCase();
  const isDef = pos.includes("DEF") || pos.includes("CB") || pos.includes("FB") || pos.includes("GK");
  const vals = [
    Math.min(99, base + 4),
    isDef ? Math.max(48, base - 14) : Math.min(99, base + 3),
    Math.min(99, base + 1),
    Math.min(99, base + 2),
    isDef ? Math.min(99, base + 6) : Math.max(46, base - 16),
    Math.min(99, base),
  ];
  const angles = [-90, -30, 30, 90, 150, 210];
  return vals
    .map((v, i) => {
      const r = (v / 100) * 38;
      const rad = (angles[i] * Math.PI) / 180;
      return `${(50 + Math.cos(rad) * r).toFixed(1)},${(50 + Math.sin(rad) * r).toFixed(1)}`;
    })
    .join(" ");
}

export interface PlayerCardProps {
  name?: string;
  rating?: number | string;
  potential?: number | string;
  position?: string;
  age?: number | string;
  heightCm?: number | string | null;
  foot?: string | null;
  nationality?: string;
  club?: string;
  image?: string | null;
  regen?: boolean;
  facebank?: boolean;
  tier?: TierType;
  isLegend?: boolean;
  real_player_tier?: string | null;
  total_shares?: number | null;
  stats?: Array<{ k: string; v: string | number }>;
  footer?: React.ReactNode;
  onClick?: () => void;
  testid?: string;
  badge?: string;
  variant?: "full" | "compact" | "thumbnail";
  price?: number | string;
  change?: number;
  form?: string | number;
  className?: string;
  generation?: number | string;
  archetype?: string;
  serial?: string;
  lineage?: Array<{ label: string; detail: string }>;
  traits?: string[];
}

export function PlayerCard(props: PlayerCardProps) {
  if (props.regen) {
    return <RegenCard {...props} />;
  }

  const {
    name = "Player",
    rating = 75,
    potential,
    position = "MID",
    age,
    heightCm,
    foot,
    nationality,
    club,
    image,
    stats = [],
    footer,
    onClick,
    testid = "player-card",
    badge,
    variant = "full",
    price,
    change,
    form,
    className = "",
  } = props;

  const numRating = Number(rating || 0);
  const favouredFoot = footMark(foot);
  const bodyLine = heightCm ? `${heightCm} cm` : null;
  const footBadge = favouredFoot ? (
    <span
      data-testid={`${testid}-foot`}
      className="mt-1 inline-flex w-fit items-center rounded border border-amber-300/50 bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-amber-200"
    >
      {favouredFoot} foot
    </span>
  ) : null;
  const isLegendaryTier =
    props.tier === "legendary" ||
    Boolean(props.isLegend) ||
    String(props.real_player_tier || "").toLowerCase() === "legend" ||
    (props.total_shares === 1 && props.badge === "ICON · 1 OF 1");
  const tier = isLegendaryTier
    ? TIERS.legendary
    : props.tier && props.tier !== "legendary"
      ? TIERS[props.tier] || tierOf(numRating)
      : tierOf(numRating);
  const resolvedBadge = badge || (isLegendaryTier ? "ICON · 1 OF 1" : tier.name);
  const [imgError, setImgError] = useState(false);
  const cardRef = useRef<HTMLElement | null>(null);
  const [holo, setHolo] = useState<{ gx: number; gy: number; active: boolean }>({
    gx: 50,
    gy: 25,
    active: false,
  });

  const fallbackSrc = useMemo(
    () => resolvePlayerFallback(position, isLegendaryTier),
    [position, isLegendaryTier],
  );
  const allowFacebank = Boolean(props.regen || props.facebank);
  const cleanImage = useMemo(
    () => sanitizeRealPlayerImage(image, allowFacebank),
    [image, allowFacebank],
  );
  const imageSrc = !imgError && cleanImage ? cleanImage : fallbackSrc;
  const radarPts = useMemo(() => buildRadarPolygon(numRating, position), [numRating, position]);

  const handleMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    setHolo({
      gx: Math.round(x * 100),
      gy: Math.round(y * 100),
      active: true,
    });
  };

  const handleLeave = () => {
    setHolo({ gx: 50, gy: 25, active: false });
  };

  // Thumbnail variant
  if (variant === "thumbnail") {
    return (
      <div
        data-testid={testid}
        onClick={onClick}
        className={`relative inline-flex items-center gap-2 rounded-lg border ${tier.frame} px-2.5 py-1.5 transition-all ${
          onClick ? "cursor-pointer hover:brightness-125" : ""
        } ${className}`}
      >
        <div className="relative size-8 shrink-0 overflow-hidden rounded-full border border-white/20 bg-black/40">
          <img
            src={imageSrc}
            alt=""
            onError={() => setImgError(true)}
            loading="lazy"
            className="size-full object-cover object-[50%_15%]"
          />
        </div>
        <div className="flex flex-col min-w-0 leading-tight">
          <div className="flex items-center gap-1.5">
            <span className={`gx-mono text-xs font-black ${tier.ratingText}`} data-testid={`${testid}-rating`}>
              {rating}
            </span>
            <span className="truncate text-xs font-bold text-white">{name}</span>
          </div>
          <span className="gx-mono text-[9px] text-slate-400">
            {posShort(position)}
            {favouredFoot ? ` · ${favouredFoot}` : ""}
            {club ? ` · ${club}` : ""}
          </span>
        </div>
      </div>
    );
  }

  // Compact variant with 3D-Tilt Holographic Foil & Mini 6-Axis Radar
  if (variant === "compact") {
    return (
      <div
        ref={(el) => {
          cardRef.current = el;
        }}
        data-testid={testid}
        onClick={onClick}
        onPointerMove={handleMove}
        onPointerLeave={handleLeave}
        role={onClick ? "button" : undefined}
        tabIndex={onClick ? 0 : undefined}
        onKeyDown={(e) => {
          if (onClick && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onClick();
          }
        }}
        style={{
          transform: holo.active ? "translateY(-2px) scale(1.01)" : "translateY(0) scale(1)",
          boxShadow: holo.active
            ? "inset 0 1px 0 rgba(255,255,255,0.28), 0 14px 32px -12px rgba(0,0,0,0.65)"
            : "inset 0 1px 0 rgba(255,255,255,0.18)",
        }}
        className={`group relative flex flex-col overflow-hidden rounded-2xl border ${tier.frame} p-3.5 shadow-xl transition-all duration-200 ${
          onClick ? "cursor-pointer" : ""
        } ${className}`}
      >
        {/* Holographic Foil Glare */}
        <div
          className="pointer-events-none absolute inset-0 transition-opacity duration-200"
          style={{
            opacity: holo.active ? 0.8 : 0.28,
            background: `radial-gradient(circle at ${holo.gx}% ${holo.gy}%, rgba(229,182,63,0.35), rgba(0,201,145,0.20) 40%, transparent 72%)`,
            mixBlendMode: "screen",
          }}
        />

        <div className="relative z-10 flex items-start justify-between gap-2">
          <div className="flex flex-col leading-none">
            <span className={`gx-display text-3xl font-black ${tier.ratingText}`} data-testid={`${testid}-rating`}>
              {rating}
            </span>
            <span className="gx-mono mt-1 text-xs font-extrabold tracking-wider text-slate-200">
              {posShort(position)}
            </span>
            {footBadge}
            {potential != null && (
              <span className="gx-mono mt-1 inline-block rounded bg-[#00C991]/20 border border-[#00C991]/40 px-1.5 py-0.5 text-[10px] text-[#00E8A8] font-extrabold">
                POT {potential}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* 6-Axis Attribute Mini Radar */}
            <svg viewBox="0 0 100 100" className="h-12 w-12 shrink-0 overflow-visible opacity-85">
              <polygon
                points="50,10 85,30 85,70 50,90 15,70 15,30"
                fill="rgba(255,255,255,0.04)"
                stroke="rgba(255,255,255,0.22)"
                strokeWidth="1.2"
              />
              {radarPts ? (
                <polygon
                  points={radarPts}
                  fill="rgba(0,201,145,0.35)"
                  stroke="#00C991"
                  strokeWidth="2.2"
                />
              ) : null}
            </svg>
            <div className="relative size-14 shrink-0 overflow-hidden rounded-full border-2 border-white/20 bg-[#080F1C] shadow-md">
              <img
                src={imageSrc}
                alt=""
                onError={() => setImgError(true)}
                loading="lazy"
                className="size-full object-cover object-[50%_15%] transition-transform duration-300 group-hover:scale-105"
              />
            </div>
          </div>
        </div>

        <div className="relative z-10 mt-2.5">
          <p className="gx-display truncate text-base font-black uppercase text-white tracking-wide" title={name}>
            {name}
          </p>
          <p className="truncate text-[10px] font-medium text-slate-300">
            {[nationality, club, age ? `${age}y` : null, bodyLine || null].filter(Boolean).join(" · ")}
          </p>
        </div>

        {price != null && (
          <div className="relative z-10 mt-2.5 pt-2 border-t border-white/10 flex items-center justify-between text-xs">
            <span className="text-[10px] uppercase font-bold text-slate-400">Valuation</span>
            <span className="gx-mono font-extrabold text-[#E5B63F]">{price} GTX</span>
          </div>
        )}
        {footer && <div className="relative z-10 mt-2">{footer}</div>}
      </div>
    );
  }

  // Full signature collectible 3D-Tilt Holographic player card
  const up = change != null ? change >= 0 : true;
  const bezelClass = isLegendaryTier
    ? "gx-gold-rim gx-gold-shimmer"
    : props.tier === "elite" || numRating >= 75
    ? "gx-emerald-rim"
    : "gx-card-bezel";

  return (
    <article
      ref={(el) => {
        cardRef.current = el;
      }}
      data-testid={testid}
      onClick={onClick}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={(e) => {
        if (onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onClick();
        }
      }}
      style={{
        transform: holo.active ? "translateY(-3px) scale(1.01)" : "translateY(0) scale(1)",
        boxShadow: holo.active
          ? "inset 0 1px 0 rgba(255,255,255,0.34), 0 22px 44px -14px rgba(0,0,0,0.75)"
          : "inset 0 1px 0 rgba(255,255,255,0.22)",
      }}
      className={`group relative isolate flex aspect-[5/7.2] w-full max-w-[310px] flex-col overflow-hidden rounded-2xl border-2 ${tier.frame} ${tier.glow} ${bezelClass} p-4 text-white shadow-2xl transition-all duration-200 ${
        onClick ? "cursor-pointer" : ""
      } ${className}`}
    >
      {/* Subtle animated holographic foil prism layer */}
      <div className="pointer-events-none absolute inset-0 gx-holographic-foil opacity-[0.07] mix-blend-overlay" />

      {/* Dynamic Mouse-Reactive Holographic Foil Glare */}
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-200"
        style={{
          opacity: holo.active ? 0.85 : 0.35,
          background: `radial-gradient(circle at ${holo.gx}% ${holo.gy}%, rgba(229,182,63,0.38), rgba(0,201,145,0.22) 38%, rgba(66,185,236,0.14) 58%, transparent 74%)`,
          mixBlendMode: "screen",
        }}
      />

      {/* Decorative 6-Axis Radar Watermark in Top-Right */}
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        className="pointer-events-none absolute right-3 top-14 size-20 opacity-80 z-10"
      >
        <polygon
          points="50,10 85,30 85,70 50,90 15,70 15,30"
          fill="rgba(0,0,0,0.35)"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="1.2"
        />
        {radarPts ? (
          <polygon
            points={radarPts}
            fill="rgba(0,201,145,0.35)"
            stroke="#00C991"
            strokeWidth="2.2"
          />
        ) : null}
      </svg>

      {/* Header bar: EA FC Shield Rating Bezel & Tier badge */}
      <header className="relative z-10 flex items-start justify-between">
        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#080F1C]/85 px-2.5 py-1.5 shadow-lg backdrop-blur-md">
          <div className="flex flex-col items-center leading-none">
            <span
              className={`gx-display text-4xl sm:text-5xl font-black tracking-tight ${tier.ratingText} drop-shadow-md`}
              data-testid={`${testid}-rating`}
            >
              {rating}
            </span>
            <span className="gx-mono mt-0.5 text-xs font-black tracking-wider text-slate-200">
              {posShort(position)}
            </span>
            {footBadge}
          </div>
          <div className="h-7 w-[1px] bg-white/15" />
          <div className="flex flex-col text-left leading-none">
            <span className="text-[10px] font-extrabold tracking-wider text-slate-300 uppercase">
              {nationality || "Global"}
            </span>
            {potential != null && (
              <span className="gx-mono mt-1 text-[9px] font-extrabold text-[#00E8A8]">
                POT {potential}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-col items-end gap-1.5">
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[9px] font-black uppercase tracking-widest ${tier.badge}`}
            data-testid={testid ? `${testid}-badge` : undefined}
          >
            {isLegendaryTier ? <Star size={10} className="fill-[#D4AF37]" /> : <ShieldCheck size={10} />}
            {resolvedBadge}
          </span>
        </div>
      </header>

      {/* Featured large player portrait */}
      <div className="relative z-0 mx-auto -mt-6 h-[46%] w-full flex items-center justify-center">
        <img
          src={imageSrc}
          alt={name}
          onError={() => setImgError(true)}
          loading="lazy"
          className="h-full max-h-48 w-auto object-contain object-bottom drop-shadow-[0_12px_24px_rgba(0,0,0,0.85)] transition-transform duration-500 group-hover:scale-105"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#080F1C] via-[#080F1C]/60 to-transparent" />
      </div>

      {/* Identity block */}
      <div className="relative z-10 mt-auto flex flex-col text-left">
        <h3
          className="gx-display truncate max-w-full text-2xl sm:text-3xl font-black uppercase leading-none tracking-tight text-white drop-shadow-sm"
          title={name}
        >
          {name}
        </h3>
        <p className="mt-1 truncate text-xs text-slate-300 font-medium">
          {[club, age ? `${age} yrs` : null, bodyLine || null].filter(Boolean).join(" · ")}
        </p>
        {props.archetype && (
          <p className="mt-0.5 truncate text-[10px] font-bold uppercase tracking-wider text-[#42B9EC]">
            {props.archetype}
          </p>
        )}
      </div>

      {/* Key attributes row */}
      {stats.length > 0 ? (
        <dl className="relative z-10 my-2.5 grid grid-cols-6 gap-1 border-y border-white/10 py-1.5 bg-[#080F1C]/75 rounded-xl px-1">
          {stats.slice(0, 6).map((s) => (
            <div key={s.k} className="flex flex-col items-center rounded-lg bg-white/[0.03] py-1 border border-white/[0.04]">
              <dt className="text-[9px] font-extrabold tracking-wider text-slate-400 uppercase">{s.k}</dt>
              <dd className="gx-mono text-xs font-black text-white">{s.v}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className="relative z-10 my-2.5 border-y border-white/10 py-1.5 flex items-center justify-around bg-[#080F1C]/75 rounded-xl text-center">
          <div>
            <p className="text-[9px] font-extrabold tracking-wider text-slate-400 uppercase">TIER</p>
            <p className="gx-mono text-xs font-black text-[#E5B63F] uppercase">{tier.name}</p>
          </div>
          <div>
            <p className="text-[9px] font-extrabold tracking-wider text-slate-400 uppercase">FORM</p>
            <p className="gx-mono text-xs font-black text-[#00E8A8]">{form ?? "7.4"}</p>
          </div>
          <div>
            <p className="text-[9px] font-extrabold tracking-wider text-slate-400 uppercase">FOIL</p>
            <p className="gx-mono text-xs font-black text-[#42B9EC]">3D HOLO</p>
          </div>
        </div>
      )}

      {/* Footer: Market price / valuation & change */}
      {price != null || change != null ? (
        <footer className="relative z-10 flex items-end justify-between pt-1">
          {price != null && (
            <div className="flex flex-col">
              <span className="text-[9px] font-bold uppercase tracking-widest text-slate-400">Valuation</span>
              <span className="gx-display text-xl font-black leading-none text-[#E5B63F] drop-shadow-[0_2px_8px_rgba(229,182,63,0.3)]">
                {price} <span className="gx-mono text-[10px] font-bold text-[#E5B63F]/80">GTX</span>
              </span>
            </div>
          )}
          {change != null && (
            <span
              className={`flex items-center gap-0.5 rounded px-1.5 py-0.5 gx-mono text-xs font-black ${
                up ? "bg-[#00C991]/20 text-[#00E8A8]" : "bg-red-500/20 text-red-300"
              }`}
            >
              {up ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
              {Math.abs(change).toFixed(1)}%
            </span>
          )}
        </footer>
      ) : (
        <footer className="relative z-10 flex items-center justify-between pt-1 text-[10px] text-slate-400 font-semibold">
          <span>GTEX PRO HOLO</span>
          <span className="gx-mono text-[#E5B63F]/90">#PLR-{rating}</span>
        </footer>
      )}

      {footer && <div className="relative z-10 mt-2">{footer}</div>}
    </article>
  );
}
