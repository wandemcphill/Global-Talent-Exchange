import { fmt } from "@/lib/owner";

export function displayFiledNumber(value: unknown): string {
  if (value === null || value === undefined || value === "") return "Not filed";
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return "Not filed";
  return fmt(parsed);
}

export function filedWithUnit(value: unknown, unit: string): string {
  const text = displayFiledNumber(value);
  return text === "Not filed" ? text : `${text}${unit}`;
}

export function filedAmount(value: unknown): number | null {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function firstFiledNumber(...values: unknown[]): string {
  for (const value of values) {
    const text = displayFiledNumber(value);
    if (text !== "Not filed") return text;
  }
  return "Not filed";
}

export function filedTotal(values: unknown[]): number | null {
  let total = 0;
  for (const value of values) {
    const amount = filedAmount(value);
    if (amount == null) return null;
    total += amount;
  }
  return total;
}

export function filedSum(values: unknown[]): number | null {
  let total = 0;
  let sawNumber = false;
  for (const value of values) {
    if (value == null || value === "") continue;
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) continue;
    total += parsed;
    sawNumber = true;
  }
  return sawNumber ? total : null;
}

export function youthContractOfferLabel(cost: unknown): string {
  const text = displayFiledNumber(cost);
  return text === "Not filed" ? "Offer Youth Contract" : `Offer Youth Contract (${text} Fan Coin)`;
}
