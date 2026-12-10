import { settingsEditorBody } from "./adminSettingsSave";

describe("settingsEditorBody", () => {
  it("does not turn a cleared treasury rate into zero", () => {
    expect(
      settingsEditorBody(
        { deposit_rate_value: 60, min_deposit: 100 },
        { deposit_rate_value: "" },
      ),
    ).toBeNull();
  });

  it("keeps a typed zero and a typed rate", () => {
    expect(
      settingsEditorBody(
        { deposit_rate_value: 60, min_deposit: 100 },
        { deposit_rate_value: "55", min_deposit: "0" },
      ),
    ).toEqual({ deposit_rate_value: 55, min_deposit: 0 });
  });
});
