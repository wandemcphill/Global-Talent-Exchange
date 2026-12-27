import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  attachBlenderDepartmentRoom,
  type BlenderRoomAttachment,
  buildDepartmentInterior,
  type DepartmentScreenHandle,
  updateDepartmentActors,
  updateDepartmentScreens,
} from "./operationsRoomInteriors";
import { LivingFacilityRoomScene } from "@/lib/3d/scenes/LivingFacilityRoomScene";
import { GtexSceneRegistry, QUALITY_PROFILES } from "@/lib/3d/GtexSceneRegistry";
import { stepOperationsQuality } from "@/lib/3d/operationsAdaptiveQuality";
import {
  Building2,
  Compass,
  Sun,
  Moon,
  Layers,
  Box,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Sparkles,
  Users,
  Briefcase,
  Sprout,
  HeartPulse,
  Coins,
  Send,
  ArrowUpRight,
  ShieldAlert,
  Hammer,
  Award,
  Activity,
  History,
  Sliders,
  AlertTriangle,
} from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { fmt } from "@/lib/owner";
import { publicUrl } from "@/lib/publicPath";
import {
  clubBriefingResolveDilemmaEndpoint,
  clubExecuteOperationalDecisionEndpoint,
  clubMedicalRecoveryProtocolEndpoint,
  clubOperationsHubEndpoint,
  clubLivingWorldTimelineEndpoint,
  clubCreateDirectiveEndpoint,
  clubResolveEventEndpoint,
  clubStaffMarketDismissEndpoint,
  type ClubOperationsHubPayload,
  type OperationalRecommendation,
  type OperationsHubDestination,
  type LivingWorldEvent,
  type LivingWorldDirective,
  type LivingWorldRelationship,
  type LivingWorldTimelineItem,
  type LivingWorldTimelineResponse,
} from "@/lib/ownerBriefing";

function detectWebGLAvailable(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2") ||
      canvas.getContext("webgl") ||
      canvas.getContext("experimental-webgl");
    return Boolean(gl);
  } catch {
    return false;
  }
}

function disposeObjectResources(root: THREE.Object3D): void {
  const disposedMaterials = new Set<THREE.Material>();
  const disposedTextures = new Set<THREE.Texture>();
  root.traverse((object) => {
    const renderable = object as THREE.Mesh;
    if (renderable.geometry && typeof renderable.geometry.dispose === "function") {
      renderable.geometry.dispose();
    }
    const materialValue = renderable.material;
    const materials = Array.isArray(materialValue)
      ? materialValue
      : materialValue
        ? [materialValue]
        : [];
    materials.forEach((material) => {
      if (disposedMaterials.has(material)) return;
      disposedMaterials.add(material);
      Object.values(material as unknown as Record<string, unknown>).forEach((value) => {
        if (
          value &&
          typeof value === "object" &&
          "isTexture" in value &&
          Boolean((value as THREE.Texture & { isTexture?: boolean }).isTexture)
        ) {
          const texture = value as THREE.Texture;
          if (!disposedTextures.has(texture)) {
            disposedTextures.add(texture);
            texture.dispose();
          }
        }
      });
      material.dispose();
    });
  });
}

const DESTINATION_ICONS: Record<string, React.ReactNode> = {
  executive_office: <Building2 size={15} />,
  managers_office: <Users size={15} />,
  general_managers_office: <Briefcase size={15} />,
  academy_department: <Sprout size={15} />,
  medical_department: <HeartPulse size={15} />,
  finance_commercial_office: <Coins size={15} />,
};

const DIRECTIVE_DEPARTMENT_BY_DESTINATION: Record<string, string> = {
  managers_office: "manager",
  medical_department: "medical",
  academy_department: "academy",
  finance_commercial_office: "finance",
  // The General Manager owns cross-department execution and campus operations,
  // not the Chief Scout's recruitment-only directive queue.
  general_managers_office: "executive",
  executive_office: "executive",
};

const DIRECTIVE_OBJECTIVES_BY_DEPARTMENT: Record<string, Array<{ key: string; label: string }>> = {
  manager: [
    { key: "change_team_mentality", label: "Change team mentality" },
    { key: "change_formation", label: "Change team formation" },
    { key: "improve_squad_morale", label: "Improve squad morale" },
    { key: "complete_competitive_fixture", label: "Complete a competitive fixture" },
    { key: "upgrade_training_facility", label: "Upgrade the training facility" },
  ],
  medical: [
    { key: "reduce_injury_burden", label: "Reduce squad injury burden" },
    { key: "clear_injured_player", label: "Clear an injured player for training" },
    { key: "activate_recovery_protocol", label: "Activate the light-recovery protocol" },
    { key: "upgrade_medical_facility", label: "Upgrade the medical facility" },
    { key: "improve_squad_conditioning", label: "Improve squad conditioning" },
    { key: "reduce_squad_fatigue", label: "Reduce squad workload fatigue" },
  ],
  academy: [
    { key: "induct_youth_prospects", label: "Induct youth prospects" },
    { key: "promote_academy_prospect", label: "Promote an academy prospect" },
    { key: "extend_youth_contracts", label: "Extend youth contracts" },
    { key: "develop_regen_ratings", label: "Develop academy player ratings" },
    { key: "upgrade_academy_facility", label: "Upgrade the academy facility" },
  ],
  finance: [
    { key: "increase_treasury_balance", label: "Increase the club treasury balance" },
    { key: "complete_sponsor_review", label: "Review existing sponsorship contracts" },
    {
      key: "upgrade_revenue_infrastructure",
      label: "Upgrade commercial or stadium infrastructure",
    },
  ],
  scouting: [
    { key: "expand_scouting_watchlist", label: "Expand the scouting watchlist" },
    { key: "recruit_squad_player", label: "Recruit a player into the squad" },
  ],
  executive: [
    { key: "advance_campus_project", label: "Start or advance a campus project" },
    { key: "increase_club_prestige", label: "Increase club prestige" },
    { key: "appoint_executive_staff", label: "Appoint an executive staff member" },
    { key: "execute_operational_decision", label: "Execute an operational decision" },
  ],
};

const MAX_GLB_RETRIES = 2;
const PROCEDURAL_ROOM_ONLY = /stadium_main\.glb|vip_skybox_concourse\.glb|vip_hospitality\.glb/;

function MatchdayDecisionCard({
  decision,
}: {
  decision?: OperationsHubDestination["matchday_decision"];
}) {
  const declined = decision?.declined_players?.length
    ? decision.declined_players
    : decision?.declined_player_ids || [];
  const line = (value?: string | null) => (value && value.trim() ? value : "DATA UNAVAILABLE");
  return (
    <div
      data-testid="matchday-decision-panel"
      className="rounded-xl border border-white/10 bg-black/40 p-3 space-y-1"
    >
      <p className="text-[10px] font-black uppercase tracking-wider text-sky-300">
        Matchday decision
      </p>
      <p className="text-xs text-slate-200" data-testid="matchday-declined-players">
        Declined: {declined.length ? declined.join(", ") : "DATA UNAVAILABLE"}
      </p>
      <p className="text-xs text-slate-300">Reason: {line(decision?.verdict_reason)}</p>
      <p className="text-xs text-slate-300">Score: {line(decision?.score)}</p>
      <p className="text-xs text-slate-300" data-testid="matchday-manager-name">
        Match manager: {line(decision?.match_manager_name || decision?.manager_name)}
      </p>
    </div>
  );
}

const OVERVIEW_CAMERA_POS: [number, number, number] = [0, 34, 42];
const OVERVIEW_CAMERA_TARGET: [number, number, number] = [0, 1.5, 0];

interface OperationsPerfTelemetry {
  fps: number;
  frameMs: number;
  tier: string;
  pixelRatio: number;
  contextLossCount: number;
  shadowsEnabled: boolean;
  rendering: boolean;
}

