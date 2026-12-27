import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { MatchPitchLiveScene } from "@/lib/3d/broadcast/MatchPitchLiveScene";
import { MixamoKitFootballer } from "@/lib/3d/broadcast/MixamoKitFootballer";
import { loadFiveMinuteShowcaseFixture } from "@/lib/3d/broadcast/showcaseLoader";
import { PressRoomStage } from "@/components/gtex/PressRoomStage";
import { CinematicGiftingEngine } from "@/lib/3d/gifting/CinematicGiftingEngine";
import { PrestigeShowroomScene } from "@/lib/3d/scenes/PrestigeShowroomScene";
import { GtexSceneViewport } from "@/lib/3d/GtexSceneViewport";
import { CampusBuilder3D } from "@/components/gtex/CampusBuilder3D";
import { ClubOperationsCentre3D } from "@/components/gtex/ClubOperationsCentre3D";
import type { ClubOperationsHubPayload, OperationsHubDestination } from "@/lib/ownerBriefing";
import type { SpectatorSafeMatchView } from "@/lib/3d/broadcast/spectatorContract";
import { Pitch2DView } from "@/pages/match-center/Pitch2DView";
import { MatchTimelineScrubber, buildTimelineModel } from "@/pages/match-center/MatchTimelineScrubber";
import { MatchXgTimelineChart } from "@/pages/match-center/MatchXgTimelineChart";
import { MatchCentreHub } from "@/pages/match-center/MatchCentreHub";
import {
  buildHighlightWindows,
  buildMatchAnalysisNarrative,
  deriveLiveLineupRows,
  deriveLiveMatchCentreStats,
  resolveHalftimeTimeSeconds,
  resolvePresentationStage,
  type HighlightLevel,
} from "@/pages/match-center/matchHighlightPresentation";
import { KitPlayerPortrait } from "@/components/gtex/KitPlayerPortrait";
import {
  EditorialLineupPosterCard,
  TunnelStartingXICard,
  type MatchdayTeamSheet,
} from "@/components/gtex/MatchdayLineupBroadcast";
import type { PitchCameraMode } from "@/match2d/OrthographicPitch";
import {
  classicActionWindows,
  extractShotMarkers,
  isClassicPitchAction,
  nextClassicActionStart,
} from "@/match2d/matchStateAdapter";

const HEADQUARTERS_PREVIEW: ClubOperationsHubPayload = headquartersPreview();

function headquartersPreview(): ClubOperationsHubPayload {
  const keys: OperationsHubDestination["destination_key"][] = [
    "executive_office",
    "managers_office",
    "general_managers_office",
    "academy_department",
    "medical_department",
    "finance_commercial_office",
  ];
  const destinations: OperationsHubDestination[] = keys.map((key, index) => {
    const px = (index - 2.5) * 14;
    const pz = index % 2 === 0 ? -8 : 8;
    return {
      destination_key: key,
      label: key.replace(/_/g, " "),
      short_label: key.replace(/_/g, " "),
      subtitle: "Club operations",
      lead_role_key: key,
      communication_channel_mode: "office_wide",
      staff_lead: {
        role_key: key,
        name: "Tunde Bakare",
        role_label: "First-Team Manager",
        mood: 80,
        loyalty: 75,
        is_vacant: false,
        is_appointed: true,
      },
      glb_model: "/models/campus/club_hq.glb",
      exterior_glb: "/models/campus/club_hq.glb",
      accent_color: "#34d399",
      position_3d: [px, 0, pz],
      camera_position: [px + 2.2, 5.2, pz + 11.2],
      camera_target: [px, 1.35, pz - 0.6],
      hotspots: [{ id: `${key}-desk`, label: "Desk", action: "inspect_briefing", offset: [0, 1.2, 1.4] }],
      report_section_key: "executive_briefing",
      report: {},
      open_decisions: [],
      open_decisions_count: 0,
      recent_messages: [],
    };
  });
  return {
    club: {
      club_id: "review-club",
      club_name: "GTEX FC",
      owner_name: "Owner",
      world_day: 1,
      prestige: 40,
      prestige_tier: "Foundation",
      fans: 1000,
      mentality: "balanced",
      cash_gtex: 6930,
      fan_coin: 1000,
      club_valuation_gtex: 200000,
    },
    daily_briefing: { world_day: 1, headline: "First day" },
    destinations,
    actionable_decisions: { department_decisions: [], inbox_decisions: [], total_open_count: 0 },
    operational_timeline: [],
    decision_history: [],
  };
}

