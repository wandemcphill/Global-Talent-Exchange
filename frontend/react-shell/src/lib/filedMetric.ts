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
