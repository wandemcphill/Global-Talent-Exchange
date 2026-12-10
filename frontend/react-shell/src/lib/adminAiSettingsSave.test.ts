import { aiSettingsSavePayload } from "./adminAiSettingsSave";

describe("aiSettingsSavePayload", () => {
  it("does not invent a 25 dollar budget when AI settings are not loaded", () => {
    expect(
      aiSettingsSavePayload({
        status: null,
        enabled: true,
        dailyBudget: "25",
        monthlyBudget: "400",
        userRpm: "12",
      }),
    ).toBeNull();
  });

  it("saves the loaded token limits with the budget the admin is looking at", () => {
    expect(
      aiSettingsSavePayload({
        status: {
          model: "gpt-4o-mini",
          max_input_tokens: 1500,
          max_output_tokens: 600,
          global_requests_per_minute: 40,
        },
        enabled: false,
        dailyBudget: "5",
        monthlyBudget: "80",
        userRpm: "3",
      }),
    ).toEqual({
      enabled: false,
      model: "gpt-4o-mini",
      daily_budget_usd: 5,
      monthly_budget_usd: 80,
      max_input_tokens: 1500,
      max_output_tokens: 600,
      user_requests_per_minute: 3,
      global_requests_per_minute: 40,
    });
  });
});