function KitCloseUp() {
  const mountRef = useRef<HTMLDivElement | null>(null);
    const kitFrame = 3;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#0b1220");
    const camera = new THREE.PerspectiveCamera(28, mount.clientWidth / Math.max(mount.clientHeight, 1), 0.05, 40);
    camera.position.set(0.2, 1.35, 6.2);
    camera.lookAt(0, 0.95, 0);
    scene.add(new THREE.HemisphereLight(0xfff4e5, 0x1e3a2f, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(1.4, 3.2, 2.4);
    scene.add(key);
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(1.4, 32),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 })
    );
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);

    const player = new MixamoKitFootballer({
      playerId: "review-kit",
      side: "home",
      shirtNumber: 9,
      label: "Review",
      role: "ST",
      isGoalkeeper: false,
      primaryColor: "#C8102E",
      secondaryColor: "#F5F5F5",
      accentColor: "#D4A84A",
      goalkeeperColor: "#F4C430",
      shortsColor: "#F5F5F5",
      socksColor: "#C8102E",
    });
    scene.add(player.rootGroup);
    (window as unknown as { __reviewPlayer?: MixamoKitFootballer }).__reviewPlayer = player;

    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const delta = Math.min(0.05, (now - last) / 1000);
      last = now;
      player.update({
        deltaSec: delta,
        targetState: "idle",
        position3D: [0, 0, 0],
        facingAngleRad: Math.PI / 2,
        speedRatio: 0,
        hasPossession: false,
        ballPosition3D: [0, 0, 1],
        cameraPosition3D: [camera.position.x, camera.position.y, camera.position.z],
      });
      const label = mount.parentElement?.querySelector("[data-testid='kit-debug']");
      try {
        renderer.render(scene, camera);
        const info = renderer.info.render;
        let sphere = "none";
        player.rootGroup.traverse((obj) => {
          const mesh = obj as THREE.SkinnedMesh;
          if (sphere !== "none" || !mesh.isSkinnedMesh) return;
          mesh.geometry.computeBoundingSphere();
          const s = mesh.geometry.boundingSphere;
          sphere = s ? `${s.center.x.toFixed(2)},${s.center.y.toFixed(2)},${s.center.z.toFixed(2)} r${s.radius.toFixed(2)}` : "empty";
        });
        if (label) label.textContent = `calls ${info.calls} tris ${info.triangles} sphere ${sphere}`;
      } catch (err) {
        if (label) label.textContent = err instanceof Error ? err.message : String(err);
      }
    };
    loop(last);

    return () => {
      cancelAnimationFrame(raf);
      renderer.dispose();
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement);
    };
  }, [kitFrame]);

  return (
    <div>
      <div ref={mountRef} className="h-[520px] w-full" data-testid="kit-closeup" />
      <p data-testid="kit-debug" className="px-3 py-1 text-xs text-amber-200">waiting</p>
    </div>
  );
}

