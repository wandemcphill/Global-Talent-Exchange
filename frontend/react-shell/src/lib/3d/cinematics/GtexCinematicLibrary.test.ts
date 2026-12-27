import {
  GTEX_CINEMATIC_TEMPLATES,
  isTransactionConfirmedForCinematic,
  resolveCinematicTemplate,
} from "./GtexCinematicLibrary";

describe("GtexCinematicLibrary", () => {
  test("resolves backend-aligned cinematic templates with skip enabled", () => {
    const keys = Object.keys(GTEX_CINEMATIC_TEMPLATES);
    expect(keys.length).toBeGreaterThanOrEqual(15);
    const tpl = resolveCinematicTemplate("trophy_presentation");
    expect(tpl?.sceneId).toBe("trophy_podium");
    expect(tpl?.allowSkip).toBe(true);
    expect(tpl?.requiresBackendConfirmation).toBe(true);
    expect(tpl?.primaryAssetIds).toContain("trophy_plinth");
  });

  test("gates gift and purchase cinematics strictly on confirmed transactions", () => {
    expect(isTransactionConfirmedForCinematic({ backend_confirmed: false })).toBe(false);
    expect(isTransactionConfirmedForCinematic({ transaction_status: "pending" })).toBe(false);
    expect(isTransactionConfirmedForCinematic({ transaction_status: "failed" })).toBe(false);
    expect(isTransactionConfirmedForCinematic({ transaction_status: "rejected" })).toBe(false);
    expect(isTransactionConfirmedForCinematic({ backend_confirmed: true, transaction_status: "confirmed" })).toBe(true);
    expect(isTransactionConfirmedForCinematic({ is_preview: true, backend_confirmed: false })).toBe(true);
  });
});
