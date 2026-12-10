import { namedCupPrizeSave } from "./adminCupPrizeSave";

describe("namedCupPrizeSave", () => {
  it("does not turn blank prize places into zero", () => {
    expect(
      namedCupPrizeSave({
        prizesLoaded: true,
        cupId: "cup-1",
        first: "",
        second: "500000",
        third: "200000",
      }),
    ).toBeNull();
  });

  it("does not save a prize when the cup list has not loaded", () => {
    expect(
      namedCupPrizeSave({
        prizesLoaded: false,
        cupId: "cup-1",
        first: "1000000",
        second: "500000",
        third: "200000",
      }),
    ).toBeNull();
  });

  it("keeps an explicit zero and the typed places", () => {
    expect(
      namedCupPrizeSave({
        prizesLoaded: true,
        cupId: "cup-1",
        first: "1000000",
        second: "0",
        third: "200000",
      }),
    ).toEqual({ first: 1000000, second: 0, third: 200000 });
  });
});
