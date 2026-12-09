import React from "react";
import { Link } from "react-router-dom";
import { Shield, Sparkles, ArrowRightLeft, Trophy, ArrowRight, Globe, Megaphone } from "lucide-react";
import { publicUrl } from "@/lib/publicPath";
import { GtexLiveWorldPulse } from "./landingModels";

interface HeroSectionProps {
  pulse: GtexLiveWorldPulse | null;
  onExplore: () => void;
}

export const HeroSection: React.FC<HeroSectionProps> = ({ pulse, onExplore }) => {
  const compactNumber = (val: number) => {
    if (val >= 1000000) return `${(val / 1000000).toFixed(1)}m`;
    if (val >= 1000) return `${(val / 1000).toFixed(val >= 10000 ? 0 : 1)}k`;
    return `${val}`;
  };

  const clubsCount = pulse ? compactNumber(pulse.clubsOnGtex) : "—";

  return (
    <section id="hero" className="relative min-h-[92vh] scroll-mt-[158px] overflow-hidden bg-[#08111E] pt-0">
      {/* Stadium Background Poster */}
      <img
        src={publicUrl("/img/gtex_landing_single_poster.png")}
        onError={(e) => {
          // Fallback to hero.jpg if single poster unavailable
          (e.target as HTMLImageElement).src = publicUrl("/img/hero.jpg");
        }}
        alt="GTEX Stadium Atmosphere"
        className="absolute inset-0 h-full w-full object-cover object-right opacity-35"
      />

      {/* Deep Navy Editorial Gradient Overlay */}
      <div className="absolute inset-0 bg-gradient-to-r from-[#08111E] via-[#08111E]/95 via-60% to-[#08111E]/30" />
      <div className="gx-pitch-grid absolute inset-0 opacity-40" />

      {/* Editorial Content */}
      <div className="relative mx-auto flex max-w-[1440px] flex-col justify-center px-6 py-16 sm:px-12 lg:min-h-[calc(92vh-158px)] lg:py-24">
        <div className="max-w-3xl">
          {/* Primary Editorial Headline */}
          <h1 className="font-['Barlow_Condensed'] text-5xl font-black uppercase leading-[0.88] tracking-tight text-[#F2F5FA] sm:text-7xl lg:text-[100px]">
            FOOTBALL,
            <br />
            REBUILT.
          </h1>

          {/* Tagline */}
          <p className="mt-6 text-base font-bold text-[#E8C766] sm:text-xl lg:text-2xl">
            Build your club. Discover the next superstar. Compete for glory. Build your legacy.
          </p>

          {/* Mission */}
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#9BAAC2] sm:text-base">
            Own up to three clubs, hire head coaches and executive staff, develop regens, earn TV money, trade talent and enter free competitions for GTEX-funded prizes in one living football world.
          </p>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#9BAAC2]">
            Built in Lagos. Buy and sell coins in naira, open a club in foundation, and enter every competition free.
            <Link to="/nigeria" data-testid="hero-nigeria-link" className="ml-2 font-semibold text-[#E8C766] underline-offset-2 hover:underline">
              Play GTEX in Nigeria
            </Link>
          </p>

          {/* Conversion Calls to Action */}
          <div className="mt-10 flex flex-wrap items-center gap-4">
            <Link
              to="/signup"
              data-testid="landing-activate-club-cta"
              className="group flex items-center gap-2 rounded-lg border border-[#D4AF37] bg-[#D4AF37] px-7 py-3.5 font-['Barlow_Condensed'] text-base font-black uppercase tracking-wider text-[#08111E] transition-colors duration-200 hover:bg-[#E8C766] active:scale-[0.98]"
            >
              <span>Create free account</span>
              <ArrowRight size={18} className="transition-transform group-hover:translate-x-1" />
            </Link>

            <button
              onClick={onExplore}
              className="flex items-center gap-2 rounded-lg border border-[#1E3250] bg-[#0F1C30] px-6 py-3.5 font-['Barlow_Condensed'] text-base font-bold uppercase tracking-wider text-[#F2F5FA] transition-colors hover:border-[#D4AF37]/50 hover:bg-[#162742]"
            >
              <Globe size={18} className="text-[#4E8DF5]" />
              <span>Explore the universe</span>
            </button>
            <Link
              to="/advertise"
              data-testid="hero-advertise-cta"
              className="flex items-center gap-2 rounded-lg border border-[#D4AF37]/50 bg-[#0F1C30] px-5 py-3.5 font-['Barlow_Condensed'] text-base font-bold uppercase tracking-wider text-[#D4AF37] transition-colors hover:border-[#D4AF37] hover:bg-[#162742] hover:text-[#E8C766]"
              title="Brand advertising & music promotion without personal user account registration"
            >
              <Megaphone size={18} />
              <span>Commercial & Ads</span>
            </Link>
          </div>

          {/* Micro Badges */}
          <div className="mt-8 flex flex-wrap gap-2.5">
            {[
              { label: "Own", icon: Shield },
              { label: "Develop", icon: Sparkles },
              { label: "Trade", icon: ArrowRightLeft },
              { label: "Compete", icon: Trophy },
            ].map((badge) => (
              <div
                key={badge.label}
                className="flex items-center gap-2 rounded-md border border-[#1E3250] bg-[#0F1C30] px-3 py-1.5"
              >
                <badge.icon size={13} className="text-[#D4AF37]" />
                <span className="text-xs font-bold text-[#F2F5FA]">{badge.label}</span>
              </div>
            ))}
            <Link
              to="/advertise"
              data-testid="hero-advertise-micro-badge"
              className="flex items-center gap-2 rounded-md border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3 py-1.5 transition-colors hover:bg-[#D4AF37]/20"
              title="Advertise on GTEX without creating a user account"
            >
              <Megaphone size={13} className="text-[#D4AF37]" />
              <span className="text-xs font-bold text-[#E8C766]">Advertise • No Signup</span>
            </Link>
          </div>
        </div>
      </div>

      {/* World Pulse indicator tag at bottom right */}
      <div className="hidden md:flex absolute bottom-8 right-8 items-center gap-2.5 rounded-full border border-[#22C58B]/40 bg-[#0F1C30] px-4 py-2">
        <span className="h-2 w-2 rounded-full bg-[#22C58B] animate-pulse"></span>
        <span className="font-['Barlow_Condensed'] text-xs font-extrabold uppercase tracking-widest text-[#F2F5FA] tabular-nums">
          WORLD PULSE • {clubsCount} CLUBS
        </span>
      </div>
    </section>
  );
};
