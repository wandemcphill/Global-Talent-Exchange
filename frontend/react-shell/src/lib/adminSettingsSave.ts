export function settingsEditorBody(
  current: Record<string, unknown>,
  draft: Record<string, unknown>,
): Record<string, unknown> | null {
  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(draft)) {
    if (typeof current[key] === "number") {
      if (value == null || String(value).trim() === "") continue;
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) continue;
      body[key] = parsed;
      continue;
    }
    body[key] = value;
  }
  return Object.keys(body).length ? body : null;
}
