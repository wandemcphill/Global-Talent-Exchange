import { commissionSavePayload, filedAdminAmount } from "./adminCommissionSave";

describe("commissionSavePayload", () => {
  it("does not invent an instant-sell fee when the filed commissions are missing", () => {
    expect(
      commissionSavePayload({
        commissions: null,
        buyBps: "250",
        sellBps: "250",
        withdrawalBps: "150",
        reason: "guess",
      }),
    ).toBeNull();
  });

  it("keeps the filed instant-sell fee instead of substituting 500", () => {
    expect(
      commissionSavePayload({
        commissions: {
          instant_sell_fee_bps: 75,
          minimum_withdrawal_fee_credits: "5.0000",
        },
        buyBps: "150",
        sellBps: "150",
        withdrawalBps: "1000",
        reason: "Calibration",
      }),
    ).toEqual({
      buy_commission_bps: 150,
      sell_commission_bps: 150,
      instant_sell_fee_bps: 75,
      withdrawal_fee_bps: 1000,
      minimum_withdrawal_fee_credits: "5.0000",
      reason: "Calibration",
    });
  });
});

describe("filedAdminAmount", () => {
  it("does not turn a missing treasury figure into zero", () => {
    expect(filedAdminAmount(undefined)).toBeNull();
    expect(filedAdminAmount(0)).toBe(0);
  });
});
