import { depositCoinPreview, withdrawalNairaPreview } from "./depositPreview";

describe("depositCoinPreview", () => {
  it("does not quote one coin per naira when the rate has not loaded", () => {
    expect(depositCoinPreview({ amountNgn: "5000", rate: undefined })).toBeNull();
    expect(depositCoinPreview({ amountNgn: "5000", rate: 0 })).toBeNull();
  });

  it("does not quote one naira per coin when the withdrawal rate has not loaded", () => {
    expect(withdrawalNairaPreview({ amountCoin: "10", rate: undefined })).toBeNull();
    expect(withdrawalNairaPreview({ amountCoin: "10", rate: 0, direction: "coin_per_fiat" })).toBeNull();
  });

  it("quotes a withdrawal at the loaded rate", () => {
    expect(
      withdrawalNairaPreview({
        amountCoin: "10",
        rate: 60,
        direction: "fiat_per_coin",
      }),
    ).toBe(600);
  });

  it("quotes the loaded naira rate", () => {
    expect(
      depositCoinPreview({
        amountNgn: "6000",
        rate: 60,
        direction: "fiat_per_coin",
      }),
    ).toBe(100);
  });
});