function LiveFpsPill() {
  const [fps, setFps] = useState<number | null>(null);
  useEffect(() => {
    let raf = 0;
    let frames = 0;
    let windowStart = performance.now();
    const tick = (now: number) => {
      frames += 1;
      const elapsed = now - windowStart;
      if (elapsed >= 500) {
        setFps(Math.round((frames * 1000) / elapsed));
        frames = 0;
        windowStart = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <span
      data-testid="visual-review-live-fps"
      className="ml-auto rounded border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-black uppercase tracking-wider text-emerald-300"
    >
      {fps !== null ? `${fps} FPS` : "MEASURING..."}
    </span>
  );
}

function Match2DReviewStage({ match }: { match: SpectatorSafeMatchView | null }) {
  const [cameraMode, setCameraMode] = useState<PitchCameraMode>("2d");
  const [activePanel, setActivePanel] = useState<"pitch" | "lineups">("pitch");
  const [timeSeconds, setTimeSeconds] = useState(12);
  const [paused, setPaused] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<1 | 2 | 3 | 4>(2);
  const actionWindows = useMemo(
    () => classicActionWindows(match?.frames || [], 300),
    [match],
  );

  useEffect(() => {
    if (paused) return undefined;
    const id = window.setInterval(() => {
      setTimeSeconds((prev) => {
        const pitchOn = cameraMode !== "2d" || isClassicPitchAction(prev, actionWindows);
        if (!pitchOn) {
          const nextStart = nextClassicActionStart(prev, actionWindows);
          if (nextStart == null) return prev >= 298 ? 2 : Math.min(298, prev + 4);
          const jump = Math.max(0.35, (nextStart - prev) / 20);
          const landed = prev + jump;
          return landed >= nextStart - 0.15 ? nextStart : landed;
        }
        const next = prev + 0.25 * playbackSpeed;
        return next >= 298 ? 2 : next;
      });
    }, 250);
    return () => window.clearInterval(id);
  }, [paused, playbackSpeed, cameraMode, actionWindows]);

  const homeName = match?.home_team?.team_name || "EKITI FC";
  const awayName = match?.away_team?.team_name || "Lagos Titans AI";
  const homeColor = match?.home_team?.primary_color || "#123C73";
  const awayColor = match?.away_team?.primary_color || "#F5F7FA";
  const timelineModel = useMemo(
    () =>
      buildTimelineModel(
        (match?.frames || []).map((f: any) => ({
          timeSeconds: Number(f.time_seconds ?? f.timeSeconds ?? 0),
          phase: f.phase,
          possession_side: f.possession_side,
          pressure_index: f.pressure_index,
          ball: f.ball,
          home_attacks_right: f.home_attacks_right,
        })),
        (match?.events as any) || [],
        300,
      ),
    [match],
  );

  const reviewShots = useMemo(
    () => extractShotMarkers(((match?.events as ReadonlyArray<Record<string, any>>) || [])),
    [match?.events],
  );

  if (!match) {
    return <div className="grid h-screen place-items-center text-sm text-slate-400">Loading 2D match review...</div>;
  }

  const firstPlayers = (match.frames?.[0] as any)?.players || [];
  const toSheet = (side: "home" | "away", clubName: string, formation: string): MatchdayTeamSheet => {
    const sidePlayers = firstPlayers
      .filter((p: any) => String(p.side || "").toLowerCase() === side)
      .slice(0, 11);
    const starters = sidePlayers.map((p: any, idx: number) => ({
      player_id: String(p.player_id || `${side}-${idx}`),
      full_name: String(p.player_name || p.name || `${clubName.split(" ")[0]} #${p.shirt_number || idx + 1}`),
      short_name: String(p.player_name || p.name || `Player ${p.shirt_number || idx + 1}`).split(" ").slice(-1)[0],
      shirt_number: Number(p.shirt_number || idx + 1),
      position: String(p.role || (idx === 0 ? "GK" : idx <= 4 ? "DF" : idx <= 7 ? "MF" : "FW")),
      rating: 82 + (idx % 5),
      portrait_url: null,
      is_captain: idx === 3,
      is_signed: true,
    }));
    const hero = starters[3] || starters[0];
    return {
      clubId: side,
      clubName,
      formation,
      starters,
      substitutes: [
        { player_id: `${side}-sub-1`, full_name: "Tunde Adeyemi", short_name: "Adeyemi", shirt_number: 13, position: "GK", rating: 78, portrait_url: null },
        { player_id: `${side}-sub-2`, full_name: "Chuka Eze", short_name: "Eze", shirt_number: 15, position: "MF", rating: 80, portrait_url: null },
        { player_id: `${side}-sub-3`, full_name: "Kola Balogun", short_name: "Balogun", shirt_number: 18, position: "FW", rating: 81, portrait_url: null },
      ],
      hero,
      avgRating: 84,
      signedStarterCount: starters.length,
    };
  };

  const homeSheet = toSheet("home", homeName, match.home_team?.formation || "4-3-3");
  const awaySheet = toSheet("away", awayName, match.away_team?.formation || "4-3-3");

  return (
    <main className="min-h-screen bg-[#07111c] px-4 py-2.5 text-white">
      <div className="mx-auto max-w-5xl space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-black uppercase tracking-widest text-emerald-300">
              GTEX 2D / 2.5D Broadcast &amp; Lineup Verification
            </h1>
            <div className="flex items-center gap-1 rounded border border-white/10 bg-slate-900/90 p-0.5">
              <button
                type="button"
                data-testid="review-tab-pitch"
                onClick={() => setActivePanel("pitch")}
                className={`rounded px-2.5 py-0.5 text-[11px] font-black uppercase ${
                  activePanel === "pitch" ? "bg-emerald-500/25 text-emerald-200" : "text-slate-400 hover:text-white"
                }`}
              >
                Pitch
              </button>
              <button
                type="button"
                data-testid="review-tab-lineups"
                onClick={() => setActivePanel("lineups")}
                className={`rounded px-2.5 py-0.5 text-[11px] font-black uppercase ${
                  activePanel === "lineups" ? "bg-emerald-500/25 text-emerald-200" : "text-slate-400 hover:text-white"
                }`}
              >
                Lineups
              </button>
            </div>
          </div>
          {activePanel === "pitch" && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                className="rounded border border-white/15 bg-slate-900 px-3 py-1 text-xs font-black uppercase text-slate-200 hover:text-white"
              >
                {paused ? "Play" : "Pause"}
              </button>
              <div className="flex items-center gap-1 rounded border border-white/10 bg-slate-900/90 p-0.5">
                {([1, 2, 3, 4] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    data-testid={`review-speed-${spd}x`}
                    onClick={() => setPlaybackSpeed(spd)}
                    className={`rounded px-2 py-0.5 font-mono text-[11px] font-black ${
                      playbackSpeed === spd
                        ? "bg-emerald-500/25 text-emerald-200"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
              {(["2d", "2.5d"] as PitchCameraMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  data-testid={`review-mode-${mode}`}
                  onClick={() => setCameraMode(mode)}
                  className={`rounded border px-3 py-1 text-xs font-black uppercase ${
                    cameraMode === mode
                      ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                      : "border-white/15 bg-slate-900 text-slate-300"
                  }`}
                >
                  {mode.toUpperCase()}
                </button>
              ))}
              <LiveFpsPill />
            </div>
          )}
        </div>

        {activePanel === "pitch" ? (
          <div className="space-y-3">
            <Pitch2DView
              matchId="visual-review-match2d"
              frames={match.frames as any}
              timeSeconds={timeSeconds}
              events={match.events as any}
              homeName={homeName}
              awayName={awayName}
              homeColor={homeColor}
              awayColor={awayColor}
              homeScore={2}
              awayScore={1}
              clockMinute={Math.floor((timeSeconds / 300) * 90)}
              cameraMode={cameraMode}
              onCameraModeChange={setCameraMode}
              isPaused={paused}
              playbackSpeed={playbackSpeed}
              durationSeconds={300}
              actionOnly={cameraMode === "2d"}
            />
            <MatchTimelineScrubber
              model={timelineModel}
              currentSeconds={timeSeconds}
              readOnly={false}
              homeColor={homeColor}
              awayColor={awayColor}
              onSeek={(s) => setTimeSeconds(s)}
            />
            <MatchXgTimelineChart
              homeLabel={match.home_team?.short_name || homeName}
              awayLabel={match.away_team?.short_name || awayName}
              shots={reviewShots}
              events={(match.events as ReadonlyArray<Record<string, any>>) || []}
              frameMomentum={timelineModel.momentum}
              currentMinute={Math.floor((timeSeconds / 300) * 90)}
              durationSeconds={300}
              isComplete={true}
              onSeekSeconds={(s) => setTimeSeconds(s)}
            />
          </div>
        ) : (
          <div className="space-y-4 pt-2" data-testid="review-lineups-section">
            <KitPlayerPortrait
              shirtNumber={homeSheet.hero?.shirt_number || 4}
              playerName={homeSheet.hero?.full_name || "Captain"}
              primaryColor={homeColor}
            />
            <div className="grid gap-5 xl:grid-cols-2">
              <TunnelStartingXICard
                sheet={homeSheet}
                opponentName={awayName}
                competitionName="GTEX MATCHDAY LIVE"
                roundLabel="MATCHDAY 1"
                kitColor={homeColor}
              />
              <EditorialLineupPosterCard
                sheet={awaySheet}
                venueName={`${homeName} Arena`}
                matchdayNumber={1}
                kitColor={awayColor}
              />
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

function FmMatchdayReviewStage({ match }: { match: SpectatorSafeMatchView | null }) {
  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const requestedStage = params?.get("stage") || "centre";
  const requestedMode = params?.get("mode") === "3d" ? "3d" : "2d";

  const duration = Math.max(1, Number(match?.duration_seconds || 300));
  const events = useMemo(() => (match?.events || []) as any[], [match?.events]);
  const frames = useMemo(() => (match?.frames || []) as any[], [match?.frames]);

  const [highlightLevel, setHighlightLevel] = useState<HighlightLevel>("key");
  const [viewMode, setViewMode] = useState<"2d" | "3d">(requestedMode);
  const [paused, setPaused] = useState(requestedStage !== "live");
  const [halftimeCleared, setHalftimeCleared] = useState(
    requestedStage === "fulltime" || requestedStage === "2d" || requestedStage === "3d",
  );

  const windows = useMemo(
    () =>
      buildHighlightWindows(
        events,
        duration,
        highlightLevel,
        match?.home_team?.team_id,
        match?.away_team?.team_id,
      ),
    [events, duration, highlightLevel, match?.home_team?.team_id, match?.away_team?.team_id],
  );
  const halftimeSec = useMemo(
    () => resolveHalftimeTimeSeconds(events, frames, duration),
    [events, frames, duration],
  );

  const initialTime = useMemo(() => {
    if (!match) return 0;
    if (requestedStage === "halftime") return halftimeSec;
    if (requestedStage === "fulltime") return duration;
    if (requestedStage === "3d" || requestedStage === "2d") {
      const goalOrSaveWin =
        windows.find((w) => w.eventType === "goal" || w.eventType === "save") || windows[0];
      return goalOrSaveWin ? goalOrSaveWin.triggerSec : Math.min(duration * 0.35, 90);
    }
    const firstWin = windows[0];
    if (firstWin && firstWin.endSec + 4 < halftimeSec) {
      return Number((firstWin.endSec + 4).toFixed(2));
    }
    return Number((duration * 0.28).toFixed(2));
  }, [match, requestedStage, halftimeSec, duration, windows]);

  const [timeSec, setTimeSec] = useState(0);
  useEffect(() => {
    if (match) setTimeSec(initialTime);
  }, [match, initialTime]);

  useEffect(() => {
    if (paused || !match) return undefined;
    const timer = window.setInterval(() => {
      setTimeSec((prev) => {
        const next = Math.min(duration, prev + 0.8);
        if (!halftimeCleared && prev < halftimeSec && next >= halftimeSec) {
          return halftimeSec;
        }
        return next;
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [paused, match, duration, halftimeCleared, halftimeSec]);

  if (!match) {
    return (
      <div className="grid h-screen place-items-center bg-slate-950 text-sm text-slate-400">
        Loading FM Matchday showcase...
      </div>
    );
  }

  const activeFrame =
    frames.find((f) => Number(f.time_seconds ?? 0) >= timeSec) || frames[frames.length - 1] || null;
  const minute =
    requestedStage === "fulltime"
      ? 90
      : requestedStage === "halftime"
        ? 45
        : Math.max(1, Math.round(Number(activeFrame?.clock_minute ?? (timeSec / duration) * 90)));
  const shownEvents = events.filter((ev) => Number(ev.time_seconds ?? 0) <= timeSec + 0.05);
  const framesUpToNow = frames.filter((f) => Number(f.time_seconds ?? 0) <= timeSec + 0.05);
  const homeScore = Number(activeFrame?.home_score ?? 0);
  const awayScore = Number(activeFrame?.away_score ?? 0);

  const isHalftimePause =
    highlightLevel !== "full" &&
    !halftimeCleared &&
    (requestedStage === "halftime" || Math.abs(timeSec - halftimeSec) <= 0.35);
  const isFullTime = requestedStage === "fulltime" || timeSec >= duration - 0.05;

  const presentation = resolvePresentationStage({
    highlightLevel,
    currentTimeSec: timeSec,
    durationSeconds: duration,
    currentMinute: minute,
    windows,
    isFullTime,
    isHalftimePause,
  });

  const stats = deriveLiveMatchCentreStats({
    shownEvents,
    framesUpToNow,
    homeTeamId: match.home_team.team_id,
    awayTeamId: match.away_team.team_id,
  });

  const framePlayers = (activeFrame?.players || frames[0]?.players || []) as any[];
  const homeLineup = deriveLiveLineupRows({
    players: framePlayers.filter((p) => String(p.side || "").toLowerCase() === "home"),
    side: "home",
    shownEvents,
    minute,
    teamGoalsConceded: awayScore,
  });
  const awayLineup = deriveLiveLineupRows({
    players: framePlayers.filter((p) => String(p.side || "").toLowerCase() === "away"),
    side: "away",
    shownEvents,
    minute,
    teamGoalsConceded: homeScore,
  });
  const analysisNotes = buildMatchAnalysisNarrative({
    homeName: match.home_team.team_name,
    awayName: match.away_team.team_name,
    homeScore,
    awayScore,
    minute,
    stage: presentation.stage,
    stats,
    homeFormation: match.home_team.formation || "4-3-3",
    awayFormation: match.away_team.formation || "4-2-3-1",
    homeLineup,
    awayLineup,
  });

  return (
    <main className="min-h-screen bg-slate-950 p-4 text-white">
      {!presentation.showPitch ? (
        <MatchCentreHub
          stage={presentation.stage}
          minute={minute}
          homeName={match.home_team.team_name}
          awayName={match.away_team.team_name}
          homeScore={homeScore}
          awayScore={awayScore}
          homeFormation={match.home_team.formation || "4-3-3"}
          awayFormation={match.away_team.formation || "4-2-3-1"}
          homePrimaryColor={match.home_team.primary_color || "#C8102E"}
          awayPrimaryColor={match.away_team.primary_color || "#1E3A8A"}
          highlightLevel={highlightLevel}
          onHighlightLevelChange={setHighlightLevel}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          stats={stats}
          homeLineup={homeLineup}
          awayLineup={awayLineup}
          analysisNotes={analysisNotes}
          recentEvents={shownEvents}
          nextHighlight={presentation.nextHighlight}
          allEventsForChart={shownEvents}
          isPaused={paused}
          onTogglePause={() => setPaused((v) => !v)}
          onStartSecondHalf={() => {
            setHalftimeCleared(true);
            setTimeSec(halftimeSec + 1.0);
          }}
          onJumpToNextHighlight={
            presentation.nextHighlight ? () => setTimeSec(presentation.nextHighlight!.triggerSec) : undefined
          }
          onReplayMatch={() => {
            setHalftimeCleared(false);
            setTimeSec(0);
            setPaused(false);
          }}
          homeTeamId={match.home_team.team_id}
          awayTeamId={match.away_team.team_id}
        />
      ) : (
        <div className="space-y-2">
          <div
            data-testid="fm-active-highlight-bar"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/30 bg-slate-900 px-3 py-2"
          >
            <div className="flex items-center gap-2 text-xs">
              <span className="rounded bg-amber-400 px-2 py-0.5 font-mono text-[10px] font-black text-slate-950">
                HIGHLIGHT · {minute}&apos; · {homeScore}–{awayScore}
              </span>
              <span className="font-bold text-white">
                {presentation.activeHighlight?.title || "Authoritative Match Highlight"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="fm-switch-2d"
                onClick={() => setViewMode("2d")}
                className={`rounded px-2.5 py-1 text-[10px] font-black uppercase ${viewMode === "2d" ? "bg-sky-400 text-slate-950" : "bg-white/10 text-slate-300"}`}
              >
                2D Pitch
              </button>
              <button
                type="button"
                data-testid="fm-switch-3d"
                onClick={() => setViewMode("3d")}
                className={`rounded px-2.5 py-1 text-[10px] font-black uppercase ${viewMode === "3d" ? "bg-emerald-400 text-slate-950" : "bg-white/10 text-slate-300"}`}
              >
                3D WebGL
              </button>
              <button
                type="button"
                data-testid="fm-return-centre"
                onClick={() =>
                  setTimeSec(presentation.activeHighlight ? presentation.activeHighlight.endSec + 2 : timeSec + 8)
                }
                className="rounded border border-white/15 bg-white/5 px-2.5 py-1 text-[10px] font-bold uppercase text-slate-200"
              >
                Match Centre
              </button>
            </div>
          </div>
          {viewMode === "3d" ? (
            <MatchPitchLiveScene
              matchViewState={match}
              isLive={false}
              playbackTimeSeconds={timeSec}
              playbackSpeed={1}
              isPaused={paused}
              qualityTier="medium"
              stadiumTier={2}
              initialCameraMode="fm_director"
              bloomEnabled={false}
              lockServerPositions
              className="h-[640px]"
              testId="fm-review-3d-pitch"
            />
          ) : (
            <Pitch2DView
              matchId={match.match_id}
              frames={frames}
              timeSeconds={timeSec}
              events={shownEvents}
              homeName={match.home_team.team_name}
              awayName={match.away_team.team_name}
              homeScore={homeScore}
              awayScore={awayScore}
              homeColor={match.home_team.primary_color}
              awayColor={match.away_team.primary_color}
              goalkeeperHome={match.home_team.goalkeeper_color}
              goalkeeperAway={match.away_team.goalkeeper_color}
              cameraMode="2d"
              isPaused={paused}
              durationSeconds={duration}
              clockMinute={minute}
            />
          )}
        </div>
      )}
    </main>
  );
}

export default function VisualReviewPage() {
  const [match, setMatch] = useState<SpectatorSafeMatchView | null>(null);
  const only = new URLSearchParams(window.location.search).get("scene");
  const [activeScene, setActiveScene] = useState<
    "broadcast" | "match2d" | "kit" | "press" | "gift" | "takeover" | "showroom"
  >(only === "match2d" ? "match2d" : "broadcast");

  useEffect(() => {
    if (only && only !== "match2d" && only !== "fm_matchday") return;
    void loadFiveMinuteShowcaseFixture(300).then(setMatch);
  }, [only]);

  if (only === "fm_matchday") {
    return <FmMatchdayReviewStage match={match} />;
  }

  if (only === "match2d") {
    return <Match2DReviewStage match={match} />;
  }

  if (only === "arrival") {
    return (
      <main className="min-h-screen bg-[#07111c] text-white">
        <GtexSceneViewport
          sceneId="manager_arrival"
          clubName="GTEX FC"
          subjectName="Tunde Bakare"
          subjectRole="First-Team Manager"
          primaryColor="#10b981"
          secondaryColor="#0f172a"
          title="3D First-Day Training Ground Arrival"
          badgeText="OFFICIAL CLUB UNVEILING"
          className="!h-screen !min-h-0"
        />
      </main>
    );
  }

  if (only === "academy") {
    return (
      <main className="grid min-h-screen grid-cols-2 gap-3 bg-[#07111c] p-3 text-white">
        <GtexSceneViewport
          sceneId="wonderkid_emergence"
          clubName="GTEX FC"
          subjectName="Academy Prodigy"
          primaryColor="#0f766e"
          secondaryColor="#d4a24c"
          title="Wonderkid walkout"
          badgeText="PITCH 3"
          className="!h-[90vh] !min-h-0"
        />
        <GtexSceneViewport
          sceneId="academy_upgrade"
          clubName="GTEX FC"
          subjectName="Youth Complex"
          primaryColor="#0f766e"
          secondaryColor="#d4a24c"
          title="Youth academy campus"
          badgeText="ACADEMY"
          className="!h-[90vh] !min-h-0"
        />
      </main>
    );
  }

  if (only === "walkout") {
    return (
      <main className="min-h-screen bg-[#07111c] text-white">
        <GtexSceneViewport
          sceneId="signing_walkout"
          clubName="Harbour Athletic"
          subjectName="Kylian Mbappé"
          subjectRole="Marquee Signing"
          primaryColor="#00E676"
          secondaryColor="#D4A24C"
          title="3D New Signing Presentation"
          badgeText="OFFICIAL SIGNING · FREESTYLE UNVEILING"
          className="!h-screen !min-h-0"
        />
      </main>
    );
  }

  if (only === "warmup") {
    return (
      <main className="min-h-screen bg-[#07111c] text-white">
        <GtexSceneViewport
          sceneId="pre_match_warmup"
          clubName="Lagos Atlas Lions"
          subjectName="Squad Warmups & GK Set-Piece Drills"
          subjectRole="Pre-Match On-Pitch Warmups"
          primaryColor="#0f766e"
          secondaryColor="#f8fafc"
          title="3D Pre-Match Warmups"
          badgeText="WARMUP · 11 FREESTYLE & GK DRILLS"
          className="!h-screen !min-h-0"
        />
      </main>
    );
  }

  if (only === "ceremony") {
    return (
      <main className="min-h-screen bg-[#07111c] text-white">
        <GtexSceneViewport
          sceneId="world_gala"
          clubName="Harbour Athletic"
          subjectName="Pelé"
          subjectRole="GTEX World Gala"
          primaryColor="#00E676"
          secondaryColor="#D4A24C"
          title="3D World Gala Ceremony"
          badgeText="ICON · 1 OF 1"
          className="!h-screen !min-h-0"
        />
      </main>
    );
  }

  if (only === "facility") {
    return (
      <main className="min-h-screen bg-[#07111c] text-white">
        <GtexSceneViewport
          sceneId="facility_upgrade"
          clubName="Harbour Athletic"
          subjectName="Stadium Campus"
          subjectRole="Tier III Expansion"
          primaryColor="#00E676"
          secondaryColor="#D4A24C"
          title="3D Stadium Campus"
          badgeText="FACILITY UPGRADE"
          className="!h-screen !min-h-0"
        />
      </main>
    );
  }

  if (only === "sponsor") {
    return (
      <main className="min-h-screen bg-[#07111c] text-white">
        <GtexSceneViewport
          sceneId="stadium_sponsor"
          clubName="Harbour Athletic"
          subjectName="Sovereign Airways"
          subjectRole="Principal Stadium Partner"
          primaryColor="#00E676"
          secondaryColor="#D4A24C"
          title="3D Sponsorship Bowl"
          badgeText="COMMERCIAL PARTNER"
          className="!h-screen !min-h-0"
        />
      </main>
    );
  }

  if (only === "campus") {
    return (
      <main className="min-h-screen bg-[#07111c] p-4 text-white">
        <CampusBuilder3D
          gridWidth={24}
          gridHeight={18}
          zones={[]}
          placedModules={[]}
          moduleCatalog={[]}
          selectedInstanceId={null}
          onSelectInstance={() => undefined}
          activeBuildModuleKey={null}
          onClearBuildMode={() => undefined}
          onPlaceNewModule={() => undefined}
          onMoveModule={() => undefined}
          onDemolishModule={() => undefined}
        />
      </main>
    );
  }

  if (only === "headquarters") {
    return (
      <main className="min-h-screen bg-[#07111c] text-white">
        <ClubOperationsCentre3D clubId="review-club" previewHub={HEADQUARTERS_PREVIEW} />
      </main>
    );
  }

  if (only === "jet") {
    return (
      <main className="h-screen bg-black text-white">
        <PrestigeShowroomScene
          assetName="Executive jet"
          assetCategory="jet"
          meshArchetype="private_jet"
          modelName="Gulfstream"
          clubName="GTEX FC"
          primaryColor="#10b981"
          secondaryColor="#d4a24c"
          compact={false}
          className="h-screen rounded-none border-0"
        />
      </main>
    );
  }

  if (only === "takeover") {
    return (
      <main className="min-h-screen bg-[#07111c] text-white">
        <GtexSceneViewport
          sceneId="club_takeover"
          clubName="Harbour Athletic"
          primaryColor="#0f766e"
          secondaryColor="#d4a24c"
          title="The club is yours"
          badgeText="OWNERSHIP"
          className="!h-screen !min-h-0"
        />
      </main>
    );
  }

  const scenes: Array<{ id: typeof activeScene; label: string }> = [
    { id: "broadcast", label: "3D Broadcast" },
    { id: "match2d", label: "2D / 2.5D Match" },
    { id: "kit", label: "Kit Close-Up" },
    { id: "press", label: "Press Room" },
    { id: "gift", label: "Gift Engine" },
    { id: "takeover", label: "Takeover" },
    { id: "showroom", label: "Showroom" },
  ];

  // Mount only ONE WebGL stage at a time so concurrent RAF contexts never contend for GPU frame time.
  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <nav className="sticky top-0 z-30 flex flex-wrap items-center gap-1.5 border-b border-white/10 bg-slate-950/95 px-4 py-2 backdrop-blur">
        <span className="mr-2 text-[10px] font-black uppercase tracking-widest text-emerald-300">
          GTEX Visual Review
        </span>
        {scenes.map((scene) => (
          <button
            key={scene.id}
            type="button"
            onClick={() => setActiveScene(scene.id)}
            className={`rounded border px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider transition-colors ${
              activeScene === scene.id
                ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                : "border-white/10 bg-slate-900 text-slate-300 hover:text-white"
            }`}
          >
            {scene.label}
          </button>
        ))}
        <LiveFpsPill />
      </nav>

      {activeScene === "broadcast" && (
        <section id="broadcast" className="h-[calc(100vh-44px)]">
          {match ? (
            <MatchPitchLiveScene
              matchViewState={match}
              isLive
              qualityTier="medium"
              stadiumTier={2}
              weatherPreset="clear_night"
              initialCameraMode="fm_director"
              bloomEnabled={false}
              playbackSpeed={2}
              isPaused={false}
              className="h-full"
            />
          ) : (
            <div className="grid h-full place-items-center text-sm text-slate-400">Loading the showcase match</div>
          )}
        </section>
      )}

      {activeScene === "match2d" && <Match2DReviewStage match={match} />}

      {activeScene === "kit" && (
        <section id="kit" className="bg-slate-950">
          <KitCloseUp />
        </section>
      )}

      {activeScene === "press" && (
        <section id="press" className="bg-slate-950 p-4">
          <PressRoomStage clubName="Harbour Athletic" scoreLine="FT 2 - 1" primaryColor="#C8102E" />
          <div className="mt-3 rounded border border-white/10 bg-slate-900 p-3 text-sm text-slate-200">
            <p className="text-[11px] font-bold text-sky-300">Matchday Wire</p>
            <p className="mt-1 italic">How do you see the second half after the equaliser?</p>
            <button type="button" className="mt-2 rounded border border-white/10 px-3 py-2 text-xs">
              We kept the same shape and asked the wide players to arrive earlier.
            </button>
          </div>
        </section>
      )}

      {activeScene === "gift" && (
        <section id="gift" className="relative h-[640px] bg-black">
          <CinematicGiftingEngine
            soundEnabled={false}
            activeGift={{
              id: "review-coach",
              gift_code: "club_coach",
              gift_name: "Club coach",
              sender: "Review",
              amount: 1,
              rarity: "legendary",
              duration_ms: 600000,
            }}
          />
        </section>
      )}

      {activeScene === "takeover" && (
        <section id="takeover" className="bg-[#07111c] p-4">
          <GtexSceneViewport
            sceneId="club_takeover"
            clubName="Harbour Athletic"
            primaryColor="#0f766e"
            secondaryColor="#d4a24c"
            title="The club is yours"
            badgeText="OWNERSHIP"
          />
        </section>
      )}

      {activeScene === "showroom" && (
        <section id="showroom" className="h-[720px] bg-black">
          <PrestigeShowroomScene
            assetName="Executive convoy"
            assetCategory="vehicle"
            meshArchetype="luxury_suv"
            modelName="Executive SUV"
            clubName="Harbour Athletic"
            primaryColor="#C8102E"
            compact={false}
          />
        </section>
      )}
    </main>
  );
}
