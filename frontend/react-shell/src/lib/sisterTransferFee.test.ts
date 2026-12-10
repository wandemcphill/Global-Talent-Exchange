import { sisterTransferFee } from "./sisterTransferFee";

describe("sisterTransferFee", () => {
  it("does not turn a blank fee into a free transfer", () => {
    expect(sisterTransferFee("")).toBeNull();
    expect(sisterTransferFee("0")).toBeNull();
    expect(sisterTransferFee("-10")).toBeNull();
  });

  it("keeps a positive fee", () => {
    expect(sisterTransferFee("240")).toBe(240);
  });
});
