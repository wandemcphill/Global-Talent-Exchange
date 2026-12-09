import { filedJackpotFigures, filedWaterfallAmount } from "./jackpotDisplay";

describe("filedJackpotFigures", () => {
  it("does not invent a live round when the jackpot state is missing", () => {
    expect(filedJackpotFigures(null)).toEqual({
      balance: null,
      threshold: null,
      roundNumber: null,
      distributionMode: null,
      contributionRatePct: null,
      progressPct: null,
    });
  });

  it("uses the filed contribution rate instead of a 25 percent fallback", () => {
    const figures = filedJackpotFigures({
      balance: "40",
      threshold_amount: "500",
      round_number: 3,
      distribution_mode: "single_winner",
      contribution_rate: "0.1000",
    });
    expect(figures.contributionRatePct).toBe(10);
    expect(figures.balance).toBe(40);
    expect(figures.progressPct).toBe(8);
    expect(figures.roundNumber).toBe(3);
  });
});

describe("filedWaterfallAmount", () => {
  it("does not borrow the live jackpot balance when the pool is missing", () => {
    expect(filedWaterfallAmount(null, "jackpot_ecosystem_pool_gtex")).toBeNull();
    expect(filedWaterfallAmount({ jackpot_ecosystem_pool_gtex: 0 }, "jackpot_ecosystem_pool_gtex")).toBe(0);
  });
});
