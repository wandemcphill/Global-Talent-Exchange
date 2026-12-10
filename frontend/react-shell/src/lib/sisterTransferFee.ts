export function sisterTransferFee(raw: string): number | null {
  if (raw.trim() === "") return null;
  const fee = Number(raw);
  if (!Number.isFinite(fee) || fee <= 0) return null;
  return fee;
}
