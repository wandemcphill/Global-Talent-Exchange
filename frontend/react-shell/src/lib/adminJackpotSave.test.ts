import { jackpotBalanceUpdate, jackpotRulesUpdate, playPriceSave } from "./adminJackpotSave";

const runtime = {
  threshold_amount: "500.0000",
  probability_limit: "0.0500",
  probability_cap: "0.2500",
  failsafe_hours: 6,
  contribution_rate: "0.1000",
  distribution_mode: "single_winner",
  top_split_percent: "0.5000",
  min_activity_score: "1.0000",
};

describe("jackpotBalanceUpdate", () => {
  it("does not turn a blank pot total into zero", () => {
    expect(jackpotBalanceUpdate("")).toBeNull();
    expect(jackpotBalanceUpdate("   ")).toBeNull();
  });

  it("keeps an explicit zero and a typed total", () => {
    expect(jackpotBalanceUpdate("0")).toEqual({ balance: 0 });
    expect(jackpotBalanceUpdate("250")).toEqual({ balance: 250 });
  });
});

describe("jackpotRulesUpdate", () => {
  it("does not post rules when the runtime has not loaded", () => {
    expect(jackpotRulesUpdate(null, { contribution_rate: "0.2" })).toBeNull();
  });

  it("keeps the loaded rules when one field is edited", () => {
    const body = jackpotRulesUpdate(runtime, { contribution_rate: "0.2" });
    expect(body?.contribution_rate).toBe(0.2);
    expect(body?.threshold_amount).toBe(500);
    expect(body?.distribution_mode).toBe("single_winner");
    expect(body?.failsafe_hours).toBe(6);
  });
});

describe("playPriceSave", () => {
  it("does not write a zero price when the price list has not loaded", () => {
    expect(playPriceSave({ pricesLoaded: false, coin: "", fan: "" })).toBeNull();
  });

  it("keeps a typed zero and refuses a blank side", () => {
    expect(playPriceSave({ pricesLoaded: true, coin: "0", fan: "4" })).toEqual({
      price_coin: "0",
      price_fancoin_equivalent: "4",
    });
    expect(playPriceSave({ pricesLoaded: true, coin: "", fan: "4" })).toBeNull();
  });
});
