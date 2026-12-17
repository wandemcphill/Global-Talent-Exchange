/**
 * GTEX Phase 1 Gate 1.1 — Canonical 3D Asset Manifest, Licence/Permission Register & Model Validator.
 * Separates independently verified licences from owner-confirmed project permissions per Readiness Gate Rev 1.2.
 * All required Stage A 3D assets are physically bundled under `public/models/` — zero deferred `glb-when-integrated` claims.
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

export type AssetRuntimeStrategy =
  | 'bundled-glb'
  | 'bundled-hdr'
  | 'procedural-webgl-composite'
  | 'woff2-font'
  | 'canvas-2d'
  | 'offline-only'
  | 'excluded';

export interface GtexAssetEntry {
  id: string;
  name: string;
  repoPath: string;
  sourceUrl: string;
  runtimeStrategy: AssetRuntimeStrategy;
  target: AssetRuntimeTarget;
  licenceVerification: LicenceVerificationKind;
  licenceDetail: string;
  ownerConfirmedForGtex: boolean;
  commercialUseAllowed: boolean;
  bundleInBrowserWebGL: boolean;
  fileSizeBytes?: number;
  sha256?: string;
  triangleCount?: number;
  skeletonJoints?: number;
  animationClipsCount?: number;
  worldBoundsMeters?: [number, number, number];
  pivotCorrectionMeters?: [number, number, number];
  maxTrianglesBudget: number;
  maxDrawCallsBudget: number;
  intendedScenes: string[];
  notes: string;
}

export interface AssetValidationReport {
  totalRegistered: number;
  approvedForWebGL: number;
  bundledGlbCount: number;
  rejectedOrExcluded: number;
  offlineIsolated: number;
  errors: string[];
  warnings: string[];
  passed: boolean;
}

export const GTEX_ASSET_MANIFEST: readonly GtexAssetEntry[] = [
  {
    id: 'footballer-mixamo-rig',
    name: 'Purchased Mixamo 65-Bone Footballer Rig (gtex_home_kit_mixamo.glb)',
    repoPath: 'public/models/footballer/gtex_home_kit_mixamo.glb',
    sourceUrl: 'https://raw.githubusercontent.com/wandemcphill/Global-Talent-Exchange/main/frontend/react-shell/public/models/footballer/gtex_home_kit_mixamo.glb',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'OWNER_CONFIRMED_PROJECT_PERMISSION',
    licenceDetail: 'Commercial purchase — owner explicitly confirmed GTEX project-use permission (Rev 1.2); kept strictly separate from CC0/MIT.',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 5776884,
    sha256: '5200a83b1b033a6c3d96044e86290f8e08e2c3d63c080372aaa29f12c55b287c',
    triangleCount: 29085,
    skeletonJoints: 65,
    animationClipsCount: 0,
    worldBoundsMeters: [0.68, 1.82, 0.34],
    maxTrianglesBudget: 32000,
    maxDrawCallsBudget: 6,
    intendedScenes: ['MatchPitch3DScene', 'ClubWorldScene', 'IdentityStudio3DScene', 'CinematicStage3D'],
    notes: 'Selected over 14.8MB gtex_gt_mixamo_kit.glb after inspection confirmed identical 29,085-tri mesh, 65-bone skeleton & 2048px textures at 61% smaller payload. Loaded via GLTFLoader + SkeletonUtils.clone.',
  },
  {
    id: 'footballer-mixamo-clips-65',
    name: 'Adobe Mixamo Football Animation Set (65 Genuine Clips)',
    repoPath: 'public/models/footballer/gtex_mixamo_clips.glb',
    sourceUrl: 'https://raw.githubusercontent.com/wandemcphill/Global-Talent-Exchange/main/frontend/react-shell/public/models/footballer/gtex_mixamo_clips.glb',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_MIXAMO_ROYALTY_FREE',
    licenceDetail: 'Adobe Mixamo Royalty-Free Terms (baked/compiled in app only; raw FBX excluded; 4 Unity-retargeted clips physically stripped from bundled GLB).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 7551700,
    sha256: 'c245c2e7375abe9e074871445f38f27a1fd293ea4e6872fca2079abc54d2a8d1',
    triangleCount: 0,
    skeletonJoints: 52,
    animationClipsCount: 65,
    maxTrianglesBudget: 0,
    maxDrawCallsBudget: 0,
    intendedScenes: ['MatchPitch3DScene', 'ClubWorldScene', 'IdentityStudio3DScene', 'CinematicStage3D'],
    notes: 'Physically stripped of Gtex_Dribble_Run, Gtex_Strike, Gtex_Standing_Tackle, and Gtex_Slump; contains strictly 65 genuine Mixamo clips.',
  },
  {
    id: 'footballer-unity-4-clips',
    name: '4 Unity-Retargeted Football Clips (Excluded from Browser)',
    repoPath: 'Gtex_Test_Migration/Assets/Arts/FootballPlayer/Animations/*.fbx',
    sourceUrl: 'Gtex_Test_Migration/Assets/Arts/FootballPlayer/Animations/',
    runtimeStrategy: 'excluded',
    target: 'unity-only',
    licenceVerification: 'UNVERIFIED_USE_FREE_REPLACEMENT',
    licenceDetail: 'Unity Asset Store FBX origin — kept Unity-only; stripped from gtex_mixamo_clips.glb and rejected by browser loader.',
    ownerConfirmedForGtex: false,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: false,
    maxTrianglesBudget: 0,
    maxDrawCallsBudget: 0,
    intendedScenes: [],
    notes: 'Excluded from React WebGL runtime.',
  },
  {
    id: 'ara-staff-executive-male',
    name: 'Ara 3D Gen Executive Male (The Corporate High-Flier)',
    repoPath: 'public/models/staff/The_Corporate_High-Flier.glb',
    sourceUrl: 'https://github.com/olatunde85/3d-gen (generated locally via ara3d@0.30.0 --preset "The Corporate High-Flier")',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_MIT',
    licenceDetail: 'Ara 3D Gen Core (MIT) + User-Owned Generated Output + MakeHuman Base Mesh (CC0 1.0) + CMU Mocap Animations (Free Commercial).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 7934300,
    sha256: '7990ab7dc0e2ac70c8798a048eee206fc9e730f491bfc22735d9a5f63489581d',
    triangleCount: 58918,
    skeletonJoints: 70,
    animationClipsCount: 12,
    worldBoundsMeters: [0.64, 1.9, 0.34],
    maxTrianglesBudget: 95000,
    maxDrawCallsBudget: 28,
    intendedScenes: ['StaffShowcase3DScene', 'ClubWorldScene', 'CinematicStage3D'],
    notes: 'Genuine Ara 3D Gen rigged character with 16 PBR textures and 12 CMU Mocap animations (Idle, Handshake, Talk with gestures, Sit idle, Look around, Cry, Wave, Clap, Coach clap, Point, Walk, Talk).',
  },
  {
    id: 'ara-staff-executive-female',
    name: 'Ara 3D Gen Executive Female (The Female Executive)',
    repoPath: 'public/models/staff/The_Female_Executive.glb',
    sourceUrl: 'https://github.com/olatunde85/3d-gen (generated locally via ara3d@0.30.0 --preset "The Female Executive")',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_MIT',
    licenceDetail: 'Ara 3D Gen Core (MIT) + User-Owned Generated Output + MakeHuman Base Mesh (CC0 1.0) + CMU Mocap Animations (Free Commercial).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 8778572,
    sha256: '800439a4883c987870be53570e41fa49b680b0adaadde85f1829134507f206fa',
    triangleCount: 64374,
    skeletonJoints: 70,
    animationClipsCount: 12,
    worldBoundsMeters: [0.58, 1.71, 0.32],
    maxTrianglesBudget: 95000,
    maxDrawCallsBudget: 28,
    intendedScenes: ['StaffShowcase3DScene', 'ClubWorldScene', 'CinematicStage3D'],
    notes: 'Genuine Ara 3D Gen rigged female executive character with tailored blazer, silk blouse, 16 PBR textures and 12 CMU Mocap clips.',
  },
  {
    id: 'ara-staff-medical-director',
    name: 'Ara 3D Gen Medical Director (The Doctor)',
    repoPath: 'public/models/staff/The_Doctor.glb',
    sourceUrl: 'https://github.com/olatunde85/3d-gen (generated locally via ara3d@0.30.0 --preset "The Doctor")',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_MIT',
    licenceDetail: 'Ara 3D Gen Core (MIT) + User-Owned Generated Output + MakeHuman Base Mesh (CC0 1.0) + CMU Mocap Animations (Free Commercial).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 9318520,
    sha256: 'ede26a8c3a38f1e64920b31e6a6ec24a7b54b2d6be7e6ca6124892ee144a82ae',
    triangleCount: 90814,
    skeletonJoints: 69,
    animationClipsCount: 12,
    worldBoundsMeters: [0.64, 1.84, 0.34],
    maxTrianglesBudget: 95000,
    maxDrawCallsBudget: 28,
    intendedScenes: ['StaffShowcase3DScene', 'ClubWorldScene', 'CinematicStage3D'],
    notes: 'Genuine Ara 3D Gen rigged doctor character with clinical coat/scrubs, 12 PBR textures and 12 CMU Mocap clips.',
  },
  {
    id: 'ara-staff-coach-scout',
    name: 'Ara 3D Gen Coach & Scout (The Gym Instructor)',
    repoPath: 'public/models/staff/The_Gym_Instructor.glb',
    sourceUrl: 'https://github.com/olatunde85/3d-gen (generated locally via ara3d@0.30.0 --preset "The Gym Instructor")',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_MIT',
    licenceDetail: 'Ara 3D Gen Core (MIT) + User-Owned Generated Output + MakeHuman Base Mesh (CC0 1.0) + CMU Mocap Animations (Free Commercial).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 9052400,
    sha256: '14b965640220384eef9ffc3294e589e069dcc535f0e952b4b2bea6aa25bc00cc',
    triangleCount: 54808,
    skeletonJoints: 73,
    animationClipsCount: 12,
    worldBoundsMeters: [0.62, 1.71, 0.32],
    maxTrianglesBudget: 95000,
    maxDrawCallsBudget: 28,
    intendedScenes: ['StaffShowcase3DScene', 'ClubWorldScene', 'CinematicStage3D'],
    notes: 'Genuine Ara 3D Gen rigged athletic coach character with 17 PBR textures and 12 CMU Mocap clips including Coach: clap and point.',
  },
  {
    id: 'ara-blender-addon-isolated',
    name: 'Ara Studio Blender Add-on (GPL-3.0 Offline Only)',
    repoPath: 'external/olatunde85/3d-gen/blender_addon',
    sourceUrl: 'https://github.com/olatunde85/3d-gen',
    runtimeStrategy: 'offline-only',
    target: 'offline-tooling-only',
    licenceVerification: 'GPL_3_0_OFFLINE_ONLY',
    licenceDetail: 'GPL-3.0 — STRICTLY ISOLATED OFFLINE AUTHORING TOOLING. Never bundled into browser or backend runtime.',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: false,
    maxTrianglesBudget: 0,
    maxDrawCallsBudget: 0,
    intendedScenes: [],
    notes: 'Verified excluded from runtime bundle.',
  },
  {
    id: 'stadium-main-arena',
    name: 'Main Championship Stadium (Innerscene CC0 1.0)',
    repoPath: 'public/models/match/football-stadium.glb',
    sourceUrl: 'https://www.innerscene.com/tools/library/3d-parts/football-stadium-f7b93967',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_CC0',
    licenceDetail: 'CC0 1.0 Universal (Innerscene Corp embedded glTF copyright; duplicate cc0_football_stadium.glb excluded).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 11560540,
    sha256: 'c9c9947356985301f29d56373073ebb4826cb770ee288106523451387d7f99ca',
    triangleCount: 32644,
    worldBoundsMeters: [209.2, 38.47, 169.2],
    maxTrianglesBudget: 40000,
    maxDrawCallsBudget: 30,
    intendedScenes: ['MatchPitch3DScene', 'ClubWorldScene (vip_box)'],
    notes: 'Full 19-node architectural stadium with lower/upper tiers, hospitality boxes, curtain-wall glass, roof trusses, floodlights, tunnel gates, and dugouts.',
  },
  {
    id: 'match-ball-pbr',
    name: 'GTEX PBR Match Football (football_pbr.glb)',
    repoPath: 'public/models/match/football_pbr.glb',
    sourceUrl: 'https://raw.githubusercontent.com/wandemcphill/Global-Talent-Exchange/main/frontend/react-shell/public/models/match/football_pbr.glb',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'OWNER_CONFIRMED_PROJECT_PERMISSION',
    licenceDetail: 'Existing GTEX repository match asset confirmed for GTEX project use by owner (source URL unarchived; not falsely labelled CC0).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 2760372,
    sha256: '423b9f5df5df8f6614de148e086dc06c07eed1fd007006bd85b6f1dd1e246f04',
    triangleCount: 4296,
    worldBoundsMeters: [0.22, 0.22, 0.22],
    maxTrianglesBudget: 5000,
    maxDrawCallsBudget: 2,
    intendedScenes: ['MatchPitch3DScene', 'ClubWorldScene', 'IdentityStudio3DScene'],
    notes: 'Loads inflated ball node (`onlyNodeName: "football_inflated"`) with 3 PBR textures.',
  },
  {
    id: 'match-goal-frame',
    name: 'FIFA Goal Frame (goal_frame.glb)',
    repoPath: 'public/models/match/goal_frame.glb',
    sourceUrl: 'https://3dassets.dev/ (ingested via GTEX repo frontend/react-shell/public/models/match/goal_frame.glb)',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_CC0',
    licenceDetail: 'CC0 1.0 Universal (3DAssets.dev site-wide CC0 1.0 declaration + owner-confirmed repo asset).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 100940,
    sha256: '905b1dbd2b4916b16fbda408e262ada896d3e2d17e30d08a15c278ded832d4be',
    triangleCount: 2080,
    worldBoundsMeters: [7.56, 2.56, 2.1],
    maxTrianglesBudget: 3000,
    maxDrawCallsBudget: 2,
    intendedScenes: ['ClubWorldScene (academy_ground)'],
    notes: 'FIFA-proportioned goal frame mounted on academy training pitch.',
  },
  {
    id: 'match-dugout-shelter',
    name: 'Touchline Dugout Shelter (dugout_shelter.glb)',
    repoPath: 'public/models/match/dugout_shelter.glb',
    sourceUrl: 'https://3dassets.dev/ (ingested via GTEX repo frontend/react-shell/public/models/match/dugout_shelter.glb)',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_CC0',
    licenceDetail: 'CC0 1.0 Universal (3DAssets.dev site-wide CC0 1.0 declaration + owner-confirmed repo asset).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 20256,
    sha256: 'fcede6cf862a434845ededa175877f16e2d9f24533f03456b14b0e8c39655678',
    triangleCount: 372,
    worldBoundsMeters: [4.0, 2.18, 1.87],
    maxTrianglesBudget: 1000,
    maxDrawCallsBudget: 4,
    intendedScenes: ['MatchPitch3DScene'],
    notes: 'Mounted strictly as touchline dugouts (never as VIP Box).',
  },
  {
    id: 'stadium-scoreboard-jumbo',
    name: 'Stadium Jumbotron Scoreboard (cc0_scoreboard.glb)',
    repoPath: 'public/models/presentation/cc0_scoreboard.glb',
    sourceUrl: 'https://3dassets.dev/ (ingested via GTEX repo frontend/react-shell/public/models/presentation/cc0_scoreboard.glb)',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_CC0',
    licenceDetail: 'CC0 1.0 Universal (3DAssets.dev site-wide CC0 1.0 declaration + owner-confirmed repo asset).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 10228,
    sha256: '33db34421cdb70c52f4cf8079242655320a24cd7255e708715b97d1d5c71848a',
    triangleCount: 156,
    worldBoundsMeters: [12.0, 5.2, 1.4],
    maxTrianglesBudget: 1000,
    maxDrawCallsBudget: 4,
    intendedScenes: ['MatchPitch3DScene'],
    notes: 'Mounted at stadium ends under cantilever roof fascia.',
  },
  {
    id: 'trophy-championship-cup',
    name: 'Championship Trophy (Pivot-Centered Existing Asset)',
    repoPath: 'public/models/presentation/cc0_championship_trophy.glb',
    sourceUrl: 'https://raw.githubusercontent.com/wandemcphill/Global-Talent-Exchange/main/frontend/react-shell/public/models/presentation/cc0_championship_trophy.glb',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'OWNER_CONFIRMED_PROJECT_PERMISSION',
    licenceDetail: 'Existing GTEX project asset confirmed by owner (source URL unverified; NOT falsely labelled CC0 despite filename prefix). Valid world-space geometry 0.165m × 0.292m × 0.119m.',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 44456,
    sha256: '81c34ea241b8c670185c6ecd24c75053278f31cedb3109f091494190ae354c2f',
    triangleCount: 518,
    worldBoundsMeters: [0.165, 0.292, 0.119],
    pivotCorrectionMeters: [-0.088, 0, 0.073],
    maxTrianglesBudget: 4000,
    maxDrawCallsBudget: 4,
    intendedScenes: ['ClubWorldScene (trophy_room, executive_office)', 'CinematicStage3D'],
    notes: 'Loaded live via GLTFLoader with Box3 XZ pivot centering and Y grounding.',
  },
  {
    id: 'ceremony-stage-main',
    name: 'GTEX Awards & Trophy Ceremony Stage (cc0_ceremony_stage.glb)',
    repoPath: 'public/models/presentation/cc0_ceremony_stage.glb',
    sourceUrl: 'https://raw.githubusercontent.com/wandemcphill/Global-Talent-Exchange/main/frontend/react-shell/public/models/presentation/cc0_ceremony_stage.glb',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'OWNER_CONFIRMED_PROJECT_PERMISSION',
    licenceDetail: 'Existing GTEX project asset confirmed by owner (source URL unverified; NOT falsely labelled CC0 despite filename prefix).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 430160,
    sha256: 'a1888f20b303a77ef3b50095d7d0aad5b04ffff863d8d8cff8b5ec59ea82d476',
    triangleCount: 6388,
    worldBoundsMeters: [31.21, 12.25, 29.55],
    maxTrianglesBudget: 10000,
    maxDrawCallsBudget: 8,
    intendedScenes: ['ClubWorldScene (trophy_room)', 'CinematicStage3D'],
    notes: 'Real-scale awards stage used in trophy ceremonies and club milestone celebrations.',
  },
  {
    id: 'trophy-plinth-pedestal',
    name: 'Trophy Display Plinth (cc0_trophy_plinth.glb)',
    repoPath: 'public/models/presentation/cc0_trophy_plinth.glb',
    sourceUrl: 'https://3dassets.dev/ (ingested via GTEX repo frontend/react-shell/public/models/presentation/cc0_trophy_plinth.glb)',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_CC0',
    licenceDetail: 'CC0 1.0 Universal (3DAssets.dev site-wide CC0 1.0 declaration + owner-confirmed repo asset).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 4320,
    sha256: '3f8e9118888e7924e7256e262033be905224e080e13ef0444cfc40195c0c7864',
    triangleCount: 48,
    worldBoundsMeters: [0.7, 0.87, 0.7],
    maxTrianglesBudget: 500,
    maxDrawCallsBudget: 4,
    intendedScenes: ['ClubWorldScene (trophy_room)', 'CinematicStage3D'],
    notes: 'Supports pivot-centered Championship Trophy.',
  },
  {
    id: 'royal-penthouse-box-rejected',
    name: 'Defective royal_penthouse_box.glb (Dugout Duplicate — REJECTED)',
    repoPath: 'frontend/react-shell/public/models/showroom/royal_penthouse_box.glb',
    sourceUrl: 'REJECTED — byte-for-byte duplicate of dugout_shelter.glb',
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
    intendedScenes: [],
    notes: 'Never bundled or mounted as VIP Executive Box.',
  },
  {
    id: 'private-jet-sovereign-900x',
    name: 'GTEX Sovereign 900X Executive Jet (sovereign_900x_jet.glb)',
    repoPath: 'public/models/presentation/sovereign_900x_jet.glb',
    sourceUrl: 'https://3dassets.dev/ (ingested via GTEX repo frontend/react-shell/public/assets/showroom/sovereign_900x_jet.glb)',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_CC0',
    licenceDetail: 'CC0 1.0 Universal (3DAssets.dev site-wide CC0 1.0 declaration + owner-confirmed repo asset); paid Phase 9 jet ($150-$400) strictly excluded.',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 488372,
    sha256: '4d8a66058c90958bf96f87013f5f8ed5129c03e730dcef9b83f073b89e460c9b',
    triangleCount: 10128,
    animationClipsCount: 1,
    worldBoundsMeters: [14.67, 4.65, 15.85],
    maxTrianglesBudget: 28000,
    maxDrawCallsBudget: 20,
    intendedScenes: ['ClubWorldScene (private_jet)'],
    notes: 'Bundled real exterior executive jet paired with Poly Haven CC0 VIP tarmac lounge & GTEX fleet hangar.',
  },
  {
    id: 'academy-training-corner',
    name: 'Academy Training Corner Prop Set (cc0_training_corner.glb)',
    repoPath: 'public/models/presentation/cc0_training_corner.glb',
    sourceUrl: 'https://raw.githubusercontent.com/wandemcphill/Global-Talent-Exchange/main/frontend/react-shell/public/models/presentation/cc0_training_corner.glb',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'OWNER_CONFIRMED_PROJECT_PERMISSION',
    licenceDetail: 'Existing GTEX project asset confirmed by owner (source URL unarchived; not falsely labelled CC0 despite filename prefix).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 270100,
    sha256: '4160daf3ebff2464f4f60fb57785ae8059f1d44031aec7450ab0f6628488f9b7',
    triangleCount: 5876,
    maxTrianglesBudget: 8000,
    maxDrawCallsBudget: 8,
    intendedScenes: ['ClubWorldScene (academy_ground)'],
    notes: 'Mounted on Academy Training Ground alongside goal_frame.glb and Mixamo youth prospects.',
  },
  {
    id: 'fleet-executive-suv',
    name: 'GTEX Executive SUV (executive_suv.glb)',
    repoPath: 'public/models/presentation/executive_suv.glb',
    sourceUrl: 'https://raw.githubusercontent.com/wandemcphill/Global-Talent-Exchange/main/frontend/react-shell/public/assets/showroom/executive_suv.glb',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'GTEX_PROPRIETARY_INTERNAL',
    licenceDetail: 'GTEX Proprietary / Internal showroom vehicle asset (All Rights Reserved).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 366076,
    sha256: '790f4b97e3721c5b016b8a42bd48dff13362e98a76933f5067f807a0fdc0456a',
    triangleCount: 9834,
    animationClipsCount: 1,
    maxTrianglesBudget: 12000,
    maxDrawCallsBudget: 8,
    intendedScenes: ['ClubWorldScene (stadium_campus, private_jet)'],
    notes: 'Executive arrival fleet vehicle parked outside Club HQ & tarmac.',
  },
  {
    id: 'fleet-veloce-hypercar',
    name: 'GTEX Veloce GT9 Hypercar (veloce_gt9_hypercar.glb)',
    repoPath: 'public/models/presentation/veloce_gt9_hypercar.glb',
    sourceUrl: 'https://raw.githubusercontent.com/wandemcphill/Global-Talent-Exchange/main/frontend/react-shell/public/assets/showroom/veloce_gt9_hypercar.glb',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'GTEX_PROPRIETARY_INTERNAL',
    licenceDetail: 'GTEX Proprietary / Internal showroom vehicle asset (All Rights Reserved).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 378992,
    sha256: '0c89b0fa3d311cc7bb85160f5196ec23e11e66905e838bb59a8acc0fd1b69e85',
    triangleCount: 10042,
    animationClipsCount: 1,
    maxTrianglesBudget: 12000,
    maxDrawCallsBudget: 8,
    intendedScenes: ['ClubWorldScene (stadium_campus, private_jet)'],
    notes: 'Owner hypercar parked at Club HQ & tarmac.',
  },
  {
    id: 'campus-stadium-main',
    name: 'GTEX Campus Architectural Pack (17 Bundled Building GLBs)',
    repoPath: 'public/models/campus/stadium_main.glb',
    sourceUrl: 'https://raw.githubusercontent.com/wandemcphill/Global-Talent-Exchange/main/frontend/react-shell/public/models/campus/',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'GTEX_PROPRIETARY_INTERNAL',
    licenceDetail: 'GTEX Proprietary / Internal Copyright (All Rights Reserved) — NOT MIT.',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 191956,
    sha256: '9e8960cacd2ece67d536129f11d2e52aebdf0311f97baebf4825ac3a020de927',
    triangleCount: 3328,
    worldBoundsMeters: [56.8, 20.6, 46.8],
    maxTrianglesBudget: 30000,
    maxDrawCallsBudget: 35,
    intendedScenes: ['ClubWorldScene (stadium_campus, academy_ground, private_jet)'],
    notes: 'Includes stadium_main, club_hq, elite_academy_complex, academy_complex, high_performance_centre, recovery_hydro_hub, vip_hospitality, executive_fleet_terminal, training_pitch, floodlight_tower, campus_tree_cluster, construction_crane_site.',
  },
  {
    id: 'polyhaven-furniture-armchair',
    name: 'Poly Haven Executive Armchair (modern_arm_chair_01.glb)',
    repoPath: 'public/models/furniture/modern_arm_chair_01.glb',
    sourceUrl: 'https://polyhaven.com/a/modern_arm_chair_01',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_CC0',
    licenceDetail: 'CC0 1.0 Universal (Poly Haven official license https://polyhaven.com/license; 1K PBR albedo/normal/ARM textures embedded).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 2696320,
    sha256: '90c1ee1132bcdfe9d868a46f155c988dca2f1ec726d49f5cb2f4a94853617823',
    triangleCount: 8916,
    worldBoundsMeters: [0.82, 0.88, 0.8],
    maxTrianglesBudget: 12000,
    maxDrawCallsBudget: 4,
    intendedScenes: ['ClubWorldScene (executive_office, boardroom)', 'StaffShowcase3DScene'],
    notes: 'Photorealistic PBR office/boardroom armchair replacing miniature Kenney placeholders.',
  },
  {
    id: 'polyhaven-furniture-lounge-chair',
    name: 'Poly Haven VIP Lounge Chair (mid_century_lounge_chair.glb)',
    repoPath: 'public/models/furniture/mid_century_lounge_chair.glb',
    sourceUrl: 'https://polyhaven.com/a/mid_century_lounge_chair',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_CC0',
    licenceDetail: 'CC0 1.0 Universal (Poly Haven official license https://polyhaven.com/license).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 2086100,
    sha256: '349e2b3a62b778c1fde13529fb8549ad077e9bc1ae6062efdf1c895057cc4d14',
    triangleCount: 6148,
    worldBoundsMeters: [0.78, 0.84, 0.82],
    maxTrianglesBudget: 10000,
    maxDrawCallsBudget: 4,
    intendedScenes: ['ClubWorldScene (vip_box, private_jet)'],
    notes: 'VIP Hospitality Box tiered seating & tarmac reception lounge.',
  },
  {
    id: 'polyhaven-furniture-sofa',
    name: 'Poly Haven VIP Hospitality Sofa (Sofa_01.glb)',
    repoPath: 'public/models/furniture/Sofa_01.glb',
    sourceUrl: 'https://polyhaven.com/a/Sofa_01',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_CC0',
    licenceDetail: 'CC0 1.0 Universal (Poly Haven official license https://polyhaven.com/license).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 517084,
    sha256: '75d63c49617b2cc65d7bd9921dae46331af3ebb7feb4aa8d7160e4d6a43ec0cb',
    triangleCount: 4101,
    worldBoundsMeters: [2.2, 0.86, 0.96],
    maxTrianglesBudget: 8000,
    maxDrawCallsBudget: 4,
    intendedScenes: ['ClubWorldScene (vip_box, private_jet)'],
    notes: 'Luxury VIP box lounge seating.',
  },
  {
    id: 'polyhaven-furniture-coffee-table',
    name: 'Poly Haven Executive Coffee Table (modern_coffee_table_01.glb)',
    repoPath: 'public/models/furniture/modern_coffee_table_01.glb',
    sourceUrl: 'https://polyhaven.com/a/modern_coffee_table_01',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_CC0',
    licenceDetail: 'CC0 1.0 Universal (Poly Haven official license https://polyhaven.com/license).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 1330404,
    sha256: '2e0f8071ab180408a90197008185289dfd5ac23024c481520161301ea40b5826',
    triangleCount: 4504,
    worldBoundsMeters: [1.3, 0.45, 0.7],
    maxTrianglesBudget: 8000,
    maxDrawCallsBudget: 4,
    intendedScenes: ['ClubWorldScene (executive_office, vip_box, private_jet)'],
    notes: 'PBR hospitality & executive suite table.',
  },
  {
    id: 'polyhaven-furniture-cabinet',
    name: 'Poly Haven Executive Credenza (modern_wooden_cabinet.glb)',
    repoPath: 'public/models/furniture/modern_wooden_cabinet.glb',
    sourceUrl: 'https://polyhaven.com/a/modern_wooden_cabinet',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_CC0',
    licenceDetail: 'CC0 1.0 Universal (Poly Haven official license https://polyhaven.com/license).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 2850968,
    sha256: 'fbd5a47366add50a02292787c0d659907eb7b48d936765b67f210b13b8eff9ce',
    triangleCount: 24976,
    worldBoundsMeters: [1.8, 0.85, 0.55],
    maxTrianglesBudget: 30000,
    maxDrawCallsBudget: 6,
    intendedScenes: ['ClubWorldScene (executive_office, boardroom, trophy_room)'],
    notes: 'Walnut architectural credenza for executive suites.',
  },
  {
    id: 'polyhaven-furniture-plant',
    name: 'Poly Haven Architectural Plant (potted_plant_04.glb)',
    repoPath: 'public/models/furniture/potted_plant_04.glb',
    sourceUrl: 'https://polyhaven.com/a/potted_plant_04',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_CC0',
    licenceDetail: 'CC0 1.0 Universal (Poly Haven official license https://polyhaven.com/license).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 2119936,
    sha256: 'b414d18ee5fc7eb4272927cd3fc5e7969be474acc0cf2b0fd4b1917317db10df',
    triangleCount: 8929,
    worldBoundsMeters: [0.55, 0.95, 0.55],
    maxTrianglesBudget: 12000,
    maxDrawCallsBudget: 4,
    intendedScenes: ['ClubWorldScene', 'StaffShowcase3DScene'],
    notes: 'Optimized 8.9k-tri foliage replacing heavy 176k-tri potted_plant_01.',
  },
  {
    id: 'polyhaven-furniture-lamp',
    name: 'Poly Haven Suite Ceiling Fixture (modern_ceiling_lamp_01.glb)',
    repoPath: 'public/models/furniture/modern_ceiling_lamp_01.glb',
    sourceUrl: 'https://polyhaven.com/a/modern_ceiling_lamp_01',
    runtimeStrategy: 'bundled-glb',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_CC0',
    licenceDetail: 'CC0 1.0 Universal (Poly Haven official license https://polyhaven.com/license).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 433740,
    sha256: '76134dbc3d8937ac000c643c603187e780d7497d63f983b3b42b08e5f978d54c',
    triangleCount: 5602,
    worldBoundsMeters: [0.85, 0.42, 0.85],
    maxTrianglesBudget: 8000,
    maxDrawCallsBudget: 4,
    intendedScenes: ['ClubWorldScene (executive_office, boardroom, vip_box, trophy_room, dressing_room)'],
    notes: 'Architectural PBR ceiling light fixture.',
  },
  {
    id: 'polyhaven-hdri-stadium',
    name: 'Poly Haven Stadium Environment HDRI (stadium_01_1k.hdr)',
    repoPath: 'public/textures/env/stadium_01_1k.hdr',
    sourceUrl: 'https://polyhaven.com/a/stadium_01',
    runtimeStrategy: 'bundled-hdr',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_CC0',
    licenceDetail: 'CC0 1.0 Universal (Poly Haven official license https://polyhaven.com/license).',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    fileSizeBytes: 1527374,
    sha256: '90b8f5e52e77a6e0f9216293e78c5f88d7e988ab10eddf16fd922304aba0e864',
    maxTrianglesBudget: 0,
    maxDrawCallsBudget: 0,
    intendedScenes: ['MatchPitch3DScene', 'ClubWorldScene'],
    notes: 'CC0 stadium IBL environment map bundled locally.',
  },
  {
    id: 'phosphor-icons-woff2',
    name: 'Phosphor Icons WOFF2 Font (@phosphor-icons/web)',
    repoPath: 'public/fonts/Phosphor.woff2',
    sourceUrl: 'https://github.com/phosphor-icons/web',
    runtimeStrategy: 'woff2-font',
    target: 'react-webgl',
    licenceVerification: 'INDEPENDENTLY_VERIFIED_MIT',
    licenceDetail: 'MIT License — pure WOFF2 icon font, zero SVG.',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    maxTrianglesBudget: 0,
    maxDrawCallsBudget: 0,
    intendedScenes: ['All UI Workspaces'],
    notes: 'Replaces lucide-react across all browser UI surfaces.',
  },
  {
    id: 'canvas-2d-tactical-and-charts',
    name: 'GTEX Canvas2D Pitch & Market Chart Engine',
    repoPath: 'src/components/match/Pitch2DCanvas.tsx',
    sourceUrl: 'internal://src/components/match/Pitch2DCanvas.tsx',
    runtimeStrategy: 'canvas-2d',
    target: 'react-webgl',
    licenceVerification: 'GTEX_PROPRIETARY_INTERNAL',
    licenceDetail: 'GTEX Proprietary / Internal Copyright — zero SVG charts & tactical pitch.',
    ownerConfirmedForGtex: true,
    commercialUseAllowed: true,
    bundleInBrowserWebGL: true,
    maxTrianglesBudget: 0,
    maxDrawCallsBudget: 0,
    intendedScenes: ['MatchdayWorkspace', 'HubEcosystemWorkspace'],
    notes: 'Replaces recharts and inline SVG match overlays.',
  },
];

/**
 * Validates the asset manifest at build/test time and runtime startup.
 * Enforces:
 * - No rejected/GPL/Unity-only asset marked bundleInBrowserWebGL
 * - Every required bundled-glb asset has repoPath under public/models/, valid sha256, and positive file size
 * - Mixamo animation library strictly specifies 65 clips
 * - All 4 Ara 3D Gen staff archetypes registered and bundled
 */
