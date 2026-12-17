/**
 * GTEX Phase 1 Gate 1.1 — Canonical 3D Asset Manifest, Licence/Permission Register & Model Validator.
 * Separates independently verified licences from owner-confirmed project permissions per Readiness Gate Rev 1.2.
 * Never falsely claims CC0 or MIT without independent verification.
 */

export type AssetRuntimeTarget = 'react-webgl' | 'unity-only' | 'offline-tooling-only' | 'rejected';

export type LicenceVerificationKind =
  | 'INDEPENDENTLY_VERIFIED_CC0'
  | 'INDEPENDENTLY_VERIFIED_MIT'
  | 'INDEPENDENTLY_VERIFIED_APACHE_2'
  | 'INDEPENDENTLY_VERIFIED_MIXAMO_ROYALTY_FREE'
  | 'INDEPENDENTLY_VERIFIED_MIXKIT_FREE'
  | 'INDEPENDENTLY_VERIFIED_CMU_FREE'
  | 'GTEX_PROPRIETARY_INTERNAL'
  | 'OWNER_CONFIRMED_PROJECT_PERMISSION'
  | 'PLATFORM_CC0_URL_PENDING'
  | 'UNVERIFIED_USE_FREE_REPLACEMENT'
  | 'GPL_3_0_OFFLINE_ONLY';

export interface GtexAssetEntry {
  id: string;
  name: string;
  repoPath: string;
  runtimeStrategy: 'procedural-webgl-composite' | 'glb-when-integrated' | 'woff2-font' | 'canvas-2d' | 'offline-only' | 'excluded';
  target: AssetRuntimeTarget;
  licenceVerification: LicenceVerificationKind;
  licenceDetail: string;
  ownerConfirmedForGtex: boolean;
  commercialUseAllowed: boolean;
  bundleInBrowserWebGL: boolean;
  worldBoundsMeters?: [number, number, number];
  pivotCorrectionMeters?: [number, number, number];
  maxTrianglesBudget: number;
  maxDrawCallsBudget: number;
  notes: string;
}

export interface AssetValidationReport {
  totalRegistered: number;
  approvedForWebGL: number;
  rejectedOrExcluded: number;
  offlineIsolated: number;
  errors: string[];
  warnings: string[];
  passed: boolean;
}

