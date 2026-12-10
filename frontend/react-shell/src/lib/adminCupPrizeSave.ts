export type NamedCupPrizeSave = {
  first: number;
  second: number;
  third: number;
};

function prizeAmount(raw: string): number | null {
  if (raw.trim() === "") return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

export function namedCupPrizeSave(input: {
  prizesLoaded: boolean;
  cupId: string;
  first: string;
  second: string;
  third: string;
}): NamedCupPrizeSave | null {
  if (!input.prizesLoaded || input.cupId.trim() === "") return null;
  const first = prizeAmount(input.first);
  const second = prizeAmount(input.second);
  const third = prizeAmount(input.third);
  if (first == null || second == null || third == null) return null;
  return { first, second, third };
}
