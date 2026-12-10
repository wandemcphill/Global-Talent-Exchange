import { displayFiledNumber, filedAmount, filedSum, filedTotal, filedWithUnit, firstFiledNumber, youthContractOfferLabel } from "./filedMetric";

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

describe("wallet amount", () => {
  test("a missing wallet is not an empty wallet", () => {
    expect(filedAmount(undefined)).toBeNull();
    expect(filedAmount("")).toBeNull();
    expect(filedAmount(0)).toBe(0);
    expect(filedAmount("125.50")).toBe(125.5);
  });

  test("a club cash total stays unfiled when one club cash figure is missing", () => {
    expect(filedTotal([])).toBe(0);
    expect(filedTotal([100, 0])).toBe(100);
    expect(filedTotal([100, undefined])).toBeNull();
  });
});

describe("club receipt figures", () => {
  test("does not turn a missing club receipt into zero", () => {
    expect(firstFiledNumber(undefined, null, "")).toBe("Not filed");
    expect(firstFiledNumber(undefined, 6500)).toBe("6,500");
    expect(filedSum([undefined, null])).toBeNull();
    expect(filedSum([0, 12])).toBe(12);
  });
});

describe("youth contract offer label", () => {
  test("does not invent a 1000 Fan Coin price", () => {
    expect(youthContractOfferLabel(undefined)).toBe("Offer Youth Contract");
    expect(youthContractOfferLabel(1250)).toBe("Offer Youth Contract (1,250 Fan Coin)");
  });
});
