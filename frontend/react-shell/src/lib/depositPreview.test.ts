import { depositCoinPreview } from "./depositPreview";

describe("depositCoinPreview", () => {
  it("does not quote one coin per naira when the rate has not loaded", () => {
    expect(depositCoinPreview({ amountNgn: "5000", rate: undefined })).toBeNull();
    expect(depositCoinPreview({ amountNgn: "5000", rate: 0 })).toBeNull();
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
