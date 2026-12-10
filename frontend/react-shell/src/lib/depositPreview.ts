export function depositCoinPreview(input: {
  amountNgn: string;
  rate: unknown;
  direction?: unknown;
}): number | null {
  if (input.amountNgn.trim() === "") return null;
  const naira = Number(input.amountNgn);
  const rate = Number(input.rate);
  if (!Number.isFinite(naira) || naira <= 0) return null;
  if (!Number.isFinite(rate) || rate <= 0) return null;
  if (input.direction === "coin_per_fiat") return naira * rate;
  return naira / rate;
}
