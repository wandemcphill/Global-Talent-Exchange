import { displayFiledNumber, filedWithUnit, youthContractOfferLabel } from "./filedMetric";

describe("filed campus metrics", () => {
  test("a missing stadium capacity is not replaced with 30000", () => {
    expect(displayFiledNumber(undefined)).toBe("Not filed");
    expect(displayFiledNumber(null)).toBe("Not filed");
    expect(filedWithUnit(undefined, " seats")).toBe("Not filed");
  });

  test("a missing wallet liability is not shown as zero coin", () => {
    expect(displayFiledNumber(undefined)).toBe("Not filed");
    expect(displayFiledNumber(0)).toBe("0");
  });

  test("a filed capacity keeps its own number, including zero", () => {
    expect(displayFiledNumber(18500)).toBe("18,500");
    expect(filedWithUnit(0, " seats")).toBe("0 seats");
  });
});

describe("youth contract offer label", () => {
  test("does not invent a 1000 Fan Coin price", () => {
    expect(youthContractOfferLabel(undefined)).toBe("Offer Youth Contract");
    expect(youthContractOfferLabel(1250)).toBe("Offer Youth Contract (1,250 Fan Coin)");
  });
});
