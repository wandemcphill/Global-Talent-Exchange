export type JackpotStatus = {
  balance?: unknown;
  current_balance?: unknown;
  threshold_amount?: unknown;
  round_number?: unknown;
  distribution_mode?: unknown;
  contribution_rate?: unknown;
} | null | undefined;

export type JackpotFigures = {
  balance: number | null;
  threshold: number | null;
  roundNumber: string | number | null;
  distributionMode: string | null;
  contributionRatePct: number | null;
  progressPct: number | null;
};

function finiteNumber(value: unknown): number | null {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function filedJackpotFigures(status: JackpotStatus): JackpotFigures {
  if (status == null) {
    return {
      balance: null,
      threshold: null,
      roundNumber: null,
      distributionMode: null,
      contributionRatePct: null,
      progressPct: null,
    };
  }
  const balance = finiteNumber(status.balance ?? status.current_balance);
  const threshold = finiteNumber(status.threshold_amount);
  const rate = finiteNumber(status.contribution_rate);
  const progressPct =
    balance == null || threshold == null || threshold <= 0
      ? null
      : Math.min(100, Math.round((balance / threshold) * 100));
  return {
    balance,
    threshold,
    roundNumber:
      typeof status.round_number === "string" || typeof status.round_number === "number"
        ? status.round_number
        : null,
    distributionMode: typeof status.distribution_mode === "string" ? status.distribution_mode : null,
    contributionRatePct: rate == null ? null : Math.round(rate * 100),
    progressPct,
  };
}

export function filedWaterfallAmount(
  waterfall: Record<string, unknown> | null | undefined,
  key: string,
): number | null {
  if (waterfall == null) return null;
  return finiteNumber(waterfall[key]);
}