export const GTEX_ASSET_MANIFEST: readonly GtexAssetEntry[] = [
  {
    id: 'stadium-main-arena',
    name: 'Main Championship Stadium (Innerscene CC0 / Procedural Bowl)',
    repoPath: 'frontend/react-shell/public/models/match/football-stadium.glb',
    runtimeStrategy: 'procedural-webgl-composite',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_CC0',
    licenceDetail: 'CC0 1.0 Universal (Innerscene Corp embedded glTF copyright; duplicate cc0_football_stadium.glb deduplicated)',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    worldBoundsMeters: [158, 34, 126],
    maxTrianglesBudget: 90000,
    maxDrawCallsBudget: 45,
    notes: 'In browser runtime, procedural multi-tier floodlit stadium bowl renders immediately with zero 404s; Antigravity maps Draco-compressed football-stadium.glb on repo integration.',
  },
  {
    id: 'footballer-mixamo-rig',
    name: 'Purchased Mixamo 65-Bone Footballer Rig',
    repoPath: 'public/models/footballer/gtex_home_kit_mixamo.glb',
    runtimeStrategy: 'glb-when-integrated',
    target: 'react-webgl',
    licenceVerification: 'OWNER_CONFIRMED_PROJECT_PERMISSION',
    licenceDetail: 'Commercial purchase — owner explicitly confirmed GTEX project-use permission (Rev 1.2); not labelled CC0/MIT.',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    worldBoundsMeters: [0.68, 1.82, 0.34],
    maxTrianglesBudget: 12000,
    maxDrawCallsBudget: 6,
    notes: 'Loaded live via GLTFLoader + SkeletonUtils.clone in FootballerRig.ts with dynamic team kit/shorts/skin customization.',
  },
  {
    id: 'footballer-mixamo-clips-65',
    name: 'Adobe Mixamo Football Animation Set (65 Clips)',
    repoPath: 'public/models/footballer/gtex_mixamo_clips.glb',
    runtimeStrategy: 'glb-when-integrated',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_MIXAMO_ROYALTY_FREE',
    licenceDetail: 'Adobe Mixamo Royalty-Free Terms (baked/compiled in app only; raw FBX excluded)',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    maxTrianglesBudget: 0,
    maxDrawCallsBudget: 0,
    notes: '65 genuine Mixamo clips loaded live via gtexGlbLoader.ts with bone track remapping; the 4 Unity-retargeted clips (Gtex_Dribble_Run, Gtex_Strike, Gtex_Standing_Tackle, Gtex_Slump) are strictly filtered out.',
  },
  {
    id: 'footballer-unity-4-clips',
    name: '4 Unity-Retargeted Football Clips (Replaced in Browser)',
    repoPath: 'Gtex_Test_Migration/Assets/Arts/FootballPlayer/Animations/*.fbx',
    runtimeStrategy: 'excluded',
    target: 'unity-only',
    licenceVerification: 'UNVERIFIED_USE_FREE_REPLACEMENT',
    licenceDetail: 'Unity Asset Store FBX origin — kept Unity-only; filtered out of browser WebGL AnimationMixer.',
    ownerConfirmedForGtex: false,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: false,
    maxTrianglesBudget: 0,
    maxDrawCallsBudget: 0,
    notes: 'Excluded from React WebGL runtime to keep browser licensing clean.',
  },
  {
    id: 'trophy-championship-cup',
    name: 'Championship Trophy (Pivot-Centered Existing Asset)',
    repoPath: 'public/models/presentation/cc0_championship_trophy.glb',
    runtimeStrategy: 'glb-when-integrated',
    target: 'react-webgl',
    licenceVerification: 'OWNER_CONFIRMED_PROJECT_PERMISSION',
    licenceDetail: 'Existing project asset confirmed by owner (source URL unverified; NOT falsely labelled CC0 despite filename prefix). Valid world-space geometry 0.165m × 0.292m × 0.119m.',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    worldBoundsMeters: [0.165, 0.292, 0.119],
    pivotCorrectionMeters: [-0.088, 0, 0.073],
    maxTrianglesBudget: 4000,
    maxDrawCallsBudget: 4,
    notes: 'Loaded live in Trophy Room with automatic Box3 pivot centering so trophy sits centered on pedestals.',
  },
  {
    id: 'vip-executive-box-inhouse',
    name: 'GTEX VIP Executive Hospitality Box (In-House PBR)',
    repoPath: 'src/lib/3d/scenes/ClubWorldScene.ts#buildVipExecutiveBox',
    runtimeStrategy: 'procedural-webgl-composite',
    target: 'react-webgl',
    licenceVerification: 'GTEX_PROPRIETARY_INTERNAL',
    licenceDetail: 'GTEX Proprietary / Internal Copyright (All Rights Reserved) — replaces defective royal_penthouse_box.glb',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    worldBoundsMeters: [14, 4.2, 8.5],
    maxTrianglesBudget: 22000,
    maxDrawCallsBudget: 24,
    notes: 'Authentic elevated luxury box with panoramic pitch view, leather seats, brass railings, and dark-navy architectural paneling.',
  },
  {
    id: 'royal-penthouse-box-rejected',
    name: 'Defective royal_penthouse_box.glb (Dugout Duplicate — REJECTED)',
    repoPath: 'frontend/react-shell/public/models/showroom/royal_penthouse_box.glb',
    runtimeStrategy: 'excluded',
    target: 'rejected',
    licenceVerification: 'PLATFORM_CC0_URL_PENDING',
    licenceDetail: 'Byte-for-byte duplicate of dugout_shelter.glb — REJECTED as VIP Box per Phase 0 & Rev 1.2.',
    ownerConfirmedForGtex: false,
    commercialUseAllowed: false,
    bundleInBrowserWebGL: false,
    worldBoundsMeters: [4.0, 2.18, 1.87],
    maxTrianglesBudget: 0,
    maxDrawCallsBudget: 0,
    notes: 'Never mounted as VIP Executive Box.',
  },
  {
    id: 'private-jet-inhouse-cabin',
    name: 'GTEX Sovereign 900X Executive Jet + In-House PBR Cabin & Cockpit',
    repoPath: 'public/models/presentation/sovereign_900x_jet.glb',
    runtimeStrategy: 'glb-when-integrated',
    target: 'react-webgl',
    licenceVerification: 'GTEX_PROPRIETARY_INTERNAL',
    licenceDetail: 'GTEX Proprietary / Internal Copyright + existing Sovereign 900X exterior asset — paid Phase 9 jet ($150-$400) strictly excluded per Rev 1.2.',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    worldBoundsMeters: [15.5, 4.8, 16.0],
    maxTrianglesBudget: 28000,
    maxDrawCallsBudget: 28,
    notes: 'Loads real Sovereign 900X exterior GLB on floodlit tarmac paired with in-house executive cabin cutaway.',
  },
  {
    id: 'ara-3d-gen-staff-core',
    name: 'Ara 3D Gen Rigged Non-Playing Staff GLBs (MakeHuman CC0 + CMU Mocap)',
    repoPath: 'public/models/staff/*.glb',
    runtimeStrategy: 'glb-when-integrated',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_MIT',
    licenceDetail: 'Ara 3D Gen Core (MIT) + User-Owned Outputs + MakeHuman Base Meshes (CC0 1.0) + CMU Mocap Animations (Free Commercial).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    worldBoundsMeters: [0.64, 1.78, 0.32],
    maxTrianglesBudget: 76000,
    maxDrawCallsBudget: 16,
    notes: '4 rigged & animated Ara 3D Gen GLBs (Executive Male, Executive Female, Doctor, Coach/Scout) loaded live via gtexGlbLoader.ts.',
  },
  {
    id: 'ara-blender-addon-isolated',
    name: 'Ara Studio Blender Add-on (GPL-3.0 Offline Only)',
    repoPath: 'external/olatunde85/3d-gen/blender_addon',
    runtimeStrategy: 'offline-only',
    target: 'offline-tooling-only',
    licenceVerification: 'GPL_3_0_OFFLINE_ONLY',
    licenceDetail: 'GPL-3.0 — STRICTLY ISOLATED OFFLINE AUTHORING TOOLING. Never bundled into browser or backend runtime.',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: false,
    maxTrianglesBudget: 0,
    maxDrawCallsBudget: 0,
    notes: 'Verified excluded from runtime bundle.',
  },
  {
    id: 'campus-architecture-internal',
    name: 'GTEX Club Campus GLB Pack + Architectural Executive Suites',
    repoPath: 'public/models/campus/*.glb',
    runtimeStrategy: 'glb-when-integrated',
    target: 'react-webgl',
    licenceVerification: 'GTEX_PROPRIETARY_INTERNAL',
    licenceDetail: 'GTEX Proprietary / Internal Copyright (All Rights Reserved) — NOT MIT.',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    worldBoundsMeters: [120, 24, 96],
    maxTrianglesBudget: 65000,
    maxDrawCallsBudget: 40,
    notes: 'Loads real stadium_main.glb, club_hq.glb, academy_complex.glb, high_performance_centre.glb, floodlight_tower.glb, and campus_tree_cluster.glb.',
  },
  {
    id: 'phosphor-icons-woff2',
    name: 'Phosphor Icons WOFF2 Font (@phosphor-icons/web)',
    repoPath: 'node_modules/@phosphor-icons/web',
    runtimeStrategy: 'woff2-font',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_MIT',
    licenceDetail: 'MIT License — pure WOFF2 icon font, zero SVG.',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    maxTrianglesBudget: 0,
    maxDrawCallsBudget: 0,
    notes: 'Replaces lucide-react across all browser UI surfaces.',
  },
  {
    id: 'canvas-2d-tactical-and-charts',
    name: 'GTEX Canvas2D Pitch & Market Chart Engine',
    repoPath: 'src/components/match/Pitch2DCanvas.tsx',
    runtimeStrategy: 'canvas-2d',
    target: 'react-webgl',
    licenceVerification: 'GTEX_PROPRIETARY_INTERNAL',
    licenceDetail: 'GTEX Proprietary / Internal Copyright — zero SVG charts & tactical pitch.',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    maxTrianglesBudget: 0,
    maxDrawCallsBudget: 0,
    notes: 'Replaces recharts and inline SVG match overlays.',
  },
];