export function ClubOperationsCentre3D({
  clubId,
  selectedDestinationKey,
  onSelectDestinationKey,
  onHubUpdated,
  previewHub,
}: {
  clubId: string;
  selectedDestinationKey?: string;
  onSelectDestinationKey?: (key: string) => void;
  onHubUpdated?: () => void;
  previewHub?: ClubOperationsHubPayload | null;
}) {
  const queryClient = useQueryClient();
  const [internalDestKey, setInternalDestKey] = useState<string>("executive_office");
  const activeDestKey = selectedDestinationKey || internalDestKey;
  const setActiveDestKey = (key: string) => {
    setInternalDestKey(key);
    onSelectDestinationKey?.(key);
  };

  const [cameraMode, setCameraMode] = useState<"room" | "overview">("room");
  const [activeHotspotId, setActiveHotspotId] = useState<string | null>(null);
  const [lightingMode, setLightingMode] = useState<"day" | "night">("day");
  const [exploreRoomSceneId, setExploreRoomSceneId] = useState<string | null>(null);
  const [renderMode, setRenderMode] = useState<"3d" | "2d">(() =>
    detectWebGLAvailable() ? "3d" : "2d",
  );
  const [webglStatus, setWebglStatus] = useState<
    "initializing" | "ready" | "context_lost" | "fallback"
  >("initializing");
  const [loadedGlbCount, setLoadedGlbCount] = useState<number>(0);
  const [proceduralRoomCount, setProceduralRoomCount] = useState<number>(0);
  const [departmentRoomsReady, setDepartmentRoomsReady] = useState<number>(0);
  const [requiredGlbCount, setRequiredGlbCount] = useState<number>(0);
  const [failedGlbModels, setFailedGlbModels] = useState<string[]>([]);
  const [glbRetryCount, setGlbRetryCount] = useState<number>(0);
  const [perfTelemetry, setPerfTelemetry] = useState<OperationsPerfTelemetry | null>(null);
  const retryFailedGlbsRef = useRef<() => void>(() => {});
  const activeQualityProfile = useMemo(() => GtexSceneRegistry.detectDeviceQuality(), []);

  // Interactive department action states
  const [busyDecisionId, setBusyDecisionId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [winBonusAmount, setWinBonusAmount] = useState<number>(450);
  const [staffMessageText, setStaffMessageText] = useState<string>("");
  const [sendingChat, setSendingChat] = useState<boolean>(false);

  // Phase 2.4 Living World state
  const [showTimelineDrawer, setShowTimelineDrawer] = useState<boolean>(false);
  const [timelineCategoryFilter, setTimelineCategoryFilter] = useState<string>("all");
  const [timelineSeverityFilter, setTimelineSeverityFilter] = useState<string>("all");
  const [timelineStatusFilter, setTimelineStatusFilter] = useState<string>("all");
  const [timelineLimit] = useState<number>(8);
  const [timelineOffset, setTimelineOffset] = useState<number>(0);
  const [showDirectiveModal, setShowDirectiveModal] = useState<boolean>(false);
  const [directiveTitle, setDirectiveTitle] = useState<string>("");
  const [directiveInstruction, setDirectiveInstruction] = useState<string>("");
  const [directiveObjectiveKey, setDirectiveObjectiveKey] = useState<string>("");
  const [directiveDeadline, setDirectiveDeadline] = useState<number>(7);
  const [busyEventId, setBusyEventId] = useState<string | null>(null);

  const {
    data: timelineResponse,
    isLoading: isTimelineLoading,
    isFetching: isTimelineFetching,
    isError: isTimelineError,
    error: timelineErrorObj,
    refetch: refetchTimeline,
  } = useQuery<LivingWorldTimelineResponse | null>({
    queryKey: [
      "club-living-world-timeline",
      clubId,
      timelineCategoryFilter,
      timelineSeverityFilter,
      timelineStatusFilter,
      timelineLimit,
      timelineOffset,
    ],
    queryFn: async () => {
      if (!clubId) return null;
      const params: Record<string, string | number> = {
        limit: timelineLimit,
        offset: timelineOffset,
      };
      if (timelineCategoryFilter !== "all") params.category = timelineCategoryFilter;
      if (timelineSeverityFilter !== "all") params.severity = timelineSeverityFilter;
      if (timelineStatusFilter !== "all") params.status = timelineStatusFilter;
      const { data } = await api.get(clubLivingWorldTimelineEndpoint(clubId), { params });
      return data as LivingWorldTimelineResponse;
    },
    enabled: Boolean(clubId) && showTimelineDrawer,
  });

  const {
    data: fetchedHub,
    isLoading,
    isError: isHubError,
    error: hubError,
    refetch,
  } = useQuery<ClubOperationsHubPayload | null>({
    queryKey: ["club-operations-hub", clubId],
    queryFn: async () => {
      if (!clubId) return null;
      const { data } = await api.get(clubOperationsHubEndpoint(clubId));
      return data as ClubOperationsHubPayload;
    },
    enabled: Boolean(clubId) && previewHub == null,
  });
  const hub = previewHub ?? fetchedHub;

  const destinations = useMemo(() => hub?.destinations || [], [hub?.destinations]);
  const sceneConfigurationKey = useMemo(
    () =>
      destinations
        .map((destination) =>
          [
            destination.destination_key,
            destination.glb_model,
            destination.position_3d.join(","),
            destination.accent_color,
            destination.label,
            destination.subtitle,
            (destination.hotspots || [])
              .map((hotspot) =>
                [hotspot.id, hotspot.action, hotspot.label, hotspot.offset.join(",")].join("~"),
              )
              .join(";"),
          ].join("|"),
        )
        .join("||"),
    [destinations],
  );
  const destinationsRef = useRef<OperationsHubDestination[]>(destinations);
  destinationsRef.current = destinations;
  const activeDestination: OperationsHubDestination | undefined = useMemo(
    () => destinations.find((d) => d.destination_key === activeDestKey) || destinations[0],
    [destinations, activeDestKey],
  );
  const requestedHotspotRef = useRef<{ destKey: string; hotspotId: string } | null>(null);
  const [focusedStationAction, setFocusedStationAction] = useState<string | null>(null);

  const isDisabledTarget = (el: HTMLElement | null): boolean =>
    Boolean(el && "disabled" in el && (el as HTMLButtonElement | HTMLInputElement).disabled);

  const focusHotspotAction = (action: string, destinationKey: string, hotspotId: string) => {
    requestedHotspotRef.current = { destKey: destinationKey, hotspotId };
    setCameraMode("room");
    setActiveDestKey(destinationKey);
    setActiveHotspotId(hotspotId);
    setFocusedStationAction(action || null);

    if (action === "inspect_timeline") {
      setShowTimelineDrawer(true);
      window.requestAnimationFrame(() => {
        const drawer = document.querySelector<HTMLElement>(
          '[data-testid="living-world-timeline-drawer"]',
        );
        drawer?.focus?.({ preventScroll: true });
      });
      return;
    }

    const selectors: Record<string, string[]> = {
      inspect_briefing: [
        '[data-testid="executive-briefing-summary"]',
        '[data-testid="room-panel-executive-office"]',
      ],
      inspect_decisions: [
        '[data-testid="executive-pending-decisions"]',
        '[data-testid="room-panel-executive-office"]',
      ],
      set_mentality: [
        '[data-testid="set-mentality-balanced"]',
        '[data-testid="manager-tactical-panel"]',
      ],
      pledge_win_bonus: [
        '[data-testid="room-pledge-win-bonus-btn"]',
        '[data-testid="manager-matchday-prep"]',
      ],
      configure_delegation: [
        '[data-testid="set-delegation-balanced"]',
        '[data-testid="gm-delegation-panel"]',
      ],
      inspect_campus: [
        '[data-testid="campus-construction-projects"]',
        '[data-testid="room-panel-general-managers-office"]',
      ],
      commission_intake: ['[data-testid="commission-academy-intake-btn"]'],
      manage_regens: [
        '[data-testid="academy-regen-pipeline"]',
        '[data-testid="room-panel-academy-department"]',
      ],
      run_conditioning: [
        '[data-testid="run-medical-recovery-protocol-btn"]',
        '[data-testid="medical-rehabilitation-ward"]',
      ],
      inspect_workloads: [
        '[data-testid="medical-workload-watchlist"]',
        '[data-testid="room-panel-medical-department"]',
      ],
      inspect_ledger: [
        '[data-testid="finance-ledger-stream"]',
        '[data-testid="room-panel-finance-commercial-office"]',
      ],
      sign_sponsor: ['[data-testid^="sign-sponsor-"]', '[data-testid="finance-sponsor-offers"]'],
      inspect_matchday_econ: [
        '[data-testid="finance-matchday-economics"]',
        '[data-testid="room-panel-finance-commercial-office"]',
      ],
    };
    const targets = action.startsWith("chat_")
      ? [
          '[data-testid="department-staff-chat-input"]',
          '[data-testid="vacant-staff-channel-notice"]',
        ]
      : selectors[action] || [];
    const panelSelector = `[data-testid="department-inspector-${destinationKey}"]`;

    window.requestAnimationFrame(() => {
      let firstMatch: HTMLElement | null = null;
      let enabledTarget: HTMLElement | null = null;
      for (const selector of targets) {
        const candidate = document.querySelector<HTMLElement>(selector);
        if (!candidate) continue;
        if (!firstMatch) firstMatch = candidate;
        if (!isDisabledTarget(candidate)) {
          enabledTarget = candidate;
          break;
        }
      }
      const focusNode =
        enabledTarget || firstMatch || document.querySelector<HTMLElement>(panelSelector);
      focusNode?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      focusNode?.focus?.({ preventScroll: true });
    });
  };

  const focusHotspotActionRef = useRef(focusHotspotAction);
  focusHotspotActionRef.current = focusHotspotAction;

  const activeDirectiveDepartment =
    DIRECTIVE_DEPARTMENT_BY_DESTINATION[activeDestination?.destination_key || ""] || "executive";
  const directiveObjectiveOptions =
    DIRECTIVE_OBJECTIVES_BY_DEPARTMENT[activeDirectiveDepartment] || [];

  // Sync hotspot when switching destination without clobbering explicit station selection
  useEffect(() => {
    const destKey = activeDestination?.destination_key;
    const requested = requestedHotspotRef.current;
    if (requested && requested.destKey === destKey) {
      requestedHotspotRef.current = null;
      setActiveHotspotId(requested.hotspotId);
    } else if (activeDestination?.hotspots?.length) {
      setActiveHotspotId(activeDestination.hotspots[0].id);
      setFocusedStationAction(null);
    } else {
      setActiveHotspotId(null);
      setFocusedStationAction(null);
    }
    setDirectiveObjectiveKey("");
  }, [activeDestination?.destination_key]);

  // Three.js refs
  const mountRef = useRef<HTMLDivElement | null>(null);
  const cameraGoalPosRef = useRef<THREE.Vector3>(new THREE.Vector3(...OVERVIEW_CAMERA_POS));
  const cameraGoalTargetRef = useRef<THREE.Vector3>(new THREE.Vector3(...OVERVIEW_CAMERA_TARGET));
  const isTransitioningRef = useRef<boolean>(true);
  const roomGroupsRef = useRef<Map<string, THREE.Group>>(new Map());
  const roomScreensRef = useRef<DepartmentScreenHandle[]>([]);
  const roomActorsRef = useRef<THREE.Group[]>([]);
  const hubRef = useRef<ClubOperationsHubPayload | null | undefined>(hub);
  hubRef.current = hub;
  const lightingObjectsRef = useRef<{
    scene: THREE.Scene;
    hemisphere: THREE.HemisphereLight;
    sun: THREE.DirectionalLight;
  } | null>(null);
  const activeDestRef = useRef<string>(activeDestKey);
  activeDestRef.current = activeDestKey;
  const lightingRef = useRef<"day" | "night">(lightingMode);
  lightingRef.current = lightingMode;

  const activeHotspotForCamera = useMemo(
    () => activeDestination?.hotspots.find((h) => h.id === activeHotspotId) || null,
    [activeDestination, activeHotspotId],
  );

  // Update camera target whenever activeDestination, activeHotspot, or cameraMode changes
  useEffect(() => {
    if (cameraMode === "overview" || !activeDestination) {
      cameraGoalPosRef.current.set(...OVERVIEW_CAMERA_POS);
      cameraGoalTargetRef.current.set(...OVERVIEW_CAMERA_TARGET);
      isTransitioningRef.current = true;
      return;
    }
    const [cx, cy, cz] = activeDestination.camera_position;
    const [tx, ty, tz] = activeDestination.camera_target;
    const [ox, oy, oz] = activeHotspotForCamera?.offset || [0, 0, 0];
    cameraGoalPosRef.current.set(cx + ox * 0.45, cy, cz + oz * 0.45);
    cameraGoalTargetRef.current.set(tx + ox * 0.65, ty + oy * 0.2, tz + oz * 0.65);
    isTransitioningRef.current = true;
  }, [activeDestination, activeHotspotForCamera, cameraMode]);

  // Build and manage the Three.js 3D Club Operations Headquarters scene
  useEffect(() => {
    if (renderMode !== "3d") {
      setWebglStatus("fallback");
      return;
    }
    const container = mountRef.current;
    const sceneDestinations = destinationsRef.current;
    if (!container || sceneDestinations.length === 0) return;

    setLoadedGlbCount(0);
    setFailedGlbModels([]);
    setGlbRetryCount(0);
    setPerfTelemetry(null);
    setWebglStatus("initializing");

    const isCompactViewport =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(max-width: 768px)").matches
        : window.innerWidth <= 768;
    const qualityTier =
      isCompactViewport && activeQualityProfile.tier === "ultra"
        ? "high"
        : activeQualityProfile.tier;
    const qualityProfile = QUALITY_PROFILES[qualityTier];
    const lowPowerDevice = qualityTier === "low" || qualityTier === "medium";

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: qualityProfile.antialias,
        powerPreference: lowPowerDevice ? "low-power" : "high-performance",
      });
    } catch {
      setWebglStatus("fallback");
      setRenderMode("2d");
      return;
    }

    const width = Math.max(320, container.clientWidth || 960);
    const height = Math.max(380, container.clientHeight || 520);
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qualityProfile.pixelRatio, 1.25));
    renderer.shadowMap.enabled = qualityProfile.shadowsEnabled;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    container.innerHTML = "";
    renderer.domElement.setAttribute("data-testid", "club-operations-3d-canvas");
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(lightingRef.current === "day" ? 0x091526 : 0x040914);
    scene.fog = new THREE.FogExp2(lightingRef.current === "day" ? 0x091526 : 0x040914, 0.0085);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.5, 260);
    camera.position.copy(cameraGoalPosRef.current);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.minDistance = 6;
    controls.maxDistance = 85;
    controls.target.copy(cameraGoalTargetRef.current);

    const stopAutoTransition = () => {
      isTransitioningRef.current = false;
    };
    controls.addEventListener("start", stopAutoTransition);

    // Lighting rig
    const hemiLight = new THREE.HemisphereLight(
      0xdbeafe,
      0x0f172a,
      lightingRef.current === "day" ? 1.1 : 0.45,
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(
      lightingRef.current === "day" ? 0xfffbeb : 0x60a5fa,
      lightingRef.current === "day" ? 2.1 : 0.9,
    );
    sunLight.position.set(28, 42, 24);
    sunLight.castShadow = qualityProfile.shadowsEnabled;
    const shadowMapSize = qualityTier === "low" ? 512 : 1024;
    sunLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 120;
    const d = 38;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    scene.add(sunLight);
    lightingObjectsRef.current = { scene, hemisphere: hemiLight, sun: sunLight };

    // Architectural HQ Plaza Ground & Central Rotunda
    const plazaGeo = new THREE.CylinderGeometry(34, 36, 0.8, 64);
    const plazaMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.55,
      metalness: 0.25,
    });
    const plazaMesh = new THREE.Mesh(plazaGeo, plazaMat);
    plazaMesh.position.y = -0.4;
    plazaMesh.receiveShadow = true;
    scene.add(plazaMesh);

    const gridHelper = new THREE.GridHelper(64, 32, 0x1e3a8a, 0x0f2547);
    gridHelper.position.y = 0.02;
    scene.add(gridHelper);

    // Central Club Crest Atrium Ring
    const rotundaRing = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 5.1, 48),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.45,
      }),
    );
    rotundaRing.rotation.x = -Math.PI / 2;
    rotundaRing.position.y = 0.05;
    scene.add(rotundaRing);

    const pickables: THREE.Object3D[] = [];
    const animatedActors: THREE.Group[] = [];
    const blenderAttachments: BlenderRoomAttachment[] = [];
    const loader = new GLTFLoader();
    let mounted = true;
    const loadedDestKeys = new Set<string>();
    const proceduralDestKeys = new Set<string>();
    const failedDestKeys = new Set<string>();
    const requiredGlbKeys = sceneDestinations.filter((dest) => {
      const rawGlbUrl = dest.glb_model || "";
      return Boolean(rawGlbUrl) && !PROCEDURAL_ROOM_ONLY.test(rawGlbUrl);
    }).length;
    setRequiredGlbCount(requiredGlbKeys);
    const publishAssetCounts = () => {
      setLoadedGlbCount(loadedDestKeys.size);
      setProceduralRoomCount(proceduralDestKeys.size);
      setFailedGlbModels(Array.from(failedDestKeys));
      setDepartmentRoomsReady(loadedDestKeys.size + proceduralDestKeys.size + failedDestKeys.size);
    };
    const fallbackMeshes = new Map<string, THREE.Object3D>();
    let retryAttemptCount = 0;
    roomGroupsRef.current.clear();
    roomScreensRef.current = [];
    roomActorsRef.current = [];

    const mountDestinationGlb = (
      dest: OperationsHubDestination,
      group: THREE.Group,
      accent: THREE.Color,
    ) => {
      const rawGlbUrl = dest.glb_model || "";
      if (!rawGlbUrl || PROCEDURAL_ROOM_ONLY.test(rawGlbUrl)) {
        failedDestKeys.delete(dest.destination_key);
        loadedDestKeys.delete(dest.destination_key);
        proceduralDestKeys.add(dest.destination_key);
        publishAssetCounts();
        return;
      }
      const glbUrl = publicUrl(rawGlbUrl);
      const fallbackName = `fallback-wireframe-${dest.destination_key}`;

      // Remove prior fallback wireframe if retrying this destination
      const priorFallback = fallbackMeshes.get(dest.destination_key);
      if (priorFallback) {
        const idx = pickables.indexOf(priorFallback);
        if (idx >= 0) pickables.splice(idx, 1);
        group.remove(priorFallback);
        disposeObjectResources(priorFallback);
        fallbackMeshes.delete(dest.destination_key);
      }

      loader.load(
        glbUrl,
        (gltf) => {
          if (!mounted) {
            disposeObjectResources(gltf.scene);
            return;
          }
          const model = gltf.scene.clone(true);
          const box = new THREE.Box3().setFromObject(model);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);

          const maxDim = Math.max(size.x, size.y, size.z, 1);
          const targetSpan = 2.8;
          const scale = targetSpan / maxDim;
          model.scale.setScalar(scale);

          const scaledBox = new THREE.Box3().setFromObject(model);
          const scaledCenter = new THREE.Vector3();
          scaledBox.getCenter(scaledCenter);

          model.position.x = 7.0 - scaledCenter.x;
          model.position.z = -scaledCenter.z - 0.8;
          model.position.y = -scaledBox.min.y + 0.12;

          model.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              const m = child as THREE.Mesh;
              m.castShadow = true;
              m.receiveShadow = true;
              m.userData = { destinationKey: dest.destination_key };
              pickables.push(m);
            }
          });

          group.add(model);
          failedDestKeys.delete(dest.destination_key);
          proceduralDestKeys.delete(dest.destination_key);
          loadedDestKeys.add(dest.destination_key);
          publishAssetCounts();
        },
        undefined,
        (err) => {
          if (!mounted) return;
          console.warn(
            `[ClubOperationsCentre3D] Failed to load GLB for ${dest.destination_key}: ${glbUrl}`,
            err,
          );
          loadedDestKeys.delete(dest.destination_key);
          failedDestKeys.add(dest.destination_key);
          publishAssetCounts();

          if (!fallbackMeshes.has(dest.destination_key)) {
            const fallbackGeo = new THREE.BoxGeometry(4.2, 2.8, 3.2);
            const fallbackMat = new THREE.MeshStandardMaterial({
              color: accent,
              wireframe: true,
              transparent: true,
              opacity: 0.7,
              emissive: accent,
              emissiveIntensity: 0.2,
            });
            const fallbackMesh = new THREE.Mesh(fallbackGeo, fallbackMat);
            fallbackMesh.name = fallbackName;
            fallbackMesh.position.set(7.0, 1.2, -0.8);
            fallbackMesh.userData = {
              destinationKey: dest.destination_key,
              isFallbackWireframe: true,
            };
            fallbackMesh.castShadow = true;
            fallbackMesh.receiveShadow = true;
            pickables.push(fallbackMesh);
            fallbackMeshes.set(dest.destination_key, fallbackMesh);
            group.add(fallbackMesh);
          }
        },
      );
    };

    retryFailedGlbsRef.current = () => {
      if (!mounted || retryAttemptCount >= MAX_GLB_RETRIES || failedDestKeys.size === 0) return;
      retryAttemptCount += 1;
      setGlbRetryCount(retryAttemptCount);
      Array.from(failedDestKeys).forEach((destKey) => {
        const dest = sceneDestinations.find((item) => item.destination_key === destKey);
        const group = roomGroupsRef.current.get(destKey);
        if (!dest || !group) return;
        mountDestinationGlb(dest, group, new THREE.Color(dest.accent_color || "#38bdf8"));
      });
    };

    // Build each of the 6 Operational Destination Wings
    sceneDestinations.forEach((dest) => {
      const group = new THREE.Group();
      const [rx, ry, rz] = dest.position_3d;
      group.position.set(rx, ry, rz);
      group.userData = { destinationKey: dest.destination_key };
      roomGroupsRef.current.set(dest.destination_key, group);

      const accent = new THREE.Color(dest.accent_color || "#38bdf8");

      // Build a department-specific, walk-in cutaway interior.
      // Each room has its own furniture, equipment, surfaces and named physical stations.
      const interiorBuild = buildDepartmentInterior(dest, hubRef.current);
      group.add(interiorBuild.group);
      pickables.push(...interiorBuild.pickables);
      animatedActors.push(...interiorBuild.animatedActors);
      roomScreensRef.current.push(...interiorBuild.screens);
      roomActorsRef.current.push(...interiorBuild.animatedActors);

      // Progressively upgrade room shell & staff actors with Blender 5.3.1 GLB assets
      void attachBlenderDepartmentRoom(
        interiorBuild,
        dest,
        hubRef.current,
        () => !mounted,
      ).then((attachment) => {
        if (!attachment) return;
        if (!mounted) {
          attachment.dispose();
          return;
        }
        blenderAttachments.push(attachment);
      });

      // Corridor Light Path to Central Atrium
      const distToCenter = Math.hypot(rx, rz);
      if (distToCenter > 1) {
        const pathGeo = new THREE.BoxGeometry(0.45, 0.04, distToCenter * 0.65);
        const pathMat = new THREE.MeshBasicMaterial({
          color: accent,
          transparent: true,
          opacity: 0.35,
        });
        const pathMesh = new THREE.Mesh(pathGeo, pathMat);
        pathMesh.position.set(-rx * 0.35, 0.05, -rz * 0.35);
        pathMesh.lookAt(new THREE.Vector3(0, 0.05, 0));
        group.add(pathMesh);
      }

      // Load Certified Production GLB Model as Architectural Wing Monument behind/integrated with the Room
      mountDestinationGlb(dest, group, accent);

      scene.add(group);
    });

    // Raycaster for clicking 3D rooms & hotspots
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (ev: MouseEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
    };

    const onPointerUp = (ev: MouseEvent) => {
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, true);
      if (hits.length > 0) {
        let obj: THREE.Object3D | null = hits[0].object;
        while (obj && !obj.userData?.destinationKey) {
          obj = obj.parent;
        }
        if (obj?.userData?.destinationKey) {
          const destKey = String(obj.userData.destinationKey);
          if (obj.userData.hotspotId) {
            focusHotspotActionRef.current(
              String(obj.userData.hotspotAction || ""),
              destKey,
              String(obj.userData.hotspotId),
            );
          } else {
            setCameraMode("room");
            setActiveDestKey(destKey);
          }
        }
      }
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    const onResize = () => {
      if (!container) return;
      const w = Math.max(320, container.clientWidth || 960);
      const h = Math.max(380, container.clientHeight || 520);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", onResize);
    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
    resizeObserver?.observe(container);

    let isContextLost = false;
    let contextLossCount = 0;
    let scheduleFrame = () => {};

    const onWebglContextLost = (event: Event) => {
      event.preventDefault();
      if (!mounted) return;
      isContextLost = true;
      contextLossCount += 1;
      if (contextLossCount >= 2) {
        setWebglStatus("fallback");
        setRenderMode("2d");
      } else {
        setWebglStatus("context_lost");
      }
    };
    const onWebglContextRestored = () => {
      if (!mounted) return;
      isContextLost = false;
      renderer.setPixelRatio(
        Math.min(window.devicePixelRatio || 1, qualityProfile.pixelRatio, 1.25),
      );
      onResize();
      setWebglStatus("ready");
      scheduleFrame();
    };
    renderer.domElement.addEventListener("webglcontextlost", onWebglContextLost);
    renderer.domElement.addEventListener("webglcontextrestored", onWebglContextRestored);

    setWebglStatus("ready");

    let animFrameId = 0;
    let lastRenderAt = 0;
    let qualityWindowStartedAt = performance.now();
    let qualityFrameCount = 0;
    let qualityFrameTotalMs = 0;
    let slowQualityWindows = 0;
    let fastQualityWindows = 0;
    let adaptivePixelRatio = Math.min(window.devicePixelRatio || 1, qualityProfile.pixelRatio);
    let adaptiveShadows = qualityProfile.shadowsEnabled;
    let sceneVisible = true;
    let sceneHasBeenVisible = false;
    const visibilityObserver =
      typeof IntersectionObserver === "function"
        ? new IntersectionObserver((entries) => {
            const intersecting = entries.some((entry) => entry.isIntersecting);
            if (intersecting) sceneHasBeenVisible = true;
            // A first observation of "not intersecting" is not evidence the
            // centre is hidden. Headless layout can report that before the
            // canvas has a box. Pause only after it has actually been on screen.
            sceneVisible = intersecting || !sceneHasBeenVisible;
            scheduleFrame();
          })
        : null;
    visibilityObserver?.observe(renderer.domElement);
    let latestTelemetry: OperationsPerfTelemetry = {
      fps: qualityProfile.targetFps,
      frameMs: Math.round((1000 / Math.max(1, qualityProfile.targetFps)) * 10) / 10,
      tier: qualityTier,
      pixelRatio: adaptivePixelRatio,
      contextLossCount,
      shadowsEnabled: adaptiveShadows,
      rendering: true,
    };

    if (typeof window !== "undefined") {
      (window as unknown as { __GTEX_OPERATIONS_3D__?: unknown }).__GTEX_OPERATIONS_3D__ = {
        scene,
        roomGroups: roomGroupsRef.current,
        roomScreens: roomScreensRef.current,
        roomActors: roomActorsRef.current,
        camera,
        renderer,
        getTelemetry: () => ({
          ...latestTelemetry,
          loadedGlbs: loadedDestKeys.size,
          proceduralRooms: proceduralDestKeys.size,
          departmentRoomsReady: loadedDestKeys.size + proceduralDestKeys.size + failedDestKeys.size,
          requiredGlbs: requiredGlbKeys,
          failedGlbs: failedDestKeys.size,
          retryAttempts: retryAttemptCount,
          contextLossCount,
        }),
      };
    }
    const targetFrameInterval = 1000 / qualityProfile.targetFps;
    // Allow 2.5ms of rAF timer jitter so 60Hz monitors never drop every second frame
    // and trigger false-positive adaptive quality downgrades.
    const frameCapThreshold = Math.max(0, targetFrameInterval - 2.5);
    const pageShouldRender = () => {
      const pageHidden = typeof document !== "undefined" && document.hidden;
      return mounted && !isContextLost && !pageHidden && sceneVisible;
    };
    const animate = (now: number) => {
      animFrameId = 0;
      if (!pageShouldRender()) {
        lastRenderAt = 0;
        latestTelemetry = { ...latestTelemetry, rendering: false };
        return;
      }
      animFrameId = requestAnimationFrame(animate);
      if (lastRenderAt > 0 && now - lastRenderAt < frameCapThreshold) return;
      const frameDelta = lastRenderAt > 0 ? Math.min(250, now - lastRenderAt) : targetFrameInterval;
      lastRenderAt = now;
      qualityFrameCount += 1;
      qualityFrameTotalMs += frameDelta;
      if (qualityFrameCount === 2 || qualityFrameCount === 5) {
        const warmupMs = Math.max(1, qualityFrameTotalMs / qualityFrameCount);
        latestTelemetry = {
          fps: Math.max(1, Math.round(1000 / warmupMs)),
          frameMs: Math.round(warmupMs * 10) / 10,
          tier: qualityTier,
          pixelRatio: adaptivePixelRatio,
          contextLossCount,
          shadowsEnabled: adaptiveShadows,
          rendering: true,
        };
        setPerfTelemetry(latestTelemetry);
      }
      if (now - qualityWindowStartedAt >= 2500 && qualityFrameCount > 8) {
        const averageFrameMs = qualityFrameTotalMs / qualityFrameCount;
        const stepped = stepOperationsQuality({
          averageFrameMs,
          slowFrameThreshold: Math.max(24, targetFrameInterval * 1.25),
          fastFrameThreshold: Math.max(18, targetFrameInterval * 0.9),
          pixelRatio: adaptivePixelRatio,
          maxPixelRatio: Math.min(window.devicePixelRatio || 1, qualityProfile.pixelRatio),
          shadowsEnabled: adaptiveShadows,
          profileAllowsShadows: qualityProfile.shadowsEnabled,
          slowWindows: slowQualityWindows,
          fastWindows: fastQualityWindows,
        });
        adaptivePixelRatio = stepped.pixelRatio;
        adaptiveShadows = stepped.shadowsEnabled;
        slowQualityWindows = stepped.slowWindows;
        fastQualityWindows = stepped.fastWindows;
        renderer.setPixelRatio(adaptivePixelRatio);
        renderer.shadowMap.enabled = adaptiveShadows;
        sunLight.castShadow = adaptiveShadows;
        latestTelemetry = {
          fps: Math.max(1, Math.round(1000 / Math.max(1, averageFrameMs))),
          frameMs: Math.round(averageFrameMs * 10) / 10,
          tier: qualityTier,
          pixelRatio: adaptivePixelRatio,
          contextLossCount,
          shadowsEnabled: adaptiveShadows,
          rendering: true,
        };
        setPerfTelemetry(latestTelemetry);
        qualityWindowStartedAt = now;
        qualityFrameCount = 0;
        qualityFrameTotalMs = 0;
      }

      // Smoothly interpolate camera & target during room transitions without reloading scene
      if (isTransitioningRef.current) {
        camera.position.lerp(cameraGoalPosRef.current, 0.08);
        controls.target.lerp(cameraGoalTargetRef.current, 0.08);
        if (
          camera.position.distanceTo(cameraGoalPosRef.current) < 0.15 &&
          controls.target.distanceTo(cameraGoalTargetRef.current) < 0.15
        ) {
          isTransitioningRef.current = false;
        }
      }

      // Quiet idle motion keeps each department inhabited without a heavy
      // skeletal animation dependency or extra network-loaded character assets.
      animatedActors.forEach((actor) => {
        const phase = Number(actor.userData.idlePhase || 0);
        const wave = Math.sin(now * 0.00115 + phase);
        actor.position.y = Number(actor.userData.baseY || 0) + wave * 0.025;
        const leftArm = actor.userData.leftArmPivot as THREE.Group | undefined;
        const rightArm = actor.userData.rightArmPivot as THREE.Group | undefined;
        const head = actor.userData.headPivot as THREE.Group | undefined;
        if (leftArm) leftArm.rotation.z = wave * 0.035;
        if (rightArm) rightArm.rotation.z = -wave * 0.035;
        if (head) head.rotation.y = Math.sin(now * 0.00055 + phase) * 0.075;
      });

      // Advance Blender character animation mixers & autonomous navigation
      blenderAttachments.forEach((attachment) => {
        attachment.characters.forEach((ch) => ch.update(0.016));
      });

      // Highlight selected room wing
      roomGroupsRef.current.forEach((grp, key) => {
        const isSelected = key === activeDestRef.current;
        grp.position.y = THREE.MathUtils.lerp(grp.position.y, isSelected ? 0.35 : 0.0, 0.1);
      });

      controls.update();
      renderer.render(scene, camera);
    };
    scheduleFrame = () => {
      if (!pageShouldRender() || animFrameId) return;
      animFrameId = requestAnimationFrame(animate);
    };
    const onPageVisibility = () => scheduleFrame();
    document.addEventListener("visibilitychange", onPageVisibility);
    scheduleFrame();

    return () => {
      mounted = false;
      cancelAnimationFrame(animFrameId);
      document.removeEventListener("visibilitychange", onPageVisibility);
      visibilityObserver?.disconnect();
      window.removeEventListener("resize", onResize);
      resizeObserver?.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("webglcontextlost", onWebglContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onWebglContextRestored);
      controls.removeEventListener("start", stopAutoTransition);
      controls.dispose();

      // Release room geometry, GLB materials and generated screen textures on every teardown.
      blenderAttachments.forEach((attachment) => attachment.dispose());
      disposeObjectResources(scene);
      envTex.dispose();
      pmrem.dispose();
      renderer.domElement.remove();
      renderer.dispose();
      lightingObjectsRef.current = null;
      retryFailedGlbsRef.current = () => {};
      roomGroupsRef.current.clear();
      roomScreensRef.current = [];
      roomActorsRef.current = [];
      if (typeof window !== "undefined") {
        delete (window as unknown as { __GTEX_OPERATIONS_3D__?: unknown }).__GTEX_OPERATIONS_3D__;
      }
    };
  }, [renderMode, sceneConfigurationKey]);

  // Live operational hub metrics and staff appointments update all 3D screens and actors in-place
  // without destroying or rebuilding the WebGLRenderer or Three.js scene graph.
  useEffect(() => {
    if (renderMode !== "3d") return;
    if (roomScreensRef.current.length > 0) {
      updateDepartmentScreens(roomScreensRef.current, destinations, hub);
    }
    if (roomActorsRef.current.length > 0) {
      updateDepartmentActors(roomActorsRef.current, destinations);
    }
  }, [renderMode, destinations, hub]);

  // Day/night is a light-rig change, not a reason to destroy and reload the entire scene.
  useEffect(() => {
    const lighting = lightingObjectsRef.current;
    if (!lighting) return;
    const night = lightingMode === "night";
    const background = night ? 0x040914 : 0x091526;
    lighting.scene.background = new THREE.Color(background);
    lighting.scene.fog = new THREE.FogExp2(background, 0.0085);
    lighting.hemisphere.intensity = night ? 0.45 : 1.1;
    lighting.sun.color.setHex(night ? 0x60a5fa : 0xfffbeb);
    lighting.sun.intensity = night ? 0.9 : 2.1;
  }, [lightingMode]);

  const invalidateAll = async () => {
    await refetch();
    queryClient.invalidateQueries({ queryKey: ["club-living-world-timeline", clubId] });
    if (showTimelineDrawer) {
      await refetchTimeline();
    }
    queryClient.invalidateQueries({ queryKey: ["owner-daily-briefing", clubId] });
    queryClient.invalidateQueries({ queryKey: ["owner", "control-center"] });
    onHubUpdated?.();
  };

  // --- Authoritative Owner Actions ---
  const handleExecuteDecision = async (
    decision: OperationalRecommendation,
    action: "approve" | "reject",
  ) => {
    setBusyDecisionId(`${decision.decision_id}:${action}`);
    try {
      const { data } = await api.post(
        clubExecuteOperationalDecisionEndpoint(clubId, decision.decision_id),
        {
          action,
          note: `Executed from ${activeDestination?.label || "Club Operations Centre"}`,
        },
      );
      await invalidateAll();
      toast.success(data?.outcome || `Decision ${action}d.`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyDecisionId(null);
    }
  };

  const handleResolveDilemma = async (choiceId: string) => {
    setBusyAction(`dilemma:${choiceId}`);
    try {
      const { data } = await api.post(clubBriefingResolveDilemmaEndpoint(clubId), {
        choice_id: choiceId,
      });
      await invalidateAll();
      toast.success(data?.outcome || "Boardroom dilemma resolved.");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSetMentality = async (mentality: "defensive" | "balanced" | "attacking") => {
    setBusyAction(`mentality:${mentality}`);
    try {
      const res = await api.put(`/owner/clubs/${encodeURIComponent(clubId)}/mentality`, {
        mentality,
      });
      const decision = res?.data || {};
      await invalidateAll();
      const decisionStatus = String(
        decision.manager_decision_status || decision.decision_status || "",
      );
      const reasoning = String(decision.manager_decision_reasoning || "").trim();
      if (decisionStatus === "rejected") {
        toast.warning(
          reasoning ||
            `Owner preference '${mentality.toUpperCase()}' recorded, but First-Team Manager retained '${String(
              decision.effective_matchday_mentality || decision.mentality || "balanced",
            ).toUpperCase()}'.`,
        );
      } else if (decisionStatus === "modified") {
        toast.info(
          reasoning ||
            `Manager modified request '${mentality.toUpperCase()}' to effective mentality '${String(
              decision.effective_matchday_mentality || decision.mentality || "balanced",
            ).toUpperCase()}'.`,
        );
      } else {
        toast.success(
          reasoning ||
            `Matchday tactical plan synced to '${String(
              decision.effective_matchday_mentality || decision.mentality || mentality,
            ).toUpperCase()}'.`,
        );
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handlePledgeWinBonus = async () => {
    setBusyAction("win-bonus");
    try {
      await api.post(`/owner/clubs/${encodeURIComponent(clubId)}/win-bonus`, {
        amount_gtex: winBonusAmount,
        note: "Pledged by Owner in Manager's Office",
      });
      await invalidateAll();
      toast.success(`Pledged ${fmt(winBonusAmount)} GTEX win bonus for the squad.`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handleUpdateDelegation = async (style: "hands_on" | "balanced" | "delegating") => {
    setBusyAction(`delegation:${style}`);
    try {
      await api.put(`/owner/clubs/${encodeURIComponent(clubId)}/delegation`, {
        mode: style,
        gm_transfer_autonomy: style !== "hands_on",
        hoyd_youth_contracts: style !== "hands_on",
        manager_tactics_autonomy: true,
      });
      await invalidateAll();
      toast.success(`General Manager delegation policy updated to '${style.replace("_", " ")}'.`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handleUpgradeFacility = async (kind: string) => {
    setBusyAction(`facility:${kind}`);
    try {
      await api.post(
        `/owner/clubs/${encodeURIComponent(clubId)}/facilities/${encodeURIComponent(kind)}/upgrade`,
      );
      await invalidateAll();
      toast.success(`Upgraded ${kind} facility level.`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handleAdvanceCampusStage = async (instanceId: string) => {
    setBusyAction(`campus:${instanceId}`);
    try {
      await api.post(`/owner/clubs/${encodeURIComponent(clubId)}/campus/construct`, {
        operation: "advance_stage",
        instance_id: instanceId,
      });
      await invalidateAll();
      toast.success("Advanced campus construction stage.");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handleAcademyIntake = async () => {
    setBusyAction("academy-intake");
    try {
      await api.post(`/owner/clubs/${encodeURIComponent(clubId)}/academy/intake`);
      await invalidateAll();
      toast.success("Commissioned new youth academy regen intake.");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handlePromoteYouthPlayer = async (playerId: string, playerName: string) => {
    setBusyAction(`promote:${playerId}`);
    try {
      await api.post(
        `/owner/clubs/${encodeURIComponent(clubId)}/academy/${encodeURIComponent(playerId)}/promote`,
      );
      await invalidateAll();
      toast.success(`Youth head filed a first-team recommendation for ${playerName}.`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handleOfferYouthContract = async (playerId: string, playerName: string) => {
    setBusyAction(`contract:${playerId}`);
    try {
      await api.post(
        `/owner/clubs/${encodeURIComponent(clubId)}/academy/${encodeURIComponent(playerId)}/contract`,
      );
      await invalidateAll();
      toast.success(`Improved ${playerName}'s academy contract for 1,000 Fan Coin.`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSignSponsorOffer = async (offerId: string) => {
    setBusyAction(`sponsor:${offerId}`);
    try {
      await api.post(`/owner/clubs/${encodeURIComponent(clubId)}/sponsors/sign`, {
        offer_id: offerId,
      });
      await invalidateAll();
      toast.success("Signed commercial sponsorship contract.");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunMedicalRecoveryProtocol = async (costGtex = 800) => {
    setBusyAction("medical-recovery-protocol");
    try {
      const res = await api.post(clubMedicalRecoveryProtocolEndpoint(clubId), {
        cost_gtex: costGtex,
      });
      await invalidateAll();
      toast.success(
        String(res?.data?.outcome || "Executed Hydro & Cryo conditioning protocol for the squad."),
      );
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handleDismissStaffMember = async (roleKey: string, staffName: string) => {
    setBusyAction(`dismiss-staff:${roleKey}`);
    try {
      await api.post(clubStaffMarketDismissEndpoint(clubId), {
        role: roleKey,
        reason: "Released via General Manager's Operations Desk",
      });
      await invalidateAll();
      toast.success(`${staffName} released from executive duties.`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendStaffChat = async (roleKey: string) => {
    const message = staffMessageText.trim();
    if (!message || sendingChat) return;
    if (
      activeDestination &&
      (activeDestination.communication_channel_mode === "vacant" ||
        activeDestination.staff_lead?.is_vacant)
    ) {
      toast.info(
        "This department position is currently vacant. Appoint staff before opening direct dialogue.",
      );
      return;
    }
    setSendingChat(true);
    try {
      // Use the same durable communications thread as the Club Inbox.
      // Executive Office uses the office-wide room:staff channel; appointed offices route to their own role.
      const isExecutiveRoom =
        activeDestination?.destination_key === "executive_office" ||
        activeDestination?.communication_channel_mode === "office_wide" ||
        roleKey === "owner";
      const threadId =
        activeDestination?.communication_thread_id ||
        (isExecutiveRoom
          ? "room:staff"
          : roleKey.startsWith("staff:") || roleKey.startsWith("room:")
            ? roleKey
            : `staff:${roleKey}`);
      const res = await api.post(
        `/owner/clubs/${encodeURIComponent(clubId)}/communications/messages`,
        {
          thread_id: threadId,
          message,
          sender_role: "owner",
          topic: activeHotspotId || "operations",
          priority: "normal",
          request_reply: true,
        },
      );
      setStaffMessageText("");
      await invalidateAll();
      queryClient.invalidateQueries({ queryKey: ["communications", clubId] });
      queryClient.invalidateQueries({ queryKey: ["owner-comms-summary"] });
      if (res?.data?.role_vacant) {
        toast.info(
          "Executive broadcast recorded in Staff Room (awaiting appointed staff replies).",
        );
      } else {
        toast.success(
          isExecutiveRoom
            ? "Executive broadcast delivered to the Staff Room."
            : "Message delivered to the department's durable communications thread.",
        );
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSendingChat(false);
    }
  };

  const handleIssueDirective = async () => {
    if (!directiveTitle.trim() || !directiveInstruction.trim()) {
      toast.error("Please enter both title and instruction for the directive.");
      return;
    }
    if (!directiveObjectiveKey) {
      toast.error("Select a measurable completion objective for this directive.");
      return;
    }
    const targetDept = activeDirectiveDepartment;
    try {
      await api.post(clubCreateDirectiveEndpoint(clubId), {
        department: targetDept,
        directive_key: `dir_${Date.now()}`,
        objective_key: directiveObjectiveKey,
        title: directiveTitle.trim(),
        instruction: directiveInstruction.trim(),
        deadline_days: directiveDeadline,
      });
      setDirectiveTitle("");
      setDirectiveInstruction("");
      setDirectiveObjectiveKey("");
      setShowDirectiveModal(false);
      await invalidateAll();
      toast.success(`Directive issued to ${activeDestination.staff_lead.name}`);
    } catch (err) {
      toast.error(errMsg(err));
    }
  };

  const handleResolveEvent = async (eventId: string, actionKey: string) => {
    setBusyEventId(`${eventId}:${actionKey}`);
    try {
      await api.post(clubResolveEventEndpoint(clubId, eventId), {
        action: actionKey,
      });
      await invalidateAll();
      toast.success("Living world event action executed");
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusyEventId(null);
    }
  };

  if (isLoading && !hub) {
    return (
      <section
        data-testid="living-club-management-centre-loading"
        className="rounded-2xl border border-sky-400/20 bg-[#060d1a] p-6 text-slate-300"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-sky-300">
          <RefreshCw size={16} className="animate-spin" />
          <span>Initialising 3D Living Club Management Centre…</span>
        </div>
      </section>
    );
  }

  if (isHubError && !hub) {
    return (
      <section
        data-testid="living-club-management-centre-error"
        className="rounded-2xl border border-rose-400/30 bg-[#060d1a] p-6 text-slate-200"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle size={20} className="mt-0.5 text-rose-300" />
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-black text-white">Club Operations Centre could not load</h3>
            <p className="mt-1 text-xs text-slate-400">
              The department scene and operational controls are unavailable until the club data
              request succeeds.
            </p>
            <p className="mt-2 break-words text-xs text-rose-200">{errMsg(hubError)}</p>
            <button
              type="button"
              onClick={() => void refetch()}
              className="mt-3 inline-flex items-center gap-2 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/25"
            >
              <RefreshCw size={13} />
              Retry operations data
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (!hub || !activeDestination) return null;

  const rpt = activeDestination.report || {};
  const activeHotspot = activeDestination.hotspots.find(
    (hotspot) => hotspot.id === activeHotspotId,
  );
  const openDeptDecisions = activeDestination.open_decisions || [];
  const allOpenDeptDecisions = hub.actionable_decisions?.department_decisions || [];
  const dilemma = hub.daily_briefing?.boardroom_dilemma;

  return (
    <section
      data-testid="living-club-management-centre"
      className="rounded-2xl border border-sky-500/30 bg-gradient-to-b from-[#071326] via-[#060f1f] to-[#040914] p-4 sm:p-6 shadow-2xl space-y-5"
    >
      {/* Top Command Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400 animate-pulse" />
            <span className="gx-eyebrow !m-0 text-sky-300">
              Living Club Management Centre · 3D Daily Operations Hub
            </span>
            <span className="gx-mono rounded border border-emerald-500/30 bg-emerald-950/60 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
              World Day {hub.club.world_day}
            </span>
          </div>
          <h2 className="mt-1 text-xl sm:text-2xl font-black text-white tracking-tight">
            {hub.club.club_name} · Executive Headquarters
          </h2>
          <p className="text-xs text-slate-400">
            Navigate 6 operational departments in 3D, inspect staff reports, and execute
            authoritative club decisions.
          </p>
        </div>

        {/* Viewport & Camera Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="toggle-camera-overview"
            onClick={() => setCameraMode((m) => (m === "overview" ? "room" : "overview"))}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold uppercase transition ${
              cameraMode === "overview"
                ? "border-amber-400/60 bg-amber-500/20 text-amber-200"
                : "border-white/15 bg-white/5 text-slate-200 hover:bg-white/10"
            }`}
          >
            <Compass size={13} />
            <span>{cameraMode === "overview" ? "Room Focus" : "HQ Aerial Cutaway"}</span>
          </button>

          <button
            type="button"
            data-testid="toggle-lighting-mode"
            onClick={() => setLightingMode((l) => (l === "day" ? "night" : "day"))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold uppercase text-slate-200 hover:bg-white/10"
          >
            {lightingMode === "day" ? <Moon size={13} /> : <Sun size={13} />}
            <span>{lightingMode === "day" ? "Floodlit Night" : "Daylight"}</span>
          </button>

          <button
            type="button"
            data-testid="toggle-render-mode"
            onClick={() => setRenderMode((r) => (r === "3d" ? "2d" : "3d"))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-950/50 px-3 py-1.5 text-xs font-bold uppercase text-sky-200 hover:bg-sky-900/60"
          >
            {renderMode === "3d" ? <Layers size={13} /> : <Box size={13} />}
            <span>{renderMode === "3d" ? "2D Floorplan" : "3D WebGL HQ"}</span>
          </button>

          <button
            type="button"
            data-testid="toggle-living-world-timeline"
            onClick={() => setShowTimelineDrawer((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/40 bg-purple-950/50 px-3 py-1.5 text-xs font-bold uppercase text-purple-200 hover:bg-purple-900/60"
          >
            <Activity size={13} />
            <span>Living World ({hub?.living_world?.active_events_count || 0})</span>
          </button>

          <button
            type="button"
            data-testid="toggle-explore-hq-rooms"
            onClick={() => setExploreRoomSceneId((cur) => (cur ? null : "hq_living_world"))}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold uppercase transition ${
              exploreRoomSceneId
                ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
                : "border-emerald-400/30 bg-emerald-950/40 text-emerald-200 hover:bg-emerald-900/50"
            }`}
          >
            <Building2 size={13} />
            <span>{exploreRoomSceneId ? "Back to HQ Map" : "Explore Facilities"}</span>
          </button>

          <Link
            to="/app/campus"
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-3 py-1.5 text-xs font-bold uppercase text-emerald-200 hover:bg-emerald-900/50"
          >
            <span>Exterior Campus Grid</span>
            <ArrowUpRight size={13} />
          </Link>
        </div>
      </div>

      {/* Explore Blender Living Facilities Panel (Phases C, D & E) */}
      {exploreRoomSceneId && (
        <div
          data-testid="living-facilities-explorer"
          className="rounded-xl border border-emerald-500/35 bg-[#06111e] p-3 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: "hq_living_world", label: "HQ Atrium" },
                { id: "boardroom_living", label: "Boardroom" },
                { id: "dressing_room", label: "Dressing Room" },
                { id: "press_conference", label: "Press Suite" },
                { id: "scouting_office", label: "Scouting Hub" },
                { id: "gym_performance", label: "Gym & Lab" },
                { id: "player_lounge", label: "Player Lounge" },
                { id: "academy_hub", label: "Academy Hub" },
              ].map((room) => (
                <button
                  key={room.id}
                  type="button"
                  data-testid={`explore-room-tab-${room.id}`}
                  onClick={() => setExploreRoomSceneId(room.id)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold uppercase transition ${
                    exploreRoomSceneId === room.id
                      ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                      : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  {room.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setExploreRoomSceneId(null)}
              className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-[10px] font-bold uppercase text-slate-300 hover:bg-white/10"
            >
              Close
            </button>
          </div>
          <div className="h-[380px] sm:h-[440px] w-full">
            <LivingFacilityRoomScene
              sceneId={exploreRoomSceneId}
              clubName={hub.club.club_name}
              facilityLevel={
                Number(
                  (activeDestination?.room_behavior_signals as { facility_level?: number } | undefined)
                    ?.facility_level ?? 3,
                )
              }
              activeQuality={activeQualityProfile}
              onNavigateRoom={(roomKey) => {
                if (
                  [
                    "executive_office",
                    "managers_office",
                    "general_managers_office",
                    "academy_department",
                    "medical_department",
                    "finance_commercial_office",
                  ].includes(roomKey)
                ) {
                  setExploreRoomSceneId(null);
                  setCameraMode("room");
                  setActiveDestKey(roomKey);
                } else if (roomKey === "hq_atrium") {
                  setExploreRoomSceneId("hq_living_world");
                }
              }}
            />
          </div>
        </div>
      )}

      {/* 6 Operational Destination Selector Pills */}
      <div
        data-testid="operations-destination-selector"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2"
      >
        {destinations.map((dest) => {
          const isSelected = dest.destination_key === activeDestination.destination_key;
          return (
            <button
              key={dest.destination_key}
              type="button"
              data-testid={`destination-tab-${dest.destination_key}`}
              onClick={() => {
                setCameraMode("room");
                setActiveDestKey(dest.destination_key);
              }}
              className={`group relative flex min-w-0 flex-col justify-between overflow-hidden rounded-xl border p-3 text-left transition ${
                isSelected
                  ? "border-sky-400 bg-sky-950/60 shadow-lg shadow-sky-950/50"
                  : "border-white/10 bg-black/40 hover:border-white/25 hover:bg-white/5"
              }`}
            >
              <div className="flex w-full min-w-0 items-center justify-between gap-1">
                <span
                  className="inline-flex min-w-0 items-center gap-1.5 text-xs font-black uppercase tracking-wider"
                  style={{ color: dest.accent_color }}
                >
                  <span className="shrink-0">{DESTINATION_ICONS[dest.destination_key] || <Building2 size={14} />}</span>
                  <span className="truncate">{dest.short_label}</span>
                </span>
                <div className="flex items-center gap-1">
                  {((dest.active_events_count || 0) > 0 ||
                    (dest.active_directives_count || 0) > 0) && (
                    <span
                      data-testid={`dest-activity-badge-${dest.destination_key}`}
                      className="flex items-center gap-1 rounded-full bg-cyan-500/20 border border-cyan-400/50 px-1.5 py-0.2 text-[9px] font-bold text-cyan-300"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 animate-pulse" />
                      {(dest.active_events_count || 0) + (dest.active_directives_count || 0)}
                    </span>
                  )}
                  {dest.open_decisions_count > 0 && (
                    <span className="gx-mono rounded-full bg-amber-500/20 border border-amber-400/50 px-1.5 py-0.2 text-[10px] font-black text-amber-300">
                      {dest.open_decisions_count}
                    </span>
                  )}
                </div>
              </div>
              <div className="mt-2">
                <p className="text-[11px] font-bold text-white truncate">{dest.staff_lead.name}</p>
                <p className="text-[10px] text-slate-400 truncate">{dest.staff_lead.role_label}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Split View: 3D WebGL / 2D Architectural Viewport (Left) + Contextual Department Operations Panel (Right) */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left 7 cols: Interactive 3D Environment or 2D Floorplan */}
        <div className="lg:col-span-7 flex flex-col gap-3">
          <div className="relative h-[430px] sm:h-[500px] w-full overflow-hidden rounded-2xl border border-white/15 bg-[#050b16] shadow-inner">
            {renderMode === "3d" ? (
              <div ref={mountRef} className="h-full w-full" />
            ) : (
              /* Non-WebGL / 2D Interactive Architectural Floorplan Fallback */
              <div
                data-testid="club-operations-2d-floorplan"
                className="flex h-full w-full flex-col justify-between overflow-y-auto bg-gradient-to-br from-[#071224] via-[#091930] to-[#050c18] p-4 pt-14 sm:p-6 sm:pt-14"
              >
                <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                  <div>
                    <p className="text-xs font-black uppercase tracking-wider text-sky-300">
                      Architectural Blueprint · 2D Interactive HQ Floorplan
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Click any department wing or operational station to inspect live reports and
                      execute decisions.
                    </p>
                  </div>
                  <span className="gx-mono rounded bg-sky-950/80 border border-sky-500/30 px-2 py-0.5 text-[10px] text-sky-300">
                    6 Wings Online
                  </span>
                </div>

                <div className="my-auto grid grid-cols-2 sm:grid-cols-3 gap-3 py-3">
                  {destinations.map((dest) => {
                    const isSelected = dest.destination_key === activeDestination.destination_key;
                    return (
                      <div
                        key={dest.destination_key}
                        role="button"
                        tabIndex={0}
                        aria-pressed={isSelected}
                        aria-label={`Select ${dest.label} wing`}
                        data-testid={`floorplan-room-${dest.destination_key}`}
                        onClick={() => {
                          setCameraMode("room");
                          setActiveDestKey(dest.destination_key);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setCameraMode("room");
                            setActiveDestKey(dest.destination_key);
                          }
                        }}
                        className={`cursor-pointer rounded-xl border p-3.5 transition flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                          isSelected
                            ? "border-sky-400 bg-sky-950/60 ring-2 ring-sky-400/30"
                            : "border-white/15 bg-black/40 hover:border-white/30"
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between">
                            <span
                              className="text-[11px] font-black uppercase"
                              style={{ color: dest.accent_color }}
                            >
                              {dest.label}
                            </span>
                            {dest.open_decisions_count > 0 && (
                              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-black text-amber-300">
                                {dest.open_decisions_count} Action(s)
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs font-bold text-white">
                            {dest.staff_lead.name}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {dest.staff_lead.is_owner_workspace
                              ? `Executive Command · ${dest.staff_lead.role_label}`
                              : dest.staff_lead.is_vacant
                                ? `Position Vacant · ${dest.staff_lead.role_label}`
                                : `Mood: ${dest.staff_lead.mood == null ? "not filed" : `${dest.staff_lead.mood}%`} · ${dest.staff_lead.role_label}`}
                          </p>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-1 pt-2 border-t border-white/10">
                          {dest.hotspots.map((hs) => {
                            const isHotspotSelected = isSelected && activeHotspotId === hs.id;
                            return (
                              <button
                                key={hs.id}
                                type="button"
                                data-testid={`floorplan-hotspot-${dest.destination_key}-${hs.id}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  focusHotspotAction(hs.action, dest.destination_key, hs.id);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.stopPropagation();
                                  }
                                }}
                                className={`rounded px-1.5 py-0.5 text-[9px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                                  isHotspotSelected
                                    ? "bg-sky-500 text-slate-950 font-black"
                                    : "bg-white/10 text-slate-200 hover:bg-sky-500/30"
                                }`}
                              >
                                {hs.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between border-t border-white/10 pt-2 text-[11px] text-slate-400">
                  <span>Active Wing: {activeDestination.label}</span>
                  <span>Treasury: {fmt(hub.club.cash_gtex)} GTEX</span>
                </div>
              </div>
            )}

            {/* Overlay HUD inside Viewport */}
            <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-center justify-between gap-2">
              <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-white/15 bg-slate-950/85 px-3 py-1.5 backdrop-blur-md">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: activeDestination.accent_color }}
                />
                <span className="text-xs font-black uppercase tracking-wider text-white">
                  {activeDestination.label}
                </span>
                <span className="text-[11px] text-slate-400">
                  · {activeDestination.staff_lead.name}
                </span>
              </div>

              <div
                data-testid="glb-asset-status"
                className="pointer-events-auto flex items-center gap-2 rounded-xl border border-white/15 bg-slate-950/85 px-2.5 py-1 text-[10px] font-bold text-slate-300 backdrop-blur-md"
              >
                <span>
                  {renderMode === "3d"
                    ? `WebGL ${
                        webglStatus === "ready"
                          ? "Active"
                          : webglStatus === "context_lost"
                            ? "Context Lost"
                            : webglStatus === "fallback"
                              ? "Fallback"
                              : "Init"
                      } · ${departmentRoomsReady}/${destinations.length} departments · ${loadedGlbCount}/${requiredGlbCount} GLB loaded · ${proceduralRoomCount} procedural`
                    : "2D Blueprint Active"}
                </span>
                {renderMode === "3d" && perfTelemetry && (
                  <span
                    data-testid="webgl-perf-telemetry"
                    className="gx-mono border-l border-white/15 pl-2 text-[9px] text-sky-300"
                  >
                    {perfTelemetry.fps} FPS · {perfTelemetry.frameMs.toFixed(1)}ms ·{" "}
                    {perfTelemetry.tier}
                  </span>
                )}
              </div>
            </div>

            {/* WebGL Context Loss Resilience Banner */}
            {renderMode === "3d" && webglStatus === "context_lost" && (
              <div
                data-testid="webgl-context-lost-banner"
                className="pointer-events-auto absolute inset-x-3 top-14 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/60 bg-rose-950/90 px-3 py-2 text-xs text-rose-100 backdrop-blur-md z-20"
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle size={14} className="text-rose-400 shrink-0" />
                  <span>
                    3D WebGL GPU context was interrupted. Waiting for automatic browser recovery, or
                    switch to the 2D Blueprint view.
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="switch-to-2d-on-loss-btn"
                  onClick={() => {
                    setWebglStatus("fallback");
                    setRenderMode("2d");
                  }}
                  className="rounded-lg border border-rose-400/50 bg-rose-500/20 px-2.5 py-1 text-[10px] font-bold uppercase text-rose-100 hover:bg-rose-500/30"
                >
                  Switch to 2D Blueprint
                </button>
              </div>
            )}

            {/* GLB Asset Warning Banner */}
            {failedGlbModels.length > 0 && (
              <div
                data-testid="glb-asset-warning"
                className={`pointer-events-auto absolute inset-x-3 ${
                  webglStatus === "context_lost" ? "top-28" : "top-14"
                } flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/50 bg-amber-950/90 px-3 py-1.5 text-xs text-amber-200 backdrop-blur-md z-10`}
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle size={14} className="text-amber-400 shrink-0" />
                  <span>
                    {failedGlbModels.length} 3D model asset(s) unavailable; procedural wireframe
                    fallback active for {failedGlbModels.join(", ")}.
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="retry-failed-glb-btn"
                  disabled={glbRetryCount >= MAX_GLB_RETRIES}
                  onClick={() => retryFailedGlbsRef.current()}
                  className="rounded-lg border border-amber-400/50 bg-amber-500/20 px-2.5 py-1 text-[10px] font-bold uppercase text-amber-100 hover:bg-amber-500/30 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {glbRetryCount >= MAX_GLB_RETRIES
                    ? `Retry Limit Reached (${glbRetryCount}/${MAX_GLB_RETRIES})`
                    : `Retry Failed Assets (${glbRetryCount}/${MAX_GLB_RETRIES})`}
                </button>
              </div>
            )}

            {/* Interactive Room Hotspots Bar at Bottom of 3D Viewport (2D cards render stations inline) */}
            {renderMode === "3d" && (
              <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2">
                <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950/90 p-1.5 backdrop-blur-md">
                  <span className="px-2 text-[10px] font-black uppercase tracking-wider text-slate-400">
                    Room Stations:
                  </span>
                  {activeDestination.hotspots.map((hs) => {
                    const isHsActive = activeHotspotId === hs.id;
                    return (
                      <button
                        key={hs.id}
                        type="button"
                        data-testid={`room-hotspot-${hs.id}`}
                        aria-pressed={isHsActive}
                        onClick={() =>
                          focusHotspotAction(hs.action, activeDestination.destination_key, hs.id)
                        }
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                          isHsActive
                            ? "bg-sky-500 text-slate-950 font-black"
                            : "bg-white/5 text-slate-200 hover:bg-white/15"
                        }`}
                      >
                        {hs.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Quick Staff Communication Bar for Active Room Lead */}
          {(() => {
            const isExecutiveChannel =
              activeDestination.destination_key === "executive_office" ||
              activeDestination.communication_channel_mode === "office_wide" ||
              activeDestination.lead_role_key === "owner";
            const isVacantChannel =
              !isExecutiveChannel &&
              (activeDestination.communication_channel_mode === "vacant" ||
                Boolean(activeDestination.staff_lead?.is_vacant));
            const isChatFocused = Boolean(focusedStationAction?.startsWith("chat_"));
            return (
              <div
                tabIndex={-1}
                className={`rounded-xl border bg-black/40 p-3.5 space-y-2.5 transition ${
                  isChatFocused ? "border-sky-400/70 ring-2 ring-sky-400/40" : "border-white/10"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      data-testid="department-channel-heading"
                      className="text-xs font-black uppercase tracking-wider text-sky-300"
                    >
                      {isExecutiveChannel
                        ? `Office-Wide Staff Room · ${activeDestination.staff_lead.name} (Command)`
                        : isVacantChannel
                          ? `Position Vacant · ${activeDestination.staff_lead.role_label}`
                          : `Direct Channel · ${activeDestination.staff_lead.name} (${activeDestination.staff_lead.role_label})`}
                    </span>
                    {isExecutiveChannel ? (
                      <span className="gx-mono rounded bg-emerald-950/70 border border-emerald-500/30 px-2 py-0.5 text-[10px] text-emerald-300">
                        {activeDestination.communication_thread_id || "room:staff"}
                      </span>
                    ) : isVacantChannel ? (
                      <span className="gx-mono rounded bg-amber-950/70 border border-amber-500/30 px-2 py-0.5 text-[10px] text-amber-300">
                        Vacant Seat
                      </span>
                    ) : (
                      <span className="gx-mono rounded bg-emerald-950/70 border border-emerald-500/30 px-2 py-0.5 text-[10px] text-emerald-300">
                        Mood {activeDestination.staff_lead.mood == null ? "not filed" : `${activeDestination.staff_lead.mood}%`}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-slate-400">
                    {activeDestination.staff_lead.specialty}
                  </span>
                </div>

                {activeDestination.recent_messages.length > 0 && (
                  <div className="max-h-24 overflow-y-auto space-y-1.5 rounded-lg border border-white/5 bg-slate-950/70 p-2.5 text-xs">
                    {activeDestination.recent_messages.slice(-2).map((m, idx) => (
                      <p key={m.id || idx} className="text-slate-300">
                        <span className="font-bold text-white">{m.sender}: </span>
                        {m.message}
                      </p>
                    ))}
                  </div>
                )}

                {isVacantChannel && (
                  <p
                    tabIndex={-1}
                    data-testid="vacant-staff-channel-notice"
                    className="rounded-lg border border-amber-500/30 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-200 focus:outline-none focus:ring-2 focus:ring-amber-400/70"
                  >
                    This department head role is vacant. Appoint an executive candidate via{" "}
                    <a href="/app/staff-market" className="font-bold underline hover:text-white">
                      Staff Market
                    </a>{" "}
                    before initiating direct staff dialogue.
                  </p>
                )}

                <div className="flex gap-2">
                  <input
                    type="text"
                    data-testid="department-staff-chat-input"
                    disabled={isVacantChannel}
                    value={staffMessageText}
                    onChange={(e) => setStaffMessageText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !isVacantChannel)
                        handleSendStaffChat(activeDestination.lead_role_key);
                    }}
                    placeholder={
                      isExecutiveChannel
                        ? "Broadcast executive directive to appointed senior staff in room:staff…"
                        : isVacantChannel
                          ? "Direct line unavailable while position is vacant…"
                          : `Issue directive or ask ${activeDestination.staff_lead.name} about ${activeDestination.short_label}…`
                    }
                    className="flex-1 rounded-lg border border-white/15 bg-slate-950/90 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none disabled:opacity-50"
                  />
                  <button
                    type="button"
                    data-testid="department-staff-chat-send"
                    disabled={isVacantChannel || sendingChat || !staffMessageText.trim()}
                    onClick={() => handleSendStaffChat(activeDestination.lead_role_key)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/50 bg-sky-500/20 px-3.5 py-1.5 text-xs font-bold uppercase text-sky-200 hover:bg-sky-500/30 disabled:opacity-50"
                  >
                    <Send size={12} />
                    <span>{sendingChat ? "…" : isExecutiveChannel ? "Broadcast" : "Send"}</span>
                  </button>
                </div>
              </div>
            );
          })()}
        </div>

        {/* Right 5 cols: Contextual Department Inspector & Decision Execution Panel */}
        <div
          data-testid={`department-inspector-${activeDestination.destination_key}`}
          className="lg:col-span-5 flex flex-col justify-between rounded-2xl border border-white/15 bg-slate-950/80 p-4 sm:p-5 space-y-4 max-h-[640px] overflow-y-auto"
        >
          <div className="space-y-4">
            {/* Department Header */}
            <div className="border-b border-white/10 pb-3">
              <div className="flex items-center justify-between">
                <span
                  className="text-[11px] font-black uppercase tracking-wider"
                  style={{ color: activeDestination.accent_color }}
                >
                  {activeDestination.label}
                </span>
                <span className="gx-mono text-[11px] text-slate-400">
                  Station: {activeHotspot?.label || "Overview"}
                  {activeHotspot ? ` · ${activeHotspot.action.replace(/_/g, " ")}` : ""}
                </span>
              </div>
              <h3 className="mt-1 text-lg font-black text-white">
                {rpt.title || activeDestination.subtitle}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">{rpt.summary}</p>
            </div>

            {/* Phase 2.4 Staff Relationship Health Inspector Card */}
            {activeDestination.relationship && (
              <div
                data-testid={`relationship-card-${activeDestination.destination_key}`}
                className="rounded-xl border border-white/10 bg-black/40 p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Users size={12} className="text-sky-400" />
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-200">
                      Executive Relationship ·{" "}
                      {activeDestination.relationship.participant_a_type === "owner"
                        ? activeDestination.relationship.participant_b_name
                        : activeDestination.relationship.participant_a_name}
                    </span>
                  </div>
                  <span className="rounded-full bg-sky-950/80 border border-sky-400/40 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                    {activeDestination.relationship.status_label}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[10px]">
                  <div>
                    <div className="flex justify-between text-slate-400 mb-0.5">
                      <span>Trust</span>
                      <span className="text-emerald-300 font-bold">
                        {activeDestination.relationship.trust}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full"
                        style={{ width: `${activeDestination.relationship.trust}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-slate-400 mb-0.5">
                      <span>Respect</span>
                      <span className="text-sky-300 font-bold">
                        {activeDestination.relationship.respect}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-sky-500 rounded-full"
                        style={{ width: `${activeDestination.relationship.respect}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-slate-400 mb-0.5">
                      <span>Affinity</span>
                      <span className="text-purple-300 font-bold">
                        {activeDestination.relationship.affinity}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-purple-500 rounded-full"
                        style={{ width: `${activeDestination.relationship.affinity}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-slate-400 mb-0.5">
                      <span>Tension</span>
                      <span
                        className={`font-bold ${activeDestination.relationship.tension >= 50 ? "text-rose-400" : "text-amber-300"}`}
                      >
                        {activeDestination.relationship.tension}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${activeDestination.relationship.tension >= 50 ? "bg-rose-500" : "bg-amber-500"}`}
                        style={{ width: `${activeDestination.relationship.tension}%` }}
                      />
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-1.5 pt-1 text-[9px] text-slate-300 border-t border-white/5">
                  <div className="rounded bg-white/5 px-1.5 py-1">
                    <span className="block text-slate-500">Alignment</span>
                    <b className="gx-mono text-emerald-300">
                      {activeDestination.relationship.alignment ??
                        activeDestination.relationship.metadata?.alignment ??
                        70}
                      %
                    </b>
                  </div>
                  <div className="rounded bg-white/5 px-1.5 py-1">
                    <span className="block text-slate-500">Autonomy</span>
                    <b className="gx-mono text-sky-300">
                      {activeDestination.relationship.autonomy ??
                        activeDestination.relationship.metadata?.autonomy ??
                        78}
                      %
                    </b>
                  </div>
                  <div className="rounded bg-white/5 px-1.5 py-1">
                    <span className="block text-slate-500">Loyalty</span>
                    <b className="gx-mono text-purple-300">
                      {activeDestination.relationship.loyalty ??
                        activeDestination.relationship.metadata?.loyalty ??
                        72}
                      %
                    </b>
                  </div>
                  <div className="rounded bg-white/5 px-1.5 py-1">
                    <span className="block text-slate-500">Culture Fit</span>
                    <b className="gx-mono text-amber-300">
                      {activeDestination.relationship.culture_alignment ??
                        activeDestination.relationship.metadata?.culture_alignment ??
                        72}
                      %
                    </b>
                  </div>
                </div>
              </div>
            )}

            {/* Phase 2.4 Departmental Directives Card */}
            <div
              data-testid={`department-directives-${activeDestination.destination_key}`}
              className="rounded-xl border border-sky-500/20 bg-sky-950/20 p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Activity size={12} className="text-sky-400" />
                  <span className="text-[11px] font-black uppercase tracking-wider text-sky-300">
                    Active Directives ({activeDestination.active_directives?.length || 0})
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="open-dispatch-directive-button"
                  onClick={() => setShowDirectiveModal(true)}
                  className="rounded border border-sky-400/40 bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-200 hover:bg-sky-500/30"
                >
                  + Issue Directive
                </button>
              </div>
              {(activeDestination.active_directives?.length || 0) === 0 ? (
                <p className="text-[10px] text-slate-400 italic">
                  No active directives for this department.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {activeDestination.active_directives?.map((dir) => (
                    <div
                      key={dir.id}
                      className="rounded-lg border border-white/10 bg-black/40 p-2 text-[11px] space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-white">{dir.title}</span>
                        <span className="rounded bg-sky-900/60 px-1.5 py-0.2 text-[9px] font-bold text-sky-300 uppercase">
                          Target Day {dir.deadline_day}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-300 leading-snug">{dir.instruction}</p>
                      {dir.acknowledgement_text && (
                        <p className="text-[9px] text-slate-400 italic bg-white/5 rounded p-1">
                          "{dir.acknowledgement_text}"
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Phase 2.4 Living World Department Events */}
            {(activeDestination.active_events?.length || 0) > 0 && (
              <div
                data-testid={`department-events-${activeDestination.destination_key}`}
                className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Sparkles size={12} className="text-indigo-400" />
                    <span className="text-[11px] font-black uppercase tracking-wider text-indigo-300">
                      Living Club Events ({activeDestination.active_events?.length || 0})
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400">Authoritative</span>
                </div>
                <div className="space-y-2">
                  {activeDestination.active_events?.map((ev) => (
                    <div
                      key={ev.id}
                      data-testid={`department-event-${ev.id}`}
                      className="rounded-lg border border-white/10 bg-black/50 p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white">{ev.title}</span>
                        <span
                          className={`rounded px-1.5 py-0.2 text-[9px] font-black uppercase ${
                            ev.severity === "critical"
                              ? "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                              : ev.severity === "important"
                                ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                                : "bg-slate-700/40 text-slate-300"
                          }`}
                        >
                          {ev.severity}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed">{ev.description}</p>
                      {ev.actions?.length > 0 && (
                        <div className="flex items-center justify-end gap-1.5 pt-1">
                          {ev.actions.map((act) => (
                            <button
                              key={act.key}
                              type="button"
                              data-testid={`event-action-${ev.id}-${act.key}`}
                              disabled={Boolean(busyEventId)}
                              onClick={() => handleResolveEvent(ev.id, act.key)}
                              className={`rounded px-2.5 py-1 text-[10px] font-bold uppercase transition ${
                                act.style === "primary"
                                  ? "border border-indigo-500/50 bg-indigo-600/30 text-indigo-200 hover:bg-indigo-600/50"
                                  : "border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                              }`}
                            >
                              {busyEventId === `${ev.id}:${act.key}` ? "…" : act.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Department-Specific Actionable Decisions Queue */}
            {openDeptDecisions.length > 0 && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-950/20 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black uppercase tracking-wider text-amber-300">
                    Pending Owner Sign-Off ({openDeptDecisions.length})
                  </span>
                  <span className="text-[10px] text-slate-400">Persisted World-Day Action</span>
                </div>
                {openDeptDecisions.map((dec) => {
                  const busyApp = busyDecisionId === `${dec.decision_id}:approve`;
                  const busyRej = busyDecisionId === `${dec.decision_id}:reject`;
                  return (
                    <div
                      key={dec.decision_id}
                      data-testid={`room-decision-${dec.decision_id}`}
                      className="rounded-lg border border-white/10 bg-black/50 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white">{dec.title}</span>
                        <span className="gx-mono text-[11px] font-bold text-amber-300">
                          {dec.cost_gtex > 0 ? `${fmt(dec.cost_gtex)} GTEX` : "0 GTEX"}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed">{dec.summary}</p>
                      <p className="text-[10px] font-semibold text-emerald-300">
                        {dec.effects_preview}
                      </p>
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={Boolean(busyDecisionId)}
                          onClick={() => handleExecuteDecision(dec, "reject")}
                          className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-950/40 px-2.5 py-1 text-[10px] font-bold uppercase text-rose-200 hover:bg-rose-900/50"
                        >
                          <XCircle size={11} />
                          <span>{busyRej ? "…" : "Reject"}</span>
                        </button>
                        <button
                          type="button"
                          data-testid={`room-approve-${dec.decision_id}`}
                          disabled={Boolean(busyDecisionId)}
                          onClick={() => handleExecuteDecision(dec, "approve")}
                          className="inline-flex items-center gap-1 rounded border border-emerald-500/50 bg-emerald-600/30 px-3 py-1 text-[10px] font-black uppercase text-emerald-200 hover:bg-emerald-600/50"
                        >
                          <CheckCircle2 size={11} />
                          <span>{busyApp ? "Executing…" : "Approve & Execute"}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 1. EXECUTIVE OFFICE VIEW */}
            {activeDestination.destination_key === "executive_office" && (
              <div className="space-y-3.5" data-testid="room-panel-executive-office">
                <MatchdayDecisionCard decision={activeDestination.matchday_decision} />
                <div
                  tabIndex={-1}
                  data-testid="executive-briefing-summary"
                  className={`grid grid-cols-2 gap-2.5 rounded-xl transition focus:outline-none focus:ring-2 focus:ring-emerald-400/70 ${
                    focusedStationAction === "inspect_briefing"
                      ? "ring-2 ring-emerald-400/60 p-1"
                      : ""
                  }`}
                >
                  <div className="rounded-lg border border-white/10 bg-black/40 p-2.5">
                    <p className="text-[10px] uppercase font-bold text-slate-400">Club Treasury</p>
                    <p className="gx-mono text-sm font-black text-white mt-0.5">
                      {fmt(rpt.financial_position?.cash_gtex ?? hub.club.cash_gtex)} GTEX
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-black/40 p-2.5">
                    <p className="text-[10px] uppercase font-bold text-slate-400">
                      Squad Availability
                    </p>
                    <p className="gx-mono text-sm font-black text-emerald-300 mt-0.5">
                      {rpt.squad_condition_and_availability?.available_players ?? 0}/
                      {rpt.squad_condition_and_availability?.squad_size ?? 0} Fit
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-black/40 p-2.5">
                    <p className="text-[10px] uppercase font-bold text-slate-400">
                      Stadium Capacity
                    </p>
                    <p className="gx-mono text-sm font-black text-sky-300 mt-0.5">
                      {rpt.stadium_and_campus_operations?.operational_stadium_capacity == null
                        ? "Not filed"
                        : `${fmt(rpt.stadium_and_campus_operations.operational_stadium_capacity)} Seats`}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-black/40 p-2.5">
                    <p className="text-[10px] uppercase font-bold text-slate-400">Recent Record</p>
                    <p className="gx-mono text-sm font-black text-amber-300 mt-0.5">
                      {rpt.recent_match_performance?.wins ?? 0}W-
                      {rpt.recent_match_performance?.draws ?? 0}D-
                      {rpt.recent_match_performance?.losses ?? 0}L
                    </p>
                  </div>
                </div>

                {/* Urgent Risks */}
                <div
                  tabIndex={-1}
                  data-testid="executive-urgent-risks"
                  className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-3 space-y-2 focus:outline-none focus:ring-2 focus:ring-rose-400/70"
                >
                  <p className="text-[10px] font-black uppercase tracking-wider text-rose-300 flex items-center gap-1.5">
                    <ShieldAlert size={13} />
                    <span>Executive Risk Watchlist ({(rpt.urgent_risks || []).length})</span>
                  </p>
                  {(rpt.urgent_risks || []).length === 0 ? (
                    <p className="text-[11px] text-emerald-300">
                      No acute strategic or financial risks flagged today.
                    </p>
                  ) : (
                    (rpt.urgent_risks || []).map((r: any) => (
                      <div
                        key={r.risk_id}
                        className="rounded border border-white/10 bg-black/40 p-2 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-white">{r.title}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setCameraMode("room");
                              setActiveDestKey(r.department);
                            }}
                            className="text-[10px] font-bold uppercase text-sky-300 hover:underline"
                          >
                            Open Wing
                          </button>
                        </div>
                        <p className="text-[11px] text-slate-300 mt-0.5">{r.detail}</p>
                      </div>
                    ))
                  )}
                </div>

                {/* Boardroom Dilemma + Cross-Departmental Decisions */}
                <div
                  tabIndex={-1}
                  data-testid="executive-pending-decisions"
                  className={`space-y-3 rounded-xl transition focus:outline-none focus:ring-2 focus:ring-amber-400/70 ${
                    focusedStationAction === "inspect_decisions"
                      ? "ring-2 ring-amber-400/60 p-1.5"
                      : ""
                  }`}
                >
                  {dilemma && dilemma.status === "open" && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-950/20 p-3 space-y-2">
                      <p className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                        Boardroom Dilemma · {dilemma.title}
                      </p>
                      <p className="text-[11px] text-slate-300">{dilemma.conflict_summary}</p>
                      <div className="space-y-1.5 pt-1">
                        {dilemma.choices.map((ch) => (
                          <button
                            key={ch.choice_id}
                            type="button"
                            disabled={Boolean(busyAction)}
                            onClick={() => handleResolveDilemma(ch.choice_id)}
                            className="w-full rounded-lg border border-white/15 bg-black/50 p-2 text-left hover:border-amber-400/60"
                          >
                            <div className="flex items-center justify-between text-xs font-bold text-white">
                              <span>{ch.label}</span>
                              <span className="text-[10px] text-emerald-300">
                                {ch.effects_preview}
                              </span>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {allOpenDeptDecisions.length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                        Cross-Departmental Decisions Queue ({allOpenDeptDecisions.length})
                      </p>
                      {allOpenDeptDecisions.map((dec) => (
                        <div
                          key={dec.decision_id}
                          className="rounded-lg border border-white/10 bg-black/40 p-2.5 flex items-center justify-between gap-2"
                        >
                          <div>
                            <p className="text-xs font-bold text-white">{dec.title}</p>
                            <p className="text-[10px] text-slate-400">
                              {dec.staff_name} ·{" "}
                              {dec.cost_gtex > 0 ? `${fmt(dec.cost_gtex)} GTEX` : "No Fee"}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setCameraMode("room");
                                setActiveDestKey(dec.department);
                              }}
                              className="rounded border border-white/15 px-2 py-1 text-[10px] font-bold text-slate-300 hover:bg-white/10"
                            >
                              Room
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busyDecisionId)}
                              onClick={() => handleExecuteDecision(dec, "approve")}
                              className="rounded border border-emerald-500/50 bg-emerald-600/30 px-2.5 py-1 text-[10px] font-black uppercase text-emerald-200 hover:bg-emerald-600/50"
                            >
                              Approve
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : !(dilemma && dilemma.status === "open") ? (
                    <div className="rounded-xl border border-white/10 bg-black/40 p-3">
                      <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                        Boardroom &amp; Executive Decisions
                      </p>
                      <p className="mt-1 text-xs text-emerald-300">
                        All open boardroom dilemmas and cross-departmental decisions are resolved
                        for today.
                      </p>
                    </div>
                  ) : null}
                </div>

                {/* Persistent Operational Timeline */}
                <div className="space-y-1.5 pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <History size={12} />
                      <span>Persistent Club Operational Log</span>
                    </p>
                    <button
                      type="button"
                      data-testid="executive-open-timeline-btn"
                      onClick={() =>
                        focusHotspotAction(
                          "inspect_timeline",
                          "executive_office",
                          "world_chronometer",
                        )
                      }
                      className="rounded border border-purple-400/40 bg-purple-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-purple-200 hover:bg-purple-500/30"
                    >
                      Open Timeline Drawer
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {(Array.isArray(hub.operational_timeline) ? hub.operational_timeline : [])
                      .slice(0, 8)
                      .map((ev) => (
                        <div
                          key={ev.id}
                          className="rounded border border-white/5 bg-black/30 px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="flex items-center justify-between text-[10px] text-slate-400">
                            <span className="font-bold text-sky-300 uppercase">{ev.title}</span>
                            <span>Day {ev.world_day}</span>
                          </div>
                          <p className="text-slate-300 mt-0.5">{ev.detail}</p>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            )}

            {/* 2. MANAGER'S OFFICE VIEW */}
            {activeDestination.destination_key === "managers_office" && (
              <div className="space-y-3.5" data-testid="room-panel-managers-office">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-lg border border-white/10 bg-black/40 p-2.5">
                    <p className="text-[10px] uppercase font-bold text-slate-400">Team Strength</p>
                    <p className="gx-mono text-sm font-black text-sky-300 mt-0.5">
                      {rpt.first_team_performance?.team_strength != null
                        ? `${rpt.first_team_performance.team_strength} OVR`
                        : "DATA UNAVAILABLE"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-black/40 p-2.5">
                    <p className="text-[10px] uppercase font-bold text-slate-400">
                      Dressing Room Morale
                    </p>
                    <p className="gx-mono text-sm font-black text-emerald-300 mt-0.5">
                      {rpt.player_morale?.avg_morale != null
                        ? `${rpt.player_morale.avg_morale}%`
                        : "DATA UNAVAILABLE"}
                    </p>
                  </div>
                </div>
                <MatchdayDecisionCard decision={activeDestination.matchday_decision} />

                {/* Tactical Mentality Control & Manager Authority Split */}
                {(() => {
                  const tacticalAuthority =
                    activeDestination.tactical_authority || hub.club.manager_tactical_authority;
                  const ownerReq = String(
                    tacticalAuthority?.owner_requested_mentality ||
                      hub.club.owner_requested_mentality ||
                      hub.club.mentality ||
                      "balanced",
                  );
                  const effectiveMentality = String(
                    tacticalAuthority?.effective_mentality ||
                      hub.club.effective_matchday_mentality ||
                      hub.club.mentality ||
                      "balanced",
                  );
                  const decisionStatus = String(
                    tacticalAuthority?.decision_status ||
                      hub.club.manager_decision_status ||
                      "aligned",
                  );
                  const decisionReasoning = String(
                    tacticalAuthority?.reasoning || hub.club.manager_decision_reasoning || "",
                  ).trim();
                  const statusTone =
                    decisionStatus === "rejected"
                      ? "border-rose-500/40 bg-rose-950/40 text-rose-200"
                      : decisionStatus === "modified"
                        ? "border-amber-500/40 bg-amber-950/40 text-amber-200"
                        : "border-emerald-500/40 bg-emerald-950/40 text-emerald-200";
                  return (
                    <div
                      tabIndex={-1}
                      data-testid="manager-tactical-panel"
                      className={`rounded-xl border bg-black/40 p-3 space-y-2.5 transition focus:outline-none focus:ring-2 focus:ring-sky-400/70 ${
                        focusedStationAction === "set_mentality"
                          ? "border-sky-400/70 ring-2 ring-sky-400/50"
                          : "border-white/10"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[10px] font-black uppercase tracking-wider text-sky-300">
                          Tactical Mentality Authority
                        </p>
                        <span
                          data-testid="manager-tactical-decision"
                          className={`gx-mono rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${statusTone}`}
                        >
                          Decision: {decisionStatus.replace("_", " ")}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="rounded-lg border border-white/10 bg-slate-950/80 px-2.5 py-1.5">
                          <span className="block text-[9px] font-bold uppercase text-slate-400">
                            Owner Requested
                          </span>
                          <span
                            data-testid="owner-requested-mentality"
                            className="gx-mono font-black uppercase text-slate-100"
                          >
                            {ownerReq}
                          </span>
                        </div>
                        <div className="rounded-lg border border-sky-500/30 bg-sky-950/30 px-2.5 py-1.5">
                          <span className="block text-[9px] font-bold uppercase text-sky-300">
                            Effective Matchday
                          </span>
                          <span
                            data-testid="effective-matchday-mentality"
                            className="gx-mono font-black uppercase text-white"
                          >
                            {effectiveMentality}
                          </span>
                        </div>
                      </div>
                      {decisionReasoning && (
                        <p
                          data-testid="manager-tactical-reasoning"
                          className="rounded-lg border border-white/5 bg-slate-950/60 px-2.5 py-1.5 text-[11px] leading-relaxed text-slate-300"
                        >
                          {decisionReasoning}
                        </p>
                      )}
                      <div className="grid grid-cols-3 gap-2">
                        {(["defensive", "balanced", "attacking"] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            data-testid={`set-mentality-${m}`}
                            disabled={Boolean(busyAction)}
                            onClick={() => handleSetMentality(m)}
                            className={`rounded-lg border py-1.5 text-[11px] font-black uppercase transition ${
                              ownerReq === m
                                ? "border-sky-400 bg-sky-500/30 text-white"
                                : "border-white/10 bg-slate-900 text-slate-400 hover:text-white"
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                      <p className="text-[10px] text-slate-400">
                        Non-binding Owner preference — live match coaching &amp; substitutions
                        remain strictly under First-Team Manager authority.
                      </p>
                    </div>
                  );
                })()}

                {/* Squad Readiness & Matchday Preparation */}
                <div
                  tabIndex={-1}
                  data-testid="manager-squad-readiness"
                  className="rounded-xl border border-white/10 bg-black/40 p-3 space-y-2 focus:outline-none focus:ring-2 focus:ring-sky-400/70"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-black uppercase tracking-wider text-sky-300">
                      Squad Readiness &amp; Matchday Prep
                    </p>
                    <span className="gx-mono text-[10px] text-slate-300">
                      Shape: {rpt.tactical_and_squad_concerns?.formation || "Not filed"} · XI{" "}
                      {rpt.fitness_and_selection?.starting_xi_count ?? "—"}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center text-[10px]">
                    <div className="rounded border border-white/10 bg-slate-950/70 p-1.5">
                      <span className="block text-slate-400">Fit Available</span>
                      <span className="gx-mono font-black text-emerald-300">
                        {rpt.fitness_and_selection?.available_count ?? 0}
                      </span>
                    </div>
                    <div className="rounded border border-white/10 bg-slate-950/70 p-1.5">
                      <span className="block text-slate-400">Avg Fitness</span>
                      <span className="gx-mono font-black text-sky-300">
                        {rpt.fitness_and_selection?.avg_fitness == null ? "—" : `${rpt.fitness_and_selection.avg_fitness}%`}
                      </span>
                    </div>
                    <div className="rounded border border-white/10 bg-slate-950/70 p-1.5">
                      <span className="block text-slate-400">Injured Out</span>
                      <span className="gx-mono font-black text-rose-300">
                        {rpt.fitness_and_selection?.unavailable_injured_count ?? 0}
                      </span>
                    </div>
                  </div>
                  {rpt.upcoming_match_preparation?.next_fixture ? (
                    <p className="text-[11px] text-slate-300">
                      Next Fixture:{" "}
                      <span className="font-bold text-white">
                        {rpt.upcoming_match_preparation.next_fixture.home_name} vs{" "}
                        {rpt.upcoming_match_preparation.next_fixture.away_name}
                      </span>
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-400">
                      Training preparation active · No scheduled fixture awaiting kickoff.
                    </p>
                  )}
                  {(rpt.tactical_and_squad_concerns?.thin_positions || []).length > 0 && (
                    <p className="text-[10px] text-amber-300">
                      Depth alert: {rpt.tactical_and_squad_concerns.thin_positions.join(", ")}
                    </p>
                  )}
                </div>

                {/* Matchday Win Bonus Pledge */}
                <div
                  tabIndex={-1}
                  data-testid="manager-matchday-prep"
                  className={`rounded-xl border bg-black/40 p-3 space-y-2 transition focus:outline-none focus:ring-2 focus:ring-amber-400/70 ${
                    focusedStationAction === "pledge_win_bonus"
                      ? "border-amber-400/70 ring-2 ring-amber-400/50"
                      : "border-white/10"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                      Pledge Matchday Win Bonus
                    </p>
                    <span className="gx-mono text-[10px] text-emerald-300">
                      Active Pledge:{" "}
                      {fmt(rpt.upcoming_match_preparation?.pledged_win_bonus_gtex ?? 0)} GTEX
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={100}
                      max={10000}
                      step={50}
                      value={winBonusAmount}
                      onChange={(e) =>
                        setWinBonusAmount(Math.max(100, Number(e.target.value) || 100))
                      }
                      className="w-28 rounded-lg border border-white/15 bg-slate-950 px-2.5 py-1 text-xs text-white"
                    />
                    <button
                      type="button"
                      data-testid="room-pledge-win-bonus-btn"
                      disabled={busyAction === "win-bonus"}
                      onClick={handlePledgeWinBonus}
                      className="flex-1 rounded-lg border border-amber-400/50 bg-amber-500/20 py-1.5 text-[11px] font-black uppercase text-amber-200 hover:bg-amber-500/30"
                    >
                      {busyAction === "win-bonus"
                        ? "Pledging…"
                        : `Pledge ${fmt(winBonusAmount)} GTEX Bonus`}
                    </button>
                  </div>
                </div>

                {/* Squad Leaders & Low Morale Concerns */}
                <div className="rounded-xl border border-white/10 bg-black/40 p-3 space-y-2">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                    First-Team Dressing Room Leaders
                  </p>
                  <div className="space-y-1.5">
                    {(rpt.player_morale?.dressing_room_leaders || []).map((p: any) => (
                      <div key={p.id} className="flex items-center justify-between text-xs">
                        <span className="font-bold text-white">
                          {p.name} <span className="text-slate-400">({p.position})</span>
                        </span>
                        <span className="gx-mono text-[11px] text-emerald-300">
                          OVR {p.rating} · Morale {p.morale}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 3. GENERAL MANAGER'S OFFICE VIEW */}
            {activeDestination.destination_key === "general_managers_office" && (
              <div className="space-y-3.5" data-testid="room-panel-general-managers-office">
                <div
                  tabIndex={-1}
                  data-testid="gm-delegation-panel"
                  className={`rounded-xl border bg-black/40 p-3 space-y-2 transition focus:outline-none focus:ring-2 focus:ring-purple-400/70 ${
                    focusedStationAction === "configure_delegation"
                      ? "border-purple-400/70 ring-2 ring-purple-400/50"
                      : "border-white/10"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] font-black uppercase tracking-wider text-purple-300 flex items-center gap-1.5">
                      <Sliders size={12} />
                      <span>Executive Delegation Policy</span>
                    </p>
                    <button
                      type="button"
                      data-testid="gm-open-directive-btn"
                      onClick={() => {
                        setDirectiveObjectiveKey("");
                        setShowDirectiveModal(true);
                      }}
                      className="rounded border border-purple-400/40 bg-purple-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-purple-200 hover:bg-purple-500/30"
                    >
                      + Admin Directive
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(["hands_on", "balanced", "delegating"] as const).map((style) => {
                      const currentStyle =
                        rpt.administrative_matters?.delegation_policy?.mode ||
                        rpt.administrative_matters?.delegation_policy?.delegation_style ||
                        "balanced";
                      return (
                        <button
                          key={style}
                          type="button"
                          data-testid={`set-delegation-${style}`}
                          disabled={Boolean(busyAction)}
                          onClick={() => handleUpdateDelegation(style)}
                          className={`rounded-lg border py-1.5 text-[10px] font-black uppercase transition ${
                            currentStyle === style
                              ? "border-purple-400 bg-purple-500/30 text-white"
                              : "border-white/10 bg-slate-900 text-slate-400 hover:text-white"
                          }`}
                        >
                          {style.replace("_", " ")}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Executive Staffing Directory & Vacancies */}
                <div
                  tabIndex={-1}
                  data-testid="gm-staffing-overview"
                  className="rounded-xl border border-white/10 bg-black/40 p-3 space-y-2 focus:outline-none focus:ring-2 focus:ring-purple-400/70"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                      <Users size={12} />
                      <span>Executive Staffing &amp; Organization</span>
                    </p>
                    <a
                      href="/app/staff-market"
                      className="text-[10px] font-bold uppercase text-purple-300 hover:underline"
                    >
                      Hire / Staff Market
                    </a>
                  </div>
                  <div className="space-y-1.5">
                    {(rpt.staff_and_organisation?.executive_team || []).map((member: any) => {
                      const isVacant = Boolean(member.is_vacant);
                      return (
                        <div
                          key={member.role_key}
                          className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-slate-950 px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-bold text-white">{member.name}</p>
                            <p className="text-[10px] text-slate-400">
                              {member.role_label}
                              {!isVacant && member.mood != null ? ` · Mood ${member.mood}%` : ""}
                            </p>
                          </div>
                          {isVacant ? (
                            <a
                              href={`/app/staff-market?role=${encodeURIComponent(member.role_key)}`}
                              data-testid={`appoint-staff-${member.role_key}`}
                              className="shrink-0 rounded border border-emerald-400/40 bg-emerald-500/20 px-2 py-0.5 text-[9px] font-black uppercase text-emerald-200 hover:bg-emerald-500/30"
                            >
                              Appoint
                            </a>
                          ) : (
                            <button
                              type="button"
                              data-testid={`dismiss-staff-${member.role_key}`}
                              disabled={Boolean(busyAction)}
                              onClick={() => handleDismissStaffMember(member.role_key, member.name)}
                              className="shrink-0 rounded border border-rose-400/40 bg-rose-500/15 px-2 py-0.5 text-[9px] font-bold uppercase text-rose-200 hover:bg-rose-500/30 disabled:opacity-40"
                            >
                              Release
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Core Club Facility Upgrades */}
                <div className="rounded-xl border border-white/10 bg-black/40 p-3 space-y-2">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                    <Hammer size={12} />
                    <span>Core Club Infrastructure Levels</span>
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {Object.entries(rpt.club_operations?.facility_levels || {}).map(
                      ([kind, lvl]) => (
                        <div
                          key={kind}
                          className="flex items-center justify-between rounded-lg border border-white/10 bg-slate-950 p-2"
                        >
                          <div>
                            <p className="text-[11px] font-bold uppercase text-white">{kind}</p>
                            <p className="gx-mono text-[10px] text-purple-300">
                              Level {String(lvl)}/5
                            </p>
                          </div>
                          <button
                            type="button"
                            data-testid={`upgrade-facility-${kind}`}
                            disabled={Number(lvl) >= 5 || Boolean(busyAction)}
                            onClick={() => handleUpgradeFacility(kind)}
                            className="rounded border border-purple-400/40 bg-purple-500/20 px-2 py-1 text-[10px] font-black uppercase text-purple-200 hover:bg-purple-500/30 disabled:opacity-40"
                          >
                            {Number(lvl) >= 5 ? "Max" : "Upgrade"}
                          </button>
                        </div>
                      ),
                    )}
                  </div>
                </div>

                {/* Campus Blueprint & Construction Progress */}
                <div
                  tabIndex={-1}
                  data-testid="campus-construction-projects"
                  className={`rounded-xl border bg-black/40 p-3 space-y-2 transition focus:outline-none focus:ring-2 focus:ring-amber-400/70 ${
                    focusedStationAction === "inspect_campus"
                      ? "border-amber-400/70 ring-2 ring-amber-400/50"
                      : "border-white/10"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                      Campus Projects &amp; Construction (
                      {rpt.club_operations?.operational_modules_count ?? 0} Built)
                    </p>
                    <a
                      href="/app/campus"
                      data-testid="open-campus-masterplan-link"
                      className="text-[10px] font-bold uppercase text-sky-300 hover:underline"
                    >
                      Campus Map
                    </a>
                  </div>
                  {(rpt.club_operations?.active_construction_projects || []).length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      No active campus builds underway. Commission new campus modules from the
                      Campus Masterplan or upgrade core facilities above.
                    </p>
                  ) : (
                    (rpt.club_operations?.active_construction_projects || []).map((proj: any) => (
                      <div
                        key={proj.instance_id}
                        className="flex items-center justify-between rounded-lg border border-white/10 bg-slate-950 p-2 text-xs"
                      >
                        <div>
                          <p className="font-bold text-white">{proj.name || proj.module_name}</p>
                          <p className="text-[10px] text-slate-400">
                            Stage {proj.stage_index}/{proj.total_stages}:{" "}
                            {proj.construction_stage_label || proj.stage}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => handleAdvanceCampusStage(proj.instance_id)}
                          className="rounded border border-amber-400/50 bg-amber-500/20 px-2.5 py-1 text-[10px] font-black uppercase text-amber-200 hover:bg-amber-500/30"
                        >
                          Advance Stage
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* 4. ACADEMY DEPARTMENT VIEW */}
            {activeDestination.destination_key === "academy_department" && (
              <div className="space-y-3.5" data-testid="room-panel-academy-department">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg border border-white/10 bg-black/40 p-2">
                    <p className="text-[9px] uppercase font-bold text-slate-400">Academy Lvl</p>
                    <p className="gx-mono text-sm font-black text-emerald-300">
                      Lvl {rpt.academy_development?.academy_facility_level ?? 1}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-black/40 p-2">
                    <p className="text-[9px] uppercase font-bold text-slate-400">Ceiling Bonus</p>
                    <p className="gx-mono text-sm font-black text-amber-300">
                      +
                      {rpt.academy_development?.campus_academy_ceiling_bonus ??
                        rpt.academy_development?.campus_ceiling_bonus ??
                        rpt.academy_development?.campus_regen_potential_bonus ??
                        0}{" "}
                      POT
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-black/40 p-2">
                    <p className="text-[9px] uppercase font-bold text-slate-400">Intake Quality</p>
                    <p className="gx-mono text-sm font-black text-sky-300">
                      +
                      {rpt.academy_development?.campus_intake_quality_pct ??
                        rpt.academy_development?.campus_youth_intake_quality_bonus ??
                        0}
                      %
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="commission-academy-intake-btn"
                  disabled={busyAction === "academy-intake"}
                  onClick={handleAcademyIntake}
                  className={`w-full rounded-xl border border-emerald-400/50 bg-emerald-500/20 py-2 text-xs font-black uppercase text-emerald-200 hover:bg-emerald-500/30 focus:outline-none focus:ring-2 focus:ring-emerald-400/70 ${
                    focusedStationAction === "commission_intake" ? "ring-2 ring-emerald-400/60" : ""
                  }`}
                >
                  {busyAction === "academy-intake"
                    ? "Scouting & Enrolling Regens…"
                    : `Commission New Youth Intake (${
                        rpt.intake_recommendations?.next_intake_cost_gtex == null &&
                        rpt.intake_recommendations?.intake_cost_gtex == null
                          ? "cost not filed"
                          : `${fmt(rpt.intake_recommendations?.next_intake_cost_gtex ?? rpt.intake_recommendations?.intake_cost_gtex)} GTEX`
                      })`}
                </button>

                <div
                  tabIndex={-1}
                  data-testid="academy-regen-pipeline"
                  className={`space-y-2 rounded-xl transition focus:outline-none focus:ring-2 focus:ring-amber-400/70 ${
                    focusedStationAction === "manage_regens" ? "ring-2 ring-amber-400/60 p-1.5" : ""
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                      Prospective Academy &amp; Regen Pipeline (
                      {(rpt.prospective_youth_players || []).length})
                    </p>
                    <span className="text-[10px] text-emerald-300">
                      Ready: {rpt.academy_development?.ready_for_senior_count ?? 0}
                    </span>
                  </div>
                  {(rpt.prospective_youth_players || []).length === 0 ? (
                    <p className="rounded-lg border border-white/10 bg-black/40 p-3 text-xs text-slate-400">
                      No youth intake regens currently enrolled. Commission a youth intake cohort
                      above to scout prospects.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {(rpt.prospective_youth_players || []).map((p: any) => (
                        <div
                          key={p.id}
                          className="rounded-lg border border-white/10 bg-black/40 p-2.5 flex items-center justify-between gap-2"
                        >
                          <div>
                            <p className="text-xs font-bold text-white">
                              {p.name}{" "}
                              <span className="text-[10px] text-slate-400">
                                ({p.position} · Age {p.age})
                              </span>
                            </p>
                            <p className="gx-mono text-[10px] text-emerald-300 mt-0.5">
                              OVR {p.rating} → POT {p.potential} (+
                              {p.headroom ?? Math.max(0, (p.potential || 0) - (p.rating || 0))}{" "}
                              Headroom) · Morale {p.morale}%
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              data-testid={`academy-extend-${p.id}`}
                              disabled={Boolean(busyAction)}
                              onClick={() => handleOfferYouthContract(p.id, p.name)}
                              className="rounded border border-sky-400/40 bg-sky-500/20 px-2 py-1 text-[9px] font-bold uppercase text-sky-200 hover:bg-sky-500/30"
                            >
                              Extend
                            </button>
                            {!["first_team", "senior"].includes(String(p.squad_status || "")) && (
                              <button
                                type="button"
                                data-testid={`academy-promote-${p.id}`}
                                disabled={Boolean(busyAction)}
                                onClick={() => handlePromoteYouthPlayer(p.id, p.name)}
                                className="rounded border border-emerald-400/40 bg-emerald-500/20 px-2 py-1 text-[9px] font-bold uppercase text-emerald-200 hover:bg-emerald-500/30"
                              >
                                Promote
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 5. MEDICAL DEPARTMENT VIEW */}
            {activeDestination.destination_key === "medical_department" && (
              <div className="space-y-3.5" data-testid="room-panel-medical-department">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg border border-white/10 bg-black/40 p-2">
                    <p className="text-[9px] uppercase font-bold text-slate-400">Heal Rate</p>
                    <p className="gx-mono text-sm font-black text-emerald-300">
                      {rpt.rehabilitation_status?.daily_injury_heal_days == null ? "—" : `${rpt.rehabilitation_status.daily_injury_heal_days}d / Tick`}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-black/40 p-2">
                    <p className="text-[9px] uppercase font-bold text-slate-400">Risk Reduction</p>
                    <p className="gx-mono text-sm font-black text-sky-300">
                      -{rpt.medical_facility_performance?.injury_reduction_pct ?? 0}%
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-black/40 p-2">
                    <p className="text-[9px] uppercase font-bold text-slate-400">Avg Fitness</p>
                    <p className="gx-mono text-sm font-black text-amber-300">
                      {rpt.squad_fitness_concerns?.avg_squad_fitness == null ? "—" : `${rpt.squad_fitness_concerns.avg_squad_fitness}%`}
                    </p>
                  </div>
                </div>

                {/* Active Rehabilitation & Recovery Protocols */}
                <div
                  tabIndex={-1}
                  data-testid="medical-rehabilitation-ward"
                  className={`rounded-xl border bg-black/40 p-3 space-y-2.5 transition focus:outline-none focus:ring-2 focus:ring-pink-400/70 ${
                    focusedStationAction === "run_conditioning"
                      ? "border-pink-400/70 ring-2 ring-pink-400/50"
                      : "border-white/10"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[10px] font-black uppercase tracking-wider text-rose-300 flex items-center gap-1.5">
                      <Activity size={12} />
                      <span>
                        Rehabilitation &amp; Recovery Protocols (
                        {(rpt.injured_players || []).length} Injured)
                      </span>
                    </p>
                    <button
                      type="button"
                      data-testid="run-medical-recovery-protocol-btn"
                      disabled={
                        busyAction === "medical-recovery-protocol" ||
                        Boolean(rpt.rehabilitation_status?.protocol_executed_today)
                      }
                      onClick={() =>
                        handleRunMedicalRecoveryProtocol(
                          Number(rpt.rehabilitation_status?.protocol_cost_gtex ?? 0),
                        )
                      }
                      className="rounded-lg border border-pink-400/50 bg-pink-500/20 px-2.5 py-1 text-[10px] font-black uppercase text-pink-200 hover:bg-pink-500/30 disabled:opacity-50"
                    >
                      {busyAction === "medical-recovery-protocol"
                        ? "Running Protocol…"
                        : rpt.rehabilitation_status?.protocol_executed_today
                          ? "Protocol Active Today"
                          : `Run Hydro & Cryo (${rpt.rehabilitation_status?.protocol_cost_gtex == null ? "cost not filed" : `${fmt(rpt.rehabilitation_status.protocol_cost_gtex)} GTEX`})`}
                    </button>
                  </div>
                  {(rpt.injured_players || []).length === 0 ? (
                    <p className="text-xs text-emerald-300">
                      No injured players are in the treatment room.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {(rpt.injured_players || []).map((inj: any) => (
                        <div
                          key={inj.id}
                          className="rounded-lg border border-rose-500/30 bg-rose-950/20 p-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between font-bold text-white">
                            <span>
                              {inj.name} ({inj.position})
                            </span>
                            <span className="gx-mono text-rose-300">
                              {inj.injured_days}d Injury
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-300 mt-0.5">
                            {inj.injury_type} · Est. Recovery:{" "}
                            <span className="font-bold text-emerald-300">
                              {inj.estimated_recovery_world_days} World Day(s)
                            </span>
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Workload Monitoring & Conditioning Watchlist */}
                <div
                  tabIndex={-1}
                  data-testid="medical-workload-watchlist"
                  className={`rounded-xl border bg-black/40 p-3 space-y-2 transition focus:outline-none focus:ring-2 focus:ring-amber-400/70 ${
                    focusedStationAction === "inspect_workloads"
                      ? "border-amber-400/70 ring-2 ring-amber-400/50"
                      : "border-white/10"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                      Workload &amp; Conditioning Watchlist (
                      {(rpt.players_requiring_special_attention || []).length})
                    </p>
                    <span className="gx-mono text-[10px] text-slate-400">
                      Recovery +{rpt.medical_facility_performance?.fatigue_recovery_pct ?? 0}%
                    </span>
                  </div>
                  {(rpt.players_requiring_special_attention || []).length === 0 ? (
                    <p className="text-xs text-emerald-300">
                      All monitored squad members are within safe conditioning and training load
                      thresholds.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {(rpt.players_requiring_special_attention || []).map((sp: any) => (
                        <div key={sp.id} className="flex items-center justify-between text-xs">
                          <span className="text-white font-semibold">
                            {sp.name} <span className="text-slate-400">({sp.workload_tier})</span>
                          </span>
                          <span className="gx-mono text-[11px] text-amber-300">
                            Fit {sp.fitness}% · {sp.workload_minutes}m
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 6. FINANCE & COMMERCIAL OFFICE VIEW */}
            {activeDestination.destination_key === "finance_commercial_office" && (
              <div className="space-y-3.5" data-testid="room-panel-finance-commercial-office">
                <div
                  tabIndex={-1}
                  data-testid="finance-matchday-economics"
                  className={`grid grid-cols-2 gap-2.5 rounded-xl transition focus:outline-none focus:ring-2 focus:ring-cyan-400/70 ${
                    focusedStationAction === "inspect_matchday_econ"
                      ? "ring-2 ring-cyan-400/60 p-1"
                      : ""
                  }`}
                >
                  <div className="rounded-lg border border-white/10 bg-black/40 p-2.5">
                    <p className="text-[10px] uppercase font-bold text-slate-400">
                      Treasury Balance
                    </p>
                    <p className="gx-mono text-sm font-black text-cyan-300 mt-0.5">
                      {fmt(rpt.current_club_balance?.cash_gtex ?? hub.club.cash_gtex)} GTEX
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-black/40 p-2.5">
                    <p className="text-[10px] uppercase font-bold text-slate-400">
                      Staff wage upkeep
                    </p>
                    <p className="gx-mono text-sm font-black text-rose-300 mt-0.5">
                      {fmt(
                        rpt.wage_obligations?.daily_staff_upkeep_fan_coin ??
                          rpt.wage_obligations?.total_daily_obligations_gtex ??
                          0,
                      )}{" "}
                      Fan Coin/d
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-black/40 p-2.5">
                    <p className="text-[10px] uppercase font-bold text-slate-400">Projected Gate</p>
                    <p className="gx-mono text-sm font-black text-emerald-300 mt-0.5">
                      {fmt(rpt.matchday_revenue?.projected_next_home_gate_gtex ?? 0)} GTEX
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-black/40 p-2.5">
                    <p className="text-[10px] uppercase font-bold text-slate-400">
                      Projected Attendance
                    </p>
                    <p className="gx-mono text-sm font-black text-amber-300 mt-0.5">
                      {fmt(rpt.matchday_revenue?.projected_next_home_attendance ?? 0)} /{" "}
                      {rpt.matchday_revenue?.operational_stadium_capacity == null
                        ? "Not filed"
                        : fmt(rpt.matchday_revenue.operational_stadium_capacity)}
                    </p>
                  </div>
                </div>

                {/* Sponsorship Contracts & Commercial Operations */}
                <div
                  tabIndex={-1}
                  data-testid="finance-sponsor-offers"
                  className={`rounded-xl border bg-black/40 p-3 space-y-2 transition focus:outline-none focus:ring-2 focus:ring-cyan-400/70 ${
                    focusedStationAction === "sign_sponsor"
                      ? "border-cyan-400/70 ring-2 ring-cyan-400/50"
                      : "border-white/10"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] font-black uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                      <Award size={12} />
                      <span>Commercial Sponsorship Desk</span>
                    </p>
                    <span className="gx-mono text-[10px] text-emerald-300">
                      Active: {(rpt.sponsor_income?.active_deals || []).length} (
                      {fmt(rpt.sponsor_income?.per_match_sponsor_income_gtex ?? 0)}/Match)
                    </span>
                  </div>
                  {(rpt.sponsor_income?.active_deals || []).length > 0 && (
                    <div className="space-y-1">
                      {(rpt.sponsor_income?.active_deals || []).map((deal: any, idx: number) => (
                        <div
                          key={deal.deal_id || deal.offer_id || idx}
                          className="flex items-center justify-between rounded border border-emerald-500/20 bg-emerald-950/15 px-2.5 py-1 text-[11px]"
                        >
                          <span className="font-semibold text-white">{deal.sponsor_name}</span>
                          <span className="gx-mono text-emerald-300">
                            {fmt(deal.per_match_gross)} GTX/m ·{" "}
                            {deal.matches_remaining ?? deal.matches_duration}m left
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-slate-400">
                    Sponsor offers are closed for club owners.
                  </p>
                </div>

                {/* Recent Authoritative Ledger Entries */}
                <div
                  tabIndex={-1}
                  className={`space-y-1.5 rounded-xl transition focus:outline-none focus:ring-2 focus:ring-cyan-400/70 ${
                    focusedStationAction === "inspect_ledger" ? "ring-2 ring-cyan-400/60 p-1.5" : ""
                  }`}
                  data-testid="finance-ledger-stream"
                >
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                    Authoritative Ledger Stream
                  </p>
                  {(rpt.recent_income_and_expenditure?.recent_ledger_entries || []).length === 0 ? (
                    <p className="rounded border border-white/10 bg-black/30 px-2.5 py-2 text-xs text-slate-400">
                      No ledger transactions recorded yet for this treasury account.
                    </p>
                  ) : (
                    <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                      {(rpt.recent_income_and_expenditure?.recent_ledger_entries || [])
                        .slice(0, 6)
                        .map((le: any) => (
                          <div
                            key={le.id}
                            className="flex items-center justify-between rounded border border-white/5 bg-black/30 px-2.5 py-1.5 text-[11px]"
                          >
                            <span className="truncate text-slate-300">
                              {le.memo || le.event_type}
                            </span>
                            <span className="gx-mono font-bold text-white">
                              {fmt(le.net_amount)} GTX
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      {/* Phase 2.4 Directive Dispatcher Modal */}
      {showDirectiveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div
            data-testid="directive-dispatcher-modal"
            className="w-full max-w-md rounded-2xl border border-sky-400/40 bg-slate-950 p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h4 className="text-sm font-black uppercase tracking-wider text-white">
                  Dispatch Department Directive
                </h4>
                <p className="text-[11px] text-slate-400">
                  Target: {activeDestination.label} ({activeDestination.staff_lead.name})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDirectiveModal(false)}
                className="rounded p-1 text-slate-400 hover:text-white"
              >
                <XCircle size={18} />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Directive Title
                </label>
                <input
                  type="text"
                  data-testid="directive-title-input"
                  value={directiveTitle}
                  onChange={(e) => setDirectiveTitle(e.target.value)}
                  placeholder="e.g. Prioritize Muscular Rehabilitation"
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Detailed Operational Instruction
                </label>
                <textarea
                  data-testid="directive-instruction-input"
                  value={directiveInstruction}
                  onChange={(e) => setDirectiveInstruction(e.target.value)}
                  rows={3}
                  placeholder="Outline expectations, resources, and specific milestones for this department..."
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Measurable Completion Objective
                </label>
                <select
                  data-testid="directive-objective-select"
                  value={directiveObjectiveKey}
                  onChange={(e) => setDirectiveObjectiveKey(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                >
                  <option value="">Select the exact outcome this directive must achieve</option>
                  {directiveObjectiveOptions.map((objective) => (
                    <option key={objective.key} value={objective.key}>
                      {objective.label}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                  The selected objective is the enforceable completion condition. The instruction
                  adds context; other improvements in the department do not count.
                </p>
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Target Deadline (World Days)
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={directiveDeadline}
                  onChange={(e) => setDirectiveDeadline(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setShowDirectiveModal(false)}
                className="rounded px-3 py-1.5 text-xs font-bold text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="submit-directive-button"
                onClick={handleIssueDirective}
                disabled={!directiveObjectiveKey}
                className="rounded-lg border border-sky-400/50 bg-sky-600/30 px-4 py-1.5 text-xs font-black uppercase text-sky-200 hover:bg-sky-600/50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Issue Directive
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Phase 2.4 Living World Timeline Slide-Over Drawer */}
      {showTimelineDrawer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
          <div
            tabIndex={-1}
            data-testid="living-world-timeline-drawer"
            onKeyDown={(e) => {
              if (e.key === "Escape") setShowTimelineDrawer(false);
            }}
            className="h-full w-full max-w-lg border-l border-white/15 bg-slate-950 p-6 shadow-2xl flex flex-col justify-between overflow-y-auto focus:outline-none focus:ring-2 focus:ring-purple-400/70"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <Activity size={16} className="text-purple-400" />
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-wider text-white">
                      Living Club World Timeline
                    </h3>
                    <p className="text-[10px] text-slate-400">
                      Unified events, departmental directives & relationship milestones
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="close-timeline-drawer"
                  onClick={() => setShowTimelineDrawer(false)}
                  className="rounded p-1 text-slate-400 hover:text-white"
                >
                  <XCircle size={18} />
                </button>
              </div>

              {/* Category Filter Pills (including culture) */}
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5" data-testid="timeline-category-filters">
                  {[
                    "all",
                    "executive",
                    "tactical",
                    "squad",
                    "academy",
                    "medical",
                    "financial",
                    "culture",
                  ].map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      data-testid={`timeline-filter-category-${cat}`}
                      onClick={() => {
                        setTimelineCategoryFilter(cat);
                        setTimelineOffset(0);
                      }}
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase transition ${
                        timelineCategoryFilter === cat
                          ? "bg-purple-600/30 border border-purple-400/50 text-purple-200"
                          : "bg-white/5 border border-white/10 text-slate-400 hover:text-white"
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                {/* Severity & Status Filters */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Severity
                    </span>
                    <div className="flex flex-wrap gap-1" data-testid="timeline-severity-filters">
                      {["all", "routine", "important", "critical"].map((sev) => (
                        <button
                          key={sev}
                          type="button"
                          data-testid={`timeline-filter-severity-${sev}`}
                          onClick={() => {
                            setTimelineSeverityFilter(sev);
                            setTimelineOffset(0);
                          }}
                          className={`rounded px-2 py-0.5 text-[9px] font-bold uppercase transition ${
                            timelineSeverityFilter === sev
                              ? "bg-sky-600/30 border border-sky-400/50 text-sky-200"
                              : "bg-white/5 border border-white/10 text-slate-400 hover:text-white"
                          }`}
                        >
                          {sev}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Status
                    </span>
                    <div className="flex flex-wrap gap-1" data-testid="timeline-status-filters">
                      {["all", "active", "resolved", "completed", "expired"].map((st) => (
                        <button
                          key={st}
                          type="button"
                          data-testid={`timeline-filter-status-${st}`}
                          onClick={() => {
                            setTimelineStatusFilter(st);
                            setTimelineOffset(0);
                          }}
                          className={`rounded px-2 py-0.5 text-[9px] font-bold uppercase transition ${
                            timelineStatusFilter === st
                              ? "bg-emerald-600/30 border border-emerald-400/50 text-emerald-200"
                              : "bg-white/5 border border-white/10 text-slate-400 hover:text-white"
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Unified Timeline Stream States */}
              {isTimelineLoading && !timelineResponse ? (
                <div
                  data-testid="living-timeline-loading"
                  className="rounded-xl border border-white/10 bg-black/40 p-6 text-center space-y-2"
                >
                  <RefreshCw size={16} className="animate-spin mx-auto text-purple-300" />
                  <p className="text-xs font-bold text-slate-300">Loading unified club timeline…</p>
                </div>
              ) : isTimelineError ? (
                <div
                  data-testid="living-timeline-error"
                  className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-center space-y-2.5"
                >
                  <p className="text-xs font-bold text-rose-200">
                    Unable to load Living Club World timeline: {errMsg(timelineErrorObj)}
                  </p>
                  <button
                    type="button"
                    data-testid="living-timeline-retry"
                    onClick={() => refetchTimeline()}
                    className="rounded-lg border border-rose-400/50 bg-rose-500/20 px-3 py-1 text-[10px] font-black uppercase text-rose-200 hover:bg-rose-500/30"
                  >
                    Retry
                  </button>
                </div>
              ) : (timelineResponse?.items?.length || 0) === 0 ? (
                <div
                  data-testid="living-timeline-empty"
                  className="rounded-xl border border-white/10 bg-black/40 p-6 text-center space-y-1.5"
                >
                  <p className="text-xs font-bold text-slate-300">
                    No timeline entries match the active filters.
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Adjust category, severity, or status filters to inspect historical events,
                    directives, and relationship milestones.
                  </p>
                </div>
              ) : (
                <div
                  className="space-y-3 max-h-[60vh] overflow-y-auto pr-1"
                  data-testid="living-timeline-list"
                >
                  {(timelineResponse?.items || []).map((item: LivingWorldTimelineItem) => {
                    const isActionableEvent =
                      item.kind === "event" &&
                      (item.status === "active" || item.status === "awaiting_decision") &&
                      Array.isArray(item.actions) &&
                      item.actions.length > 0;
                    const kindLabel =
                      item.kind === "directive"
                        ? "Directive"
                        : item.kind === "relationship_shift"
                          ? "Relationship Milestone"
                          : "Club Event";
                    return (
                      <div
                        key={`${item.kind}-${item.id}`}
                        data-testid={`timeline-item-${item.id}`}
                        data-timeline-kind={item.kind}
                        className="rounded-xl border border-white/10 bg-black/40 p-3.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <span
                              data-testid={`timeline-kind-badge-${item.id}`}
                              className={`rounded px-1.5 py-0.5 text-[9px] font-black uppercase ${
                                item.kind === "directive"
                                  ? "bg-sky-500/20 text-sky-300 border border-sky-500/40"
                                  : item.kind === "relationship_shift"
                                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                                    : "bg-purple-500/20 text-purple-300 border border-purple-500/40"
                              }`}
                            >
                              {kindLabel}
                            </span>
                            <span className="text-[10px] font-bold uppercase text-purple-300">
                              Day {item.world_day} · {item.category}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span
                              data-testid={`timeline-status-${item.id}`}
                              className={`rounded px-1.5 py-0.2 text-[9px] font-bold uppercase ${
                                item.status === "active" || item.status === "awaiting_decision"
                                  ? "bg-cyan-500/20 text-cyan-300"
                                  : item.status === "expired"
                                    ? "bg-rose-500/20 text-rose-300"
                                    : "bg-slate-800 text-slate-300"
                              }`}
                            >
                              {item.status}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.2 text-[9px] font-black uppercase ${
                                item.severity === "critical"
                                  ? "bg-rose-500/20 text-rose-300"
                                  : item.severity === "important"
                                    ? "bg-amber-500/20 text-amber-300"
                                    : "bg-slate-700/40 text-slate-300"
                              }`}
                            >
                              {item.severity}
                            </span>
                          </div>
                        </div>
                        <h4 className="text-xs font-bold text-white">{item.title}</h4>
                        <p className="text-[11px] text-slate-300 leading-relaxed">
                          {item.description}
                        </p>
                        {item.acknowledged_by && (
                          <p
                            data-testid={`timeline-lead-${item.id}`}
                            className="text-[10px] text-slate-400"
                          >
                            Lead: {item.acknowledged_by}
                          </p>
                        )}
                        {item.resolution_note && item.status !== "active" && (
                          <p
                            data-testid={`timeline-note-${item.id}`}
                            className="text-[10px] text-slate-400 italic bg-white/5 rounded px-2 py-1"
                          >
                            {item.resolution_note}
                          </p>
                        )}
                        {isActionableEvent && (
                          <div className="flex items-center justify-end gap-1.5 pt-1">
                            {item.actions.map((act) => (
                              <button
                                key={act.key}
                                type="button"
                                data-testid={`timeline-event-action-${item.id}-${act.key}`}
                                disabled={Boolean(busyEventId)}
                                onClick={() => handleResolveEvent(item.id, act.key)}
                                className="rounded border border-purple-500/40 bg-purple-600/30 px-2.5 py-1 text-[10px] font-bold uppercase text-purple-200 hover:bg-purple-600/50"
                              >
                                {act.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Pagination Footer */}
            <div
              className="pt-4 border-t border-white/10 space-y-2"
              data-testid="living-timeline-pagination"
            >
              {timelineResponse && (
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span data-testid="living-timeline-range">
                    Showing {timelineResponse.total_count === 0 ? 0 : timelineOffset + 1}–
                    {Math.min(
                      timelineOffset + (timelineResponse.items?.length || 0),
                      timelineResponse.total_count,
                    )}{" "}
                    of {timelineResponse.total_count}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="timeline-prev-page"
                      disabled={timelineOffset <= 0 || isTimelineFetching}
                      onClick={() => setTimelineOffset((prev) => Math.max(0, prev - timelineLimit))}
                      className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-200 hover:bg-white/10 disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      data-testid="timeline-next-page"
                      disabled={
                        timelineOffset + timelineLimit >= (timelineResponse.total_count || 0) ||
                        isTimelineFetching
                      }
                      onClick={() => setTimelineOffset((prev) => prev + timelineLimit)}
                      className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-200 hover:bg-white/10 disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
              <div className="text-center">
                <span className="text-[10px] text-slate-500">
                  Authoritative GTEX Simulation · World Day {hub?.club.world_day || 1}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export default ClubOperationsCentre3D;