export function validateAssetManifest(
  entries: readonly GtexAssetEntry[] = GTEX_ASSET_MANIFEST,
): AssetValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const seenIds = new Set<string>();
  let approvedForWebGL = 0;
  let bundledGlbCount = 0;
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

    if (!entry.sourceUrl || entry.sourceUrl.trim().length < 6) {
      errors.push(`Asset ${entry.id} is missing sourceUrl provenance.`);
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
      if (entry.runtimeStrategy === 'bundled-glb') {
        bundledGlbCount += 1;
        if (!entry.repoPath.startsWith('public/models/')) {
          errors.push(`Bundled GLB ${entry.id} must live under public/models/ (got ${entry.repoPath}).`);
        }
        if (!entry.sha256 || !/^[a-f0-9]{64}$/.test(entry.sha256)) {
          errors.push(`Bundled GLB ${entry.id} must have a full 64-char hex SHA-256 checksum.`);
        }
        if (!entry.fileSizeBytes || entry.fileSizeBytes <= 0) {
          errors.push(`Bundled GLB ${entry.id} is missing verified fileSizeBytes.`);
        }
      }
      if (entry.worldBoundsMeters) {
        const [w, h, d] = entry.worldBoundsMeters;
        if (w <= 0 || h <= 0 || d <= 0) {
          errors.push(`Asset ${entry.id} has non-positive world bounds: [${w}, ${h}, ${d}].`);
        }
      }
    }

    if (entry.id === 'footballer-mixamo-clips-65' && entry.animationClipsCount !== 65) {
      errors.push(`Mixamo animation library must have strictly 65 clips (got ${entry.animationClipsCount}).`);
    }

    if (entry.id === 'trophy-championship-cup' && !entry.pivotCorrectionMeters) {
      warnings.push('Championship trophy is missing pivotCorrectionMeters centering offset.');
    }
  }

  for (const requiredId of [
    'footballer-mixamo-rig',
    'footballer-mixamo-clips-65',
    'ara-staff-executive-male',
    'ara-staff-executive-female',
    'ara-staff-medical-director',
    'ara-staff-coach-scout',
    'stadium-main-arena',
    'match-ball-pbr',
    'trophy-championship-cup',
  ]) {
    const found = entries.find((e) => e.id === requiredId);
    if (!found || found.runtimeStrategy !== 'bundled-glb') {
      errors.push(`Required Stage A asset ${requiredId} must be registered as bundled-glb.`);
    }
  }

  return {
    totalRegistered: entries.length,
    approvedForWebGL,
    bundledGlbCount,
    rejectedOrExcluded,
    offlineIsolated,
    errors,
    warnings,
    passed: errors.length === 0,
  };
}
