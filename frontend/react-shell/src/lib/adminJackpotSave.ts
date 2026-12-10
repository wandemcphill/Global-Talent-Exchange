export const JACKPOT_RULE_KEYS = [
  "threshold_amount",
  "probability_limit",
  "probability_cap",
  "failsafe_hours",
  "contribution_rate",
  "distribution_mode",
  "top_split_percent",
  "min_activity_score",
] as const;

export function jackpotBalanceUpdate(raw: string): { balance: number } | null {
  if (raw.trim() === "") return null;
  const balance = Number(raw);
  if (!Number.isFinite(balance) || balance < 0) return null;
  return { balance };
}

export function jackpotRulesUpdate(
  runtime: Record<string, unknown> | null | undefined,
  edits: Record<string, unknown>,
): Record<string, number | string> | null {
  if (runtime == null) return null;
  const body: Record<string, number | string> = {};
  for (const key of JACKPOT_RULE_KEYS) {
    const edited = Object.prototype.hasOwnProperty.call(edits, key) ? edits[key] : undefined;
    const value = edited !== undefined && String(edited).trim() !== "" ? edited : runtime[key];
    if (value == null || String(value).trim() === "") return null;
    if (key === "distribution_mode") {
      const mode = String(value).trim();
      if (!mode) return null;
      body[key] = mode;
      continue;
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return null;
    body[key] = parsed;
  }
  return body;
}

export function playPriceSave(input: {
  pricesLoaded: boolean;
  coin: string;
  fan: string;
}): { price_coin: string; price_fancoin_equivalent: string } | null {
  if (!input.pricesLoaded) return null;
  if (input.coin.trim() === "" || input.fan.trim() === "") return null;
  const coin = Number(input.coin);
  const fan = Number(input.fan);
  if (!Number.isFinite(coin) || !Number.isFinite(fan) || coin < 0 || fan < 0) return null;
  return {
    price_coin: input.coin.trim(),
    price_fancoin_equivalent: input.fan.trim(),
  };
}