/**
 * Validates the asset manifest at build/test time and runtime startup.
 * Enforces: no rejected/GPL/Unity-only asset marked bundleInBrowserWebGL,
 * valid positive world bounds for 3D geometry assets, and non-empty licence records.
 */
export function validateAssetManifest(
  entries: readonly GtexAssetEntry[] = GTEX_ASSET_MANIFEST,
): AssetValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const seenIds = new Set<string>();
  let approvedForWebGL = 0;
  let rejectedOrExcluded = 0;
  let offlineIsolated = 0;

  for (const entry of entries) {
    if (seenIds.has(entry.id)) {
      errors.push(`Duplicate asset id detected: ${entry.id}`);
    }
    seenIds.add(entry.id);

    if (!entry.licenceDetail || entry.licenceDetail.trim().length < 8) {
      errors.push(`Asset ${entry.id} is missing licenceDetail documentation.`);
    }

    if (entry.licenceVerification === 'GPL_3_0_OFFLINE_ONLY') {
      offlineIsolated += 1;
      if (entry.bundleInBrowserWebGL) {
        errors.push(`CRITICAL: GPL-3.0 asset ${entry.id} must NEVER be bundled in browser WebGL.`);
      }
    }

    if (entry.target === 'rejected' || entry.target === 'unity-only') {
      rejectedOrExcluded += 1;
      if (entry.bundleInBrowserWebGL) {
        errors.push(`CRITICAL: ${entry.target} asset ${entry.id} cannot be bundled in browser WebGL.`);
      }
    }

    if (entry.bundleInBrowserWebGL) {
      approvedForWebGL += 1;
      if (!entry.ownerConfirmedForGtex) {
        errors.push(`WebGL asset ${entry.id} lacks owner confirmation.`);
      }
      if (entry.worldBoundsMeters) {
        const [w, h, d] = entry.worldBoundsMeters;
        if (w <= 0 || h <= 0 || d <= 0) {
          errors.push(`Asset ${entry.id} has non-positive world bounds: [${w}, ${h}, ${d}].`);
        }
      }
    }

    if (entry.id === 'trophy-championship-cup' && !entry.pivotCorrectionMeters) {
      warnings.push('Championship trophy is missing pivotCorrectionMeters centering offset.');
    }
  }

  return {
    totalRegistered: entries.length,
    approvedForWebGL,
    rejectedOrExcluded,
    offlineIsolated,
    errors,
    warnings,
    passed: errors.length === 0,
  };
}
