import { displayFiledNumber, filedWithUnit } from "./filedMetric";

describe("filed campus metrics", () => {
  test("a missing stadium capacity is not replaced with 30000", () => {
    expect(displayFiledNumber(undefined)).toBe("Not filed");
    expect(displayFiledNumber(null)).toBe("Not filed");
    expect(filedWithUnit(undefined, " seats")).toBe("Not filed");
  });

  test("a filed capacity keeps its own number, including zero", () => {
    expect(displayFiledNumber(18500)).toBe("18,500");
    expect(filedWithUnit(0, " seats")).toBe("0 seats");
  });
});
