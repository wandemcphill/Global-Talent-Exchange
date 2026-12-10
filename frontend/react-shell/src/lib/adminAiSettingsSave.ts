export type FiledAiStatus = {
  model?: unknown;
  max_input_tokens?: unknown;
  max_output_tokens?: unknown;
  global_requests_per_minute?: unknown;
} | null | undefined;

export type AiSettingsSavePayload = {
  enabled: boolean;
  model: string | null;
  daily_budget_usd: number;
  monthly_budget_usd: number;
  max_input_tokens: number;
  max_output_tokens: number;
  user_requests_per_minute: number;
  global_requests_per_minute: number;
};

function finiteNumber(value: unknown): number | null {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function aiSettingsSavePayload(input: {
  status: FiledAiStatus;
  enabled: boolean;
  dailyBudget: string;
  monthlyBudget: string;
  userRpm: string;
}): AiSettingsSavePayload | null {
  const status = input.status;
  if (status == null) return null;
  const daily = finiteNumber(input.dailyBudget);
  const monthly = finiteNumber(input.monthlyBudget);
  const userRpm = finiteNumber(input.userRpm);
  const maxInput = finiteNumber(status.max_input_tokens);
  const maxOutput = finiteNumber(status.max_output_tokens);
  const globalRpm = finiteNumber(status.global_requests_per_minute);
  if (daily == null || monthly == null || userRpm == null || maxInput == null || maxOutput == null || globalRpm == null) {
    return null;
  }
  const model = typeof status.model === "string" ? status.model.trim() : "";
  return {
    enabled: input.enabled,
    model: model || null,
    daily_budget_usd: daily,
    monthly_budget_usd: monthly,
    max_input_tokens: maxInput,
    max_output_tokens: maxOutput,
    user_requests_per_minute: userRpm,
    global_requests_per_minute: globalRpm,
  };
}
