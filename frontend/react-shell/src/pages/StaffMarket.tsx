import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, errMsg } from "@/lib/api";
import { useActiveClub } from "@/lib/owner";
import { clubStaffMarketCandidatesEndpoint } from "@/lib/ownerBriefing";
import { Btn, Empty, Loading, PageHeader } from "@/components/gtex/ui";
import { coinWithNaira } from "@/lib/money";

function annualFanCoin(candidate: any): number {
  const listed = Number(
    candidate?.expected_salary_fan_coin || candidate?.expected_salary_gtex || 0,
  );
  return Math.max(1, Math.floor(listed));
}

function upfrontFanCoin(annual: number, years: number): number {
  const span = Math.max(1, Math.min(Number(years) || 3, 5));
  return span === 3 ? Math.max(annual, Math.floor(annual * 1.5)) : annual * span;
}

const ROLES = [
  { id: "all", label: "All staff" },
  { id: "first_team_manager", label: "First-team manager" },
  { id: "general_manager", label: "General manager" },
  { id: "head_of_youth_development", label: "Head of youth" },
  { id: "chief_scout", label: "Chief scout" },
  { id: "medical_director", label: "Physio and medical lead" },
];

export default function StaffMarket() {
  const { active } = useActiveClub();
  const clubId = active?.club_id;
  const queryClient = useQueryClient();
  const [role, setRole] = useState("all");
  const [wageMax, setWageMax] = useState("");
  const [style, setStyle] = useState("");
  const [temperament, setTemperament] = useState("");
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [sort, setSort] = useState("rating");
  const { data: dna } = useQuery({
    queryKey: ["club-dna", clubId],
    queryFn: async () => (await api.get(`/clubs/${clubId}/dna`)).data,
    enabled: Boolean(clubId),
  });
  const [offerFor, setOfferFor] = useState<string | null>(null);
  const [salary, setSalary] = useState("");
  const [years, setYears] = useState("3");

  useEffect(() => {
    const timer = window.setTimeout(() => setAppliedSearch(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const query = useQuery({
    queryKey: ["staff-market", clubId, role, wageMax, style, temperament, appliedSearch, sort, dna?.primary_philosophy],
    enabled: Boolean(clubId),
    queryFn: async () => {
      const { data } = await api.get(
        clubStaffMarketCandidatesEndpoint(clubId, role, "unemployed", 40, {
          wageMax,
          style,
          temperament,
          search: appliedSearch.length >= 2 ? appliedSearch : "",
          sort,
          philosophy: dna?.primary_philosophy,
        }),
      );
      return data;
    },
  });

  const hire = async (candidate: any) => {
    if (!clubId) return;
    try {
      const { data } = await api.post(`/owner/clubs/${clubId}/living-world/staff-market/offers`, {
        profile_id: candidate.profile_id,
        role: candidate.role_key,
        offered_salary_fan_coin: Number(salary || annualFanCoin(candidate)),
        contract_years: Number(years || 3),
      });
      if (data?.success === false || data?.status === "rejected" || data?.status === "counter_offer") {
        toast.error(data?.message || `Offer to ${candidate.name} was not accepted.`);
        return;
      }
      toast.success(data?.message || `Appointed ${candidate.name}.`);
      setOfferFor(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["staff-market", clubId] }),
        queryClient.invalidateQueries({ queryKey: ["club", clubId] }),
        queryClient.invalidateQueries({ queryKey: ["club-staff", clubId] }),
        queryClient.invalidateQueries({ queryKey: ["cc"] }),
      ]);
    } catch (error) {
      toast.error(errMsg(error));
    }
  };

  if (!clubId) {
    return (
      <div className="mx-auto min-w-0 max-w-lg overflow-x-hidden p-6 sm:p-8">
        <div className="rounded-sm border border-[#162638] bg-[#07111c] p-6 text-center">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#d4a24c]">
            Football Operations
          </p>
          <h1 className="mt-1 text-2xl font-black text-white">Staff market</h1>
          <p className="mt-2 text-sm text-slate-400">
            Open a club before you hire a manager, general manager, or physio.
          </p>
          <Link to="/app/clubs" className="gx-btn gx-btn-primary mt-4 inline-flex">
            My clubs
          </Link>
        </div>
      </div>
    );
  }

  const candidates = query.data?.candidates || [];
  const supply = query.data?.supply;

  return (
    <div
      className="min-w-0 space-y-5 overflow-x-hidden p-4 md:p-6"
      data-testid="staff-market-page"
    >
      <PageHeader
        eyebrow="Club staff · recruitment ledger"
        title="Staff market"
        sub="You do not need to know a name. The list is ordered by rating, and recommended people fit the club philosophy. A surname still works."
      />
      <div className="space-y-3 rounded-sm border border-[#162638] bg-[#07111c] p-4">
        <label className="block min-w-0">
          <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
            Search staff
          </span>
          <input
            className="gx-input w-full min-w-0"
            placeholder="Ferguson, Arteta, Chelle, Nigeria"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            data-testid="staff-search-input"
            autoComplete="off"
          />
        </label>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <select
            className="gx-input min-w-0"
            value={sort}
            onChange={(event) => setSort(event.target.value)}
            data-testid="staff-sort"
          >
            <option value="rating">Rating</option>
            <option value="recommended">Recommended for this philosophy</option>
          </select>
          <select
            className="gx-input min-w-0"
            value={role}
            onChange={(event) => setRole(event.target.value)}
            data-testid="staff-role-filter"
          >
            {ROLES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
          <input
            className="gx-input gx-mono min-w-0 tabular-nums"
            placeholder="Max wage"
            type="number"
            min="0"
            value={wageMax}
            onChange={(event) => setWageMax(event.target.value)}
          />
          <input
            className="gx-input min-w-0"
            placeholder="Tactical style"
            value={style}
            onChange={(event) => setStyle(event.target.value)}
          />
          <input
            className="gx-input min-w-0"
            placeholder="Temperament"
            value={temperament}
            onChange={(event) => setTemperament(event.target.value)}
          />
        </div>
        <p
          className="border-l-2 border-[#d4a24c] pl-3 text-xs text-slate-400"
          data-testid="staff-supply-note"
        >
          {search.trim().length === 1 ? "Type one more letter to search the whole market. " : ""}
          <span className="gx-mono font-semibold tabular-nums text-white">
            {query.data?.total_count ?? 0}
          </span>{" "}
          people match.
          {supply
            ? ` ${supply.general_manager_available} general managers are free to hire. When that number falls under ${supply.general_manager_floor}, new directors enter across foundation, established, and elite wages.`
            : " Physio is the medical seat."}
        </p>
      </div>
      {query.isLoading ? <Loading label="Opening the staff market..." /> : null}
      {query.isError ? <Empty title="Staff market unavailable" body={errMsg(query.error)} /> : null}
      {!query.isLoading && candidates.length === 0 ? (
        <Empty
          title="No staff match"
          body={
            appliedSearch.length >= 2
              ? `Nobody matches “${appliedSearch}”. Try a surname, or set the role to All staff.`
              : "Widen the wage, style, or temperament filter."
          }
        />
      ) : null}
      <div className="grid gap-2.5">
        {candidates.map((candidate: any) => (
          <article
            key={candidate.profile_id}
            className="min-w-0 rounded-sm border border-[#162638] bg-[#07111c] p-4 transition-colors hover:border-[#1d3345]"
            data-testid={`staff-candidate-${candidate.profile_id}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                {candidate.portrait_url ? (
                  <img
                    src={candidate.portrait_url}
                    alt=""
                    className="h-14 w-14 shrink-0 rounded-sm border border-[#1d3345] bg-[#050c15] object-cover"
                  />
                ) : null}
                <div className="min-w-0">
                  <h2 className="flex flex-wrap items-center gap-2 text-base font-black text-white sm:text-lg">
                    <span className="gx-mono rounded-sm border border-[#d4a24c]/40 bg-[#050c15] px-1.5 py-0.5 text-xs font-black tabular-nums text-[#d4a24c]">
                      {candidate.rating}
                    </span>
                    <span className="truncate">{candidate.name}</span>
                  </h2>
                  {candidate.philosophy_fit ? (
                    <p className="mt-0.5 text-[11px] font-semibold text-[#34d399]">
                      {candidate.philosophy_fit}
                    </p>
                  ) : null}
                  <p className="mt-0.5 text-xs text-slate-400">
                    {candidate.role_label}
                    {candidate.nation ? ` · ${candidate.nation}` : ""}
                    {candidate.preferred_formation ? ` · ${candidate.preferred_formation}` : ""}
                    {" · "}rating{" "}
                    <span className="gx-mono tabular-nums text-slate-200">{candidate.rating}</span>
                    {" · "}
                    {candidate.style} · {candidate.temperament}
                  </p>
                  <p className="gx-mono mt-1.5 text-xs font-semibold tabular-nums text-[#d4a24c] sm:text-sm">
                    {coinWithNaira(annualFanCoin(candidate), "FAN")} Fan Coin / year
                    <span className="text-slate-500"> · </span>
                    <span className="text-[#34d399]">
                      upfront{" "}
                      {coinWithNaira(
                        upfrontFanCoin(annualFanCoin(candidate), Number(years || 3)),
                        "FAN",
                      )}{" "}
                      Fan Coin
                    </span>
                  </p>
                </div>
              </div>
              <Btn
                type="button"
                className="shrink-0"
                onClick={() => {
                  setOfferFor(candidate.profile_id);
                  setSalary(String(annualFanCoin(candidate)));
                }}
              >
                Hire
              </Btn>
            </div>
            {offerFor === candidate.profile_id && (
              <div className="mt-3 flex flex-wrap items-end gap-2.5 border-t border-[#162638] pt-3">
                <label className="block min-w-0">
                  <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Annual Fan Coin
                  </span>
                  <input
                    className="gx-input gx-mono w-36 tabular-nums"
                    type="number"
                    min="100"
                    value={salary}
                    onChange={(event) => setSalary(event.target.value)}
                  />
                </label>
                <label className="block min-w-0">
                  <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Contract Term
                  </span>
                  <select
                    className="gx-input gx-mono w-28 tabular-nums"
                    value={years}
                    onChange={(event) => setYears(event.target.value)}
                  >
                    {[1, 2, 3, 4, 5].map((year) => (
                      <option key={year} value={year}>
                        {year} years
                      </option>
                    ))}
                  </select>
                </label>
                <Btn type="button" onClick={() => hire(candidate)}>
                  Send offer
                </Btn>
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
