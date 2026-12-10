export type FiledCommissions = {
  buy_commission_bps?: unknown;
  sell_commission_bps?: unknown;
  instant_sell_fee_bps?: unknown;
  withdrawal_fee_bps?: unknown;
  minimum_withdrawal_fee_credits?: unknown;
} | null | undefined;

export type CommissionSavePayload = {
  buy_commission_bps: number;
  sell_commission_bps: number;
  instant_sell_fee_bps: number;
  withdrawal_fee_bps: number;
  minimum_withdrawal_fee_credits: string;
  reason: string;
};

function finiteNumber(value: unknown): number | null {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function filedAdminAmount(value: unknown): number | null {
  return finiteNumber(value);
}

export function commissionSavePayload(input: {
  commissions: FiledCommissions;
  buyBps: string;
  sellBps: string;
  withdrawalBps: string;
  reason: string;
}): CommissionSavePayload | null {
  const filed = input.commissions;
  if (filed == null) return null;
  const buy = finiteNumber(input.buyBps);
  const sell = finiteNumber(input.sellBps);
  const withdrawal = finiteNumber(input.withdrawalBps);
  const instant = finiteNumber(filed.instant_sell_fee_bps);
  const minimum = filed.minimum_withdrawal_fee_credits;
  if (buy == null || sell == null || withdrawal == null || instant == null) return null;
  if (minimum == null || String(minimum).trim() === "") return null;
  return {
    buy_commission_bps: buy,
    sell_commission_bps: sell,
    instant_sell_fee_bps: instant,
    withdrawal_fee_bps: withdrawal,
    minimum_withdrawal_fee_credits: String(minimum),
    reason: input.reason.trim() || "Commission calibration",
  };
}
