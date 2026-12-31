/**
 * Animation clip licensing governance for `gtex_mixamo_clips.glb`.
 *
 * The four `Gtex_*` clips were retargeted from Unity-origin assets and remain on
 * HOLD until their specific commercial licence documentation is verified. Until
 * cleared, runtime loaders must skip them and map affected states onto approved
 * Adobe Mixamo clips already bundled inside `gtex_mixamo_clips.glb`.
 *
 * Existing Mixamo footballer rigs (`gtex_gt_mixamo_kit.glb`, `gtex_mixamo_clips.glb`)
 * and Ara staff assets (`/models/staff/*.glb`) are preserved intact.
 */

export const HOLD_LICENSE_CLIPS: ReadonlySet<string> = new Set([
  "Gtex_Dribble_Run",
  "Gtex_Strike",
  "Gtex_Standing_Tackle",
  "Gtex_Slump",
]);

export const HOLD_CLIP_APPROVED_MIXAMO_FALLBACKS: Readonly<Record<string, string>> = {
  Gtex_Dribble_Run: "Forward_Jog_Dribbling_Soccer_Ball",
  Gtex_Strike: "Jogging_And_Kicking_A_Soccerball_Forward",
  Gtex_Standing_Tackle: "Goalkeeper_Left_Body_Block",
  Gtex_Slump: "Mixamo_Defeat_Reaction",
};

export function isHoldLicenseClip(clipName: string): boolean {
  return HOLD_LICENSE_CLIPS.has(clipName);
}

export function resolveApprovedMixamoClipName(clipName: string): string {
  return HOLD_CLIP_APPROVED_MIXAMO_FALLBACKS[clipName] ?? clipName;
}
