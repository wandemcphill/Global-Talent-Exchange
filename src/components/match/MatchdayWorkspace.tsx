import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildChallengeOpponentSetup,
  buildHomeMatchSetup,
  ChallengeOpponentClub,
  GtexPlatformState,
} from '../../domain/gtexWorldState';
import { FootballMatchEngine } from '../../engine/match/footballMatchEngine';
import {
  applyHighlightClipToSnapshot,
  getHighlightBadgeMeta,
  HighlightSimulationResult,
  simulateMatchHighlights,
} from '../../engine/match/matchHighlightDirector';
import { MatchHighlightClip, MatchSnapshot, TacticalApproach } from '../../engine/match/matchTypes';
import { matchAudioEngine } from '../../engine/audio/matchAudioEngine';
import {
  BroadcastCameraMode,
  MatchPitch3DController,
  mountMatchPitch3DScene,
  StadiumLightingMode,
} from '../../lib/3d/scenes/MatchPitch3DScene';
import { Pitch2DCanvas } from './Pitch2DCanvas';
import { PitchRadarOverlay } from './PitchRadarOverlay';
import { GtexIcon } from '../ui/GtexIcon';
import {
  CommentaryFilterMode,
  useLiveCommentaryStream,
} from './useLiveCommentaryStream';
import {
  BroadcastCommentaryTickerBar,
  LiveCommentaryDeskPanel,
} from './LiveCommentaryTicker';
import {
  ActivePlayerSpotlightCard,
  BroadcastMatchStatsOverlay,
  BroadcastRightFeedRail,
} from './GtexBroadcastHudOverlays';
import { MatchXgTimelineChart } from './MatchXgTimelineChart';

interface MatchdayWorkspaceProps {
  worldState: GtexPlatformState;
  onRecordMatchComplete: (summary: {
    matchId: string;
    homeClub: string;
    awayClub: string;
    homeGoals: number;
    awayGoals: number;
    competition: string;
    isChallengeMatch: boolean;
  }) => void;
}

type MentalityPreset = 'defensive' | 'balanced' | 'attacking';
type PlaybackMode = 'highlights' | 'full_sim';

const TACTICAL_PRESETS: Array<{
  approach: TacticalApproach;
  label: string;
  defLine: number;
  press: number;
  width: number;
  tempo: number;
}> = [
  { approach: 'tiki-taka', label: 'Tiki-Taka', defLine: 72, press: 74, width: 52, tempo: 84 },
  { approach: 'high-press', label: 'High Press', defLine: 78, press: 88, width: 64, tempo: 80 },
  { approach: 'low-block-counter', label: 'Counter-Attack', defLine: 24, press: 30, width: 46, tempo: 86 },
  { approach: 'wing-play', label: 'Wing Play', defLine: 58, press: 62, width: 92, tempo: 72 },
  { approach: 'balanced', label: 'Balanced', defLine: 52, press: 58, width: 62, tempo: 64 },
];

export const MatchdayWorkspace: React.FC<MatchdayWorkspaceProps> = ({
  worldState,
  onRecordMatchComplete,
}) => {
  const [selectedOpponentKey, setSelectedOpponentKey] = useState<string>(
    worldState.challengeClubs[1].key,
  );
  const [playbackMode, setPlaybackMode] = useState<PlaybackMode>('highlights');
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [cameraMode, setCameraMode] = useState<BroadcastCameraMode>('auto_tv');
  const [lightingMode, setLightingMode] = useState<StadiumLightingMode>('daylight');
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(10);
  const [spectatorMode, setSpectatorMode] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(false);
  const [rightRailVisible, setRightRailVisible] = useState<boolean>(true);
  const [mobileTickerExpanded, setMobileTickerExpanded] = useState<boolean>(true);
  const [showPlayerNames3D, setShowPlayerNames3D] = useState<boolean>(true);
  const [commentaryFilter, setCommentaryFilter] = useState<CommentaryFilterMode>('all');
  const [mentalityPreset, setMentalityPreset] = useState<MentalityPreset>('balanced');
  const [homeApproachOverride, setHomeApproachOverride] = useState<TacticalApproach | null>(null);
  const [matchSeed, setMatchSeed] = useState<number>(20261217);
  const [webglStatus, setWebglStatus] = useState<'ready' | 'lost'>('ready');

  // Extended Highlights reel state
  const [activeClipIdx, setActiveClipIdx] = useState<number>(0);
  const [clipLocalTime, setClipLocalTime] = useState<number>(0);
  const [highlightsFinished, setHighlightsFinished] = useState<boolean>(false);
  const [clockSkipLabel, setClockSkipLabel] = useState<string | null>(null);

  const selectedOpponent: ChallengeOpponentClub = useMemo(
    () =>
      worldState.challengeClubs.find((c) => c.key === selectedOpponentKey) ||
      worldState.challengeClubs[0],
    [worldState.challengeClubs, selectedOpponentKey],
  );

  const engineRef = useRef<FootballMatchEngine | null>(null);
  const controllerRef = useRef<MatchPitch3DController | null>(null);
  const mount3DRef = useRef<HTMLDivElement | null>(null);
  const completedIdsRef = useRef<Set<string>>(new Set());
  const prevGoalsRef = useRef<number>(0);
  const clipTimeRef = useRef<number>(0);
  const skipTimerRef = useRef<number>(0);
  const activeClipIdxRef = useRef<number>(0);
  const finishedRef = useRef<boolean>(false);

  const activeClub =
    worldState.clubs.find((c) => c.id === worldState.activeClubId) || worldState.clubs[0];
  const kitSignature = JSON.stringify(activeClub.kits.home);
  const managerSignature = `${activeClub.hiredManagerId || 'none'}-${activeClub.id}`;

  const buildMatchSetups = useCallback(() => {
    const home = buildHomeMatchSetup(worldState);
    if (homeApproachOverride) {
      const preset =
        TACTICAL_PRESETS.find((t) => t.approach === homeApproachOverride) || TACTICAL_PRESETS[0];
      home.tactics = {
        ...home.tactics,
        approach: preset.approach,
        defensiveLineHeight: preset.defLine,
        pressingIntensity: preset.press,
        width: preset.width,
        tempo: preset.tempo,
        mentality: mentalityPreset === 'attacking' ? 80 : mentalityPreset === 'defensive' ? 30 : 58,
      };
    } else if (mentalityPreset !== 'balanced') {
      home.tactics = {
        ...home.tactics,
        mentality: mentalityPreset === 'attacking' ? 80 : 30,
      };
    }
    const away = buildChallengeOpponentSetup(selectedOpponent);
    return { home, away };
  }, [worldState, selectedOpponent, homeApproachOverride, mentalityPreset]);

  // Pre-simulate the full 90 minutes deterministically to extract genuine extended key actions
  const highlightResult: HighlightSimulationResult = useMemo(() => {
    const { home, away } = buildMatchSetups();
    return simulateMatchHighlights({
      seed: matchSeed,
      matchId: `hl-${selectedOpponentKey}-${matchSeed}`,
      home,
      away,
      isChallengeMatch: true,
      maxClips: 14,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedOpponentKey, matchSeed, kitSignature, managerSignature, homeApproachOverride, mentalityPreset]);

  const activeClip: MatchHighlightClip | null =
    playbackMode === 'highlights' && highlightResult.clips.length > 0
      ? highlightResult.clips[Math.min(activeClipIdx, highlightResult.clips.length - 1)]
      : null;

  const [snapshot, setSnapshot] = useState<MatchSnapshot>(() => {
    const firstClip = highlightResult.clips[0];
    if (firstClip) {
      return applyHighlightClipToSnapshot(highlightResult.initialSnapshot, firstClip, 0);
    }
    return highlightResult.initialSnapshot;
  });

  // Reset playback state when highlight simulation changes (new opponent / rematch / tactics)
  useEffect(() => {
    const { home, away } = buildMatchSetups();
    const eng = new FootballMatchEngine(home, away, {
      seed: matchSeed,
      isChallengeMatch: true,
      startPhase: 'first_half',
    });
    engineRef.current = eng;
    prevGoalsRef.current = 0;
    activeClipIdxRef.current = 0;
    clipTimeRef.current = 0;
    skipTimerRef.current = 0;
    finishedRef.current = false;
    setActiveClipIdx(0);
    setClipLocalTime(0);
    setHighlightsFinished(false);
    setClockSkipLabel(null);
    setIsPlaying(true);

    if (playbackMode === 'highlights' && highlightResult.clips.length > 0) {
      const firstSnap = applyHighlightClipToSnapshot(
        highlightResult.initialSnapshot,
        highlightResult.clips[0],
        0,
      );
      setSnapshot(firstSnap);
      controllerRef.current?.updateSnapshot(firstSnap);
    } else {
      const snap = eng.getSnapshot();
      setSnapshot({ ...snap });
      controllerRef.current?.updateSnapshot(snap);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightResult, playbackMode]);

  // Mount Three.js 3D stadium viewport once per 3D mount / kit rebuild
  useEffect(() => {
    if (viewMode !== '3d' || !mount3DRef.current) return;
    const ctrl = mountMatchPitch3DScene(
      mount3DRef.current,
      snapshot,
      (status) => setWebglStatus(status),
    );
    ctrl.setCameraMode(cameraMode);
    ctrl.setLightingMode(lightingMode);
    ctrl.setNameplatesVisible(showPlayerNames3D);
    controllerRef.current = ctrl;
    return () => {
      ctrl.dispose();
      controllerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, selectedOpponentKey, kitSignature, managerSignature]);

  useEffect(() => {
    controllerRef.current?.setCameraMode(cameraMode);
  }, [cameraMode]);

  useEffect(() => {
    controllerRef.current?.setLightingMode(lightingMode);
  }, [lightingMode]);

  useEffect(() => {
    controllerRef.current?.setNameplatesVisible(showPlayerNames3D);
  }, [showPlayerNames3D]);

  const liveCommentary = useLiveCommentaryStream(snapshot);

  const jumpToClip = useCallback(
    (idx: number) => {
      const clips = highlightResult.clips;
      if (clips.length === 0) return;
      const clampedIdx = Math.max(0, Math.min(clips.length - 1, idx));
      activeClipIdxRef.current = clampedIdx;
      clipTimeRef.current = 0;
      skipTimerRef.current = 0;
      finishedRef.current = false;
      setActiveClipIdx(clampedIdx);
      setClipLocalTime(0);
      setHighlightsFinished(false);
      setClockSkipLabel(null);
      const nextSnap = applyHighlightClipToSnapshot(
        highlightResult.initialSnapshot,
        clips[clampedIdx],
        0,
      );
      setSnapshot(nextSnap);
      controllerRef.current?.updateSnapshot(nextSnap);
    },
    [highlightResult],
  );

  // Playback loop: Extended Key Actions reel OR continuous full 2D/3D simulation
  useEffect(() => {
    if (!isPlaying) return;
    let lastTime = performance.now();
    let uiSyncAccum = 0;

    const intervalId = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      if (playbackMode === 'highlights') {
        const clips = highlightResult.clips;
        if (clips.length === 0 || finishedRef.current) return;

        // Brief advancing-play clock-skip transition between key moments
        if (skipTimerRef.current > 0) {
          skipTimerRef.current = Math.max(0, skipTimerRef.current - dt);
          if (skipTimerRef.current === 0) {
            setClockSkipLabel(null);
          }
          return;
        }

        const idx = activeClipIdxRef.current;
        const clip = clips[idx];
        if (!clip) return;

        const nearClimax =
          clip.type === 'goal' || clip.type === 'offside_goal' || clip.type === 'red_card'
            ? Math.abs(clipTimeRef.current - clip.eventOffsetSeconds) < 0.7
            : false;
        const rate = nearClimax ? 0.58 : 1.0;
        clipTimeRef.current += dt * rate;

        if (clipTimeRef.current >= clip.durationSeconds) {
          if (idx + 1 < clips.length) {
            const nextIdx = idx + 1;
            const prevMin = clip.minute;
            const nextMin = clips[nextIdx].minute;
            activeClipIdxRef.current = nextIdx;
            clipTimeRef.current = 0;
            skipTimerRef.current = 0.85;
            setActiveClipIdx(nextIdx);
            setClipLocalTime(0);
            setClockSkipLabel(`ADVANCING PLAY · ${prevMin}' → ${nextMin}'`);
            const nextSnap = applyHighlightClipToSnapshot(
              highlightResult.initialSnapshot,
              clips[nextIdx],
              0,
            );
            setSnapshot(nextSnap);
            controllerRef.current?.updateSnapshot(nextSnap);
          } else {
            // Final whistle after last key highlight
            finishedRef.current = true;
            setHighlightsFinished(true);
            setIsPlaying(false);
            const finalSnap = highlightResult.finalSnapshot;
            setSnapshot(finalSnap);
            controllerRef.current?.updateSnapshot(finalSnap);
            if (!completedIdsRef.current.has(finalSnap.matchId)) {
              completedIdsRef.current.add(finalSnap.matchId);
              matchAudioEngine.playWhistle();
              onRecordMatchComplete({
                matchId: finalSnap.matchId,
                homeClub: finalSnap.home.clubName,
                awayClub: finalSnap.away.clubName,
                homeGoals: finalSnap.stats.home.goals,
                awayGoals: finalSnap.stats.away.goals,
                competition: `GTEX Premier League · ${selectedOpponent.tierLabel}`,
                isChallengeMatch: true,
              });
            }
          }
          return;
        }

        const liveSnap = applyHighlightClipToSnapshot(
          highlightResult.initialSnapshot,
          clip,
          clipTimeRef.current,
          { isInSlowMo: nearClimax },
        );
        controllerRef.current?.updateSnapshot(liveSnap);

        const totalGoals = liveSnap.stats.home.goals + liveSnap.stats.away.goals;
        if (totalGoals > prevGoalsRef.current) {
          prevGoalsRef.current = totalGoals;
          matchAudioEngine.playGoalRoar();
        }

        uiSyncAccum += dt;
        if (uiSyncAccum >= 0.08) {
          uiSyncAccum = 0;
          setClipLocalTime(clipTimeRef.current);
          setSnapshot(liveSnap);
        }
        return;
      }

      // Full continuous sim mode (optional inspector view)
      const eng = engineRef.current;
      if (!eng) return;

      const snap = eng.step(dt, speedMultiplier);
      controllerRef.current?.updateSnapshot(snap);

      const totalGoals = snap.stats.home.goals + snap.stats.away.goals;
      if (totalGoals > prevGoalsRef.current) {
        prevGoalsRef.current = totalGoals;
        matchAudioEngine.playGoalRoar();
      }

      if (snap.phase === 'full_time' && !completedIdsRef.current.has(snap.matchId)) {
        completedIdsRef.current.add(snap.matchId);
        matchAudioEngine.playWhistle();
        onRecordMatchComplete({
          matchId: snap.matchId,
          homeClub: snap.home.clubName,
          awayClub: snap.away.clubName,
          homeGoals: snap.stats.home.goals,
          awayGoals: snap.stats.away.goals,
          competition: `GTEX Premier League · ${selectedOpponent.tierLabel}`,
          isChallengeMatch: true,
        });
      }

      uiSyncAccum += dt;
      if (uiSyncAccum >= 0.12 || snap.phase === 'halftime' || snap.phase === 'full_time') {
        uiSyncAccum = 0;
        setSnapshot({
          ...snap,
          stats: { home: { ...snap.stats.home }, away: { ...snap.stats.away } },
          events: [...snap.events],
          players: snap.players.map((p) => ({ ...p })),
          ball: { ...snap.ball },
        });
      }
    }, 33);

    return () => clearInterval(intervalId);
  }, [isPlaying, playbackMode, highlightResult, speedMultiplier, onRecordMatchComplete, selectedOpponent.tierLabel]);

  const totalPoss = Math.max(
    1,
    snapshot.stats.home.possessionTicks + snapshot.stats.away.possessionTicks,
  );
  const homePossPct = Math.round((snapshot.stats.home.possessionTicks / totalPoss) * 100);
  const awayPossPct = 100 - homePossPct;

  const formattedClock = `${String(snapshot.minute).padStart(2, '0')}:${String(
    Math.floor(snapshot.clockSeconds % 60),
  ).padStart(2, '0')}`;

  const phaseLabel =
    playbackMode === 'highlights'
      ? highlightsFinished
        ? 'FULL-TIME'
        : activeClip
          ? `KEY ACTION ${activeClipIdx + 1}/${highlightResult.clips.length} · ${getHighlightBadgeMeta(activeClip.type).label}`
          : 'EXTENDED ACTIONS'
      : snapshot.slowMoTimer > 0
        ? 'REPLAY 0.35×'
        : snapshot.phase === 'first_half'
          ? 'FIRST HALF'
          : snapshot.phase === 'halftime'
            ? 'HALF-TIME'
            : snapshot.phase === 'second_half'
              ? 'SECOND HALF'
              : snapshot.phase === 'full_time'
                ? 'FULL-TIME'
                : 'KICKOFF';

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    matchAudioEngine.setMuted(!next);
    if (next) matchAudioEngine.playWhistle();
  };

  const handleApplyLiveTactics = (approach: TacticalApproach) => {
    setHomeApproachOverride(approach);
    if (playbackMode === 'full_sim') {
      const eng = engineRef.current;
      if (eng) {
        const preset = TACTICAL_PRESETS.find((t) => t.approach === approach) || TACTICAL_PRESETS[0];
        const mentalityVal =
          mentalityPreset === 'attacking' ? 78 : mentalityPreset === 'defensive' ? 32 : 58;
        eng.applyManagerTactics('home', {
          approach: preset.approach,
          defensiveLineHeight: preset.defLine,
          pressingIntensity: preset.press,
          width: preset.width,
          tempo: preset.tempo,
          mentality: mentalityVal,
        });
        setSnapshot({ ...eng.getSnapshot() });
      }
    }
    liveCommentary.triggerTacticalPulse();
  };

  const handleApplyMentality = (nextMentality: MentalityPreset) => {
    setMentalityPreset(nextMentality);
    if (playbackMode === 'full_sim') {
      const eng = engineRef.current;
      if (eng) {
        const mentalityVal =
          nextMentality === 'attacking' ? 82 : nextMentality === 'defensive' ? 30 : 58;
        eng.applyManagerTactics('home', { mentality: mentalityVal });
        setSnapshot({ ...eng.getSnapshot() });
      }
    }
    liveCommentary.triggerTacticalPulse();
  };

  const handleHalftimeAdjustment = (approach: TacticalApproach) => {
    handleApplyLiveTactics(approach);
    const eng = engineRef.current;
    if (!eng) return;
    eng.setPhase('second_half');
    matchAudioEngine.playWhistle();
    setSnapshot({ ...eng.getSnapshot() });
  };

  const homePlayers = snapshot.players.filter((p) => p.team === 'home');
  const activeBannerAccent = snapshot.latestBanner?.accent || 'gold';
  const bannerBorderClass =
    activeBannerAccent === 'danger'
      ? 'border-[#EF4444]'
      : activeBannerAccent === 'emerald'
        ? 'border-[#22C58B]'
        : activeBannerAccent === 'info'
          ? 'border-[#60A5FA]'
          : 'border-[#D4AF37]';
  const bannerTitleClass =
    activeBannerAccent === 'danger'
      ? 'text-[#F87171]'
      : activeBannerAccent === 'emerald'
        ? 'text-[#22C58B]'
        : activeBannerAccent === 'info'
          ? 'text-[#93C5FD]'
          : 'text-[#E8C766]';

  const clipProgressPct = activeClip
    ? Math.min(100, (clipLocalTime / Math.max(0.1, activeClip.durationSeconds)) * 100)
    : 0;

  const xgTimelinePoints =
    playbackMode === 'highlights'
      ? (highlightResult.finalSnapshot.xgTimeline ?? [])
      : (snapshot.xgTimeline ?? []);
  const xgTimelineMoments =
    playbackMode === 'highlights'
      ? (highlightResult.finalSnapshot.xgKeyMoments ?? [])
      : (snapshot.xgKeyMoments ?? []);
  const xgCurrentMinute =
    playbackMode === 'highlights' && highlightsFinished ? 90 : snapshot.minute;

  const handleSelectXgMinute =
    playbackMode === 'highlights' && highlightResult.clips.length > 0
      ? (clickedMinute: number) => {
          let bestIdx = 0;
          let bestDiff = Infinity;
          for (let i = 0; i < highlightResult.clips.length; i++) {
            const diff = Math.abs(highlightResult.clips[i].minute - clickedMinute);
            if (diff < bestDiff) {
              bestDiff = diff;
              bestIdx = i;
            }
          }
          jumpToClip(bestIdx);
        }
      : undefined;

  return (
    <div className="space-y-4">
      {/* Matchday Header & View Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F2F5FA]">
            GTEX Premier League · 3D Matchday Broadcast
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#9BAAC2] mt-0.5">
            <span>
              {playbackMode === 'highlights'
                ? 'Extended Key Actions Only (Goals · Big Saves · Missed Chances · Offside · Cards)'
                : 'Continuous 90-Minute Tactical Sim (gtex-possession-2)'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Manager: {snapshot.home.managerName} ({snapshot.home.tactics.formation})
            </span>
          </div>
        </div>

        {/* Mode + 3D/2D Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#0F1C30] border border-[#1E3250] rounded-lg">
            <button
              type="button"
              onClick={() => setPlaybackMode('highlights')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                playbackMode === 'highlights'
                  ? 'bg-[#22C58B] text-[#05120D]'
                  : 'text-[#9BAAC2] hover:text-[#F2F5FA]'
              }`}
            >
              Extended Actions
            </button>
            <button
              type="button"
              onClick={() => setPlaybackMode('full_sim')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                playbackMode === 'full_sim'
                  ? 'bg-[#223B61] text-[#F2F5FA]'
                  : 'text-[#9BAAC2] hover:text-[#F2F5FA]'
              }`}
            >
              Full Sim
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#0F1C30] border border-[#1E3250] rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('3d')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                viewMode === '3d' ? 'bg-[#D4AF37] text-[#08111E]' : 'text-[#9BAAC2] hover:text-[#F2F5FA]'
              }`}
            >
              <GtexIcon name="cube" size={14} />
              <span>3D Broadcast</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('2d')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                viewMode === '2d' ? 'bg-[#D4AF37] text-[#08111E]' : 'text-[#9BAAC2] hover:text-[#F2F5FA]'
              }`}
            >
              <GtexIcon name="map-trifold" size={14} />
              <span>2D Tactical</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSpectatorMode((s) => !s)}
            className={`px-3 py-2 text-xs font-semibold rounded-lg border flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              spectatorMode
                ? 'bg-[#1a3457] border-[#4E8DF5] text-[#F2F5FA]'
                : 'bg-[#0F1C30] border-[#1E3250] text-[#9BAAC2] hover:text-[#F2F5FA]'
            }`}
          >
            <GtexIcon name="broadcast" size={14} />
            <span>{spectatorMode ? 'TV Feed On' : 'TV Spectator'}</span>
          </button>
        </div>
      </div>

      {/* Main GTEX Premier League 3D / 2D Stadium Broadcast Frame + Attached Key Actions Reel & Controls */}
      <div className="rounded-xl overflow-hidden border border-[#1E3250] bg-[#060E1A] shadow-2xl">
        {/* Live 3D / 2D Stadium Viewport */}
        <div className="relative w-full h-[500px] sm:h-[590px] bg-[#060E1A] overflow-hidden">
          {viewMode === '3d' ? (
            <div
              ref={mount3DRef}
              data-testid="gtex-match-3d-canvas"
              className="relative w-full h-full"
            />
          ) : (
            <Pitch2DCanvas snapshot={snapshot} />
          )}

          {webglStatus === 'lost' && viewMode === '3d' && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#08111E]/95 p-6 text-center">
              <p className="font-display text-2xl text-[#E8C766]">WebGL Context Interrupted</p>
              <p className="text-xs text-[#9BAAC2] mt-1 mb-4">
                Switch instantaneously to the 2D Tactical Pitch without losing authoritative match state.
              </p>
              <button
                type="button"
                onClick={() => setViewMode('2d')}
                className="px-4 py-2 text-xs font-semibold bg-[#D4AF37] text-[#08111E] rounded-lg cursor-pointer"
              >
                Continue in 2D Tactical View
              </button>
            </div>
          )}

          {/* Top-Left GTEX PREMIER LEAGUE TV Broadcast Scorebug */}
          <div className="absolute top-3 left-3 z-10 pointer-events-auto">
            <div className="inline-block px-2 py-0.5 rounded-xs bg-[#08111E]/90 border border-[#2E4A73]/60 text-[10px] font-bold tracking-[0.14em] text-[#F2F5FA] uppercase mb-1 shadow">
              GTEX PREMIER LEAGUE
            </div>
            <div className="flex items-stretch rounded-md overflow-hidden border border-[#2E4A73]/80 shadow-xl bg-[#08111E]/92">
              <div
                className="px-2.5 sm:px-3.5 py-1.5 flex items-center gap-2"
                style={{ backgroundColor: snapshot.home.kit.primary }}
              >
                <span className="font-display text-sm sm:text-base font-bold tracking-wide text-[#F8FAFC] whitespace-nowrap">
                  {snapshot.home.shortCode}
                </span>
              </div>
              <div className="px-3 py-1.5 bg-[#08111E] font-mono-tabular text-sm sm:text-base font-bold text-[#F2F5FA] flex items-center whitespace-nowrap">
                {snapshot.stats.home.goals} – {snapshot.stats.away.goals}
              </div>
              <div
                className="px-2.5 sm:px-3.5 py-1.5 flex items-center gap-2"
                style={{ backgroundColor: snapshot.away.kit.primary }}
              >
                <span className="font-display text-sm sm:text-base font-bold tracking-wide text-[#F8FAFC] whitespace-nowrap">
                  {snapshot.away.shortCode}
                </span>
              </div>
              <div className="px-2.5 sm:px-3.5 py-1.5 bg-[#050B14] border-l border-[#1E3250] font-mono-tabular text-xs sm:text-sm font-bold text-[#E8C766] flex items-center whitespace-nowrap">
                {formattedClock}
              </div>
            </div>
            <div className="inline-block mt-1 px-2 py-0.5 rounded-xs bg-[#08111E]/85 text-[10px] font-semibold tracking-wider text-[#CBD5E1]">
              {phaseLabel}
            </div>
          </div>

          {/* Right-Side Collapsible Broadcast Rail (Weather, Crowd, GTEX LIVE FEED, LEAGUE TABLE) */}
          {rightRailVisible ? (
            <BroadcastRightFeedRail
              snapshot={snapshot}
              lightingMode={lightingMode}
              entries={liveCommentary.entries}
              isStreaming={liveCommentary.isStreaming}
              onRequestTacticalPulse={liveCommentary.triggerTacticalPulse}
              onHideRail={() => setRightRailVisible(false)}
            />
          ) : (
            <div className="hidden lg:block absolute top-3 right-3 z-10 pointer-events-auto">
              <button
                type="button"
                onClick={() => setRightRailVisible(true)}
                className="gx-hud-surface px-3 py-1.5 text-xs font-semibold text-[#E8C766] hover:text-[#F2F5FA] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <GtexIcon name="broadcast" size={13} />
                <span>Show Live Feed &amp; Table</span>
              </button>
            </div>
          )}

          {/* Advancing Play Clock-Skip Transition Banner */}
          {clockSkipLabel && (
            <div
              data-testid="gtex-clock-skip-banner"
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 gx-hud-surface border-[#D4AF37]/80 px-6 py-3 text-center pointer-events-none"
            >
              <div className="font-mono-tabular text-sm font-bold text-[#E8C766] tracking-[0.14em]">
                {clockSkipLabel}
              </div>
              <div className="text-[11px] text-[#9BAAC2] mt-0.5">
                Next decisive extended moment loading...
              </div>
            </div>
          )}

          {/* Dynamic Goal / Offside / Red Card / Save Broadcast Banner */}
          {snapshot.latestBanner && !clockSkipLabel && (
            <div
              className={`absolute top-20 left-1/2 -translate-x-1/2 z-10 gx-hud-surface ${bannerBorderClass} px-5 py-2 text-center pointer-events-none`}
            >
              <div className={`font-display text-lg font-bold tracking-wide ${bannerTitleClass}`}>
                {snapshot.latestBanner.title}
              </div>
              <div className="text-xs text-[#F2F5FA]">{snapshot.latestBanner.subtitle}</div>
            </div>
          )}

          {/* Bottom-Left Active Player Spotlight Card */}
          <div className="absolute bottom-3 left-3 z-10 hidden sm:block">
            <ActivePlayerSpotlightCard snapshot={snapshot} />
          </div>

          {/* Bottom-Center Translucent Tactical Radar Minimap */}
          {viewMode === '3d' && (
            <div
              className={`absolute bottom-3 z-10 transition-transform ${
                rightRailVisible ? 'left-[42%] -translate-x-1/2' : 'left-1/2 -translate-x-1/2'
              }`}
            >
              <PitchRadarOverlay snapshot={snapshot} />
            </div>
          )}

          {/* Bottom-Right Compact Match Stats Card */}
          <div
            className={`absolute bottom-3 z-10 ${
              rightRailVisible ? 'right-[272px]' : 'right-3'
            }`}
          >
            <BroadcastMatchStatsOverlay
              snapshot={snapshot}
              homePossPct={homePossPct}
              awayPossPct={awayPossPct}
            />
          </div>

          {/* Compact Streaming Commentary Ticker for mobile/tablet */}
          <div className="lg:hidden">
            <BroadcastCommentaryTickerBar
              activeEntry={liveCommentary.activeEntry}
              isStreaming={liveCommentary.isStreaming}
              expanded={mobileTickerExpanded}
              onToggleExpanded={() => setMobileTickerExpanded((v) => !v)}
              onRequestTacticalPulse={liveCommentary.triggerTacticalPulse}
              dockExpanded={false}
            />
          </div>

          {/* Half-Time Studio Overlay (full_sim only) */}
          {playbackMode === 'full_sim' && snapshot.phase === 'halftime' && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#060E1A]/85 p-4">
              <div className="w-full max-w-xl gx-elevated p-5 space-y-4 border-[#D4AF37]/50">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-[#D4AF37]">Half-Time Broadcast Studio</div>
                    <h3 className="font-display text-2xl font-bold text-[#F2F5FA]">
                      {snapshot.home.clubName} {snapshot.stats.home.goals} –{' '}
                      {snapshot.stats.away.goals} {snapshot.away.clubName}
                    </h3>
                  </div>
                  <span className="font-mono-tabular text-xs text-[#9BAAC2]">
                    Avg Stamina: {snapshot.stats.home.avgStaminaPct}% vs{' '}
                    {snapshot.stats.away.avgStaminaPct}%
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => handleHalftimeAdjustment('tiki-taka')}
                    className="p-3 text-left gx-well hover:border-[#D4AF37] cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-[#E8C766]">Tiki-Taka Carousel</div>
                    <div className="text-[11px] text-[#9BAAC2] mt-0.5">Tight 9m triangles, rapid 1-2s</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleHalftimeAdjustment('high-press')}
                    className="p-3 text-left gx-well hover:border-[#D4AF37] cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-[#E8C766]">High Press Push</div>
                    <div className="text-[11px] text-[#9BAAC2] mt-0.5">Higher line, intense regains</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleHalftimeAdjustment('low-block-counter')}
                    className="p-3 text-left gx-well hover:border-[#D4AF37] cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-[#E8C766]">Compact Counter</div>
                    <div className="text-[11px] text-[#9BAAC2] mt-0.5">Deep block, fast vertical balls</div>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Full-Time Post-Match Studio Report */}
          {(highlightsFinished || (playbackMode === 'full_sim' && snapshot.phase === 'full_time')) && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#060E1A]/88 p-4">
              <div className="w-full max-w-xl gx-elevated p-6 space-y-4 border-[#D4AF37]/60">
                <div className="text-xs font-semibold text-[#D4AF37]">
                  Post-Match Broadcast Studio · Grounded Match Report
                </div>
                <h3 className="font-display text-3xl font-bold text-[#F2F5FA]">
                  {snapshot.home.clubName} {snapshot.stats.home.goals} –{' '}
                  {snapshot.stats.away.goals} {snapshot.away.clubName}
                </h3>
                <div className="grid grid-cols-3 gap-3 text-center gx-well p-3 font-mono-tabular text-xs">
                  <div>
                    <div className="text-[#9BAAC2]">Shots (On Target)</div>
                    <div className="text-[#F2F5FA] font-semibold mt-1">
                      {snapshot.stats.home.shots} ({snapshot.stats.home.shotsOnTarget}) ·{' '}
                      {snapshot.stats.away.shots} ({snapshot.stats.away.shotsOnTarget})
                    </div>
                  </div>
                  <div>
                    <div className="text-[#9BAAC2]">Expected Goals (xG)</div>
                    <div className="text-[#E8C766] font-semibold mt-1">
                      {snapshot.stats.home.xg.toFixed(2)} – {snapshot.stats.away.xg.toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#9BAAC2]">Possession</div>
                    <div className="text-[#22C58B] font-semibold mt-1">
                      {homePossPct}% – {awayPossPct}%
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {playbackMode === 'highlights' && highlightResult.clips.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        jumpToClip(0);
                        setIsPlaying(true);
                      }}
                      className="px-4 py-2.5 text-xs font-semibold bg-[#0F1C30] border border-[#2E4A73] text-[#F2F5FA] hover:border-[#D4AF37] rounded-lg cursor-pointer"
                    >
                      Replay Extended Actions
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMatchSeed((s) => s + 1)}
                    className="px-5 py-2.5 text-xs font-semibold bg-[#D4AF37] hover:bg-[#E8C766] text-[#08111E] rounded-lg cursor-pointer"
                  >
                    Play New Fixture
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Extended Key Actions Timeline Reel */}
        {playbackMode === 'highlights' && highlightResult.clips.length > 0 && (
          <div
            data-testid="gtex-highlights-reel"
            className="bg-[#07101E] border-t border-[#1E3250] px-3 py-2 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-2 text-[#9BAAC2] font-semibold">
                <span className="text-[#E8C766] uppercase tracking-wider">Key Actions Reel</span>
                <span className="font-mono-tabular text-[#6B7E9B]">
                  {highlightResult.clips.length} decisive moments from 90&apos;
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => jumpToClip(Math.max(0, activeClipIdx - 1))}
                  disabled={activeClipIdx === 0}
                  className="px-2 py-0.5 text-[11px] rounded border border-[#1E3250] text-[#CBD5E1] disabled:opacity-40 hover:border-[#D4AF37] cursor-pointer"
                >
                  Prev Action
                </button>
                <button
                  type="button"
                  onClick={() => jumpToClip(Math.min(highlightResult.clips.length - 1, activeClipIdx + 1))}
                  disabled={activeClipIdx >= highlightResult.clips.length - 1}
                  className="px-2 py-0.5 text-[11px] rounded border border-[#1E3250] text-[#CBD5E1] disabled:opacity-40 hover:border-[#D4AF37] cursor-pointer"
                >
                  Next Action
                </button>
              </div>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {highlightResult.clips.map((clip, idx) => {
                const badge = getHighlightBadgeMeta(clip.type);
                const isActive = idx === activeClipIdx && !highlightsFinished;
                return (
                  <button
                    key={clip.id}
                    type="button"
                    onClick={() => jumpToClip(idx)}
                    data-testid={`gtex-highlight-chip-${idx}`}
                    className={`shrink-0 px-2.5 py-1 rounded border text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                      isActive
                        ? `${badge.colorClass} ring-1 ring-white/40`
                        : 'bg-[#0C192C] border-[#1E3250] text-[#9BAAC2] hover:text-[#F2F5FA] hover:border-[#2E4A73]'
                    }`}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: badge.dotColor }}
                    />
                    <span className="font-mono-tabular">{clip.minute}&apos;</span>
                    <span>{badge.label}</span>
                  </button>
                );
              })}
            </div>
            {activeClip && (
              <div className="h-1 w-full bg-[#12233B] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#E8C766] transition-[width] duration-75"
                  style={{ width: `${clipProgressPct}%` }}
                />
              </div>
            )}
          </div>
        )}

        {/* Attached Broadcast Controls & Live Touchline Tactics Bar */}
        <div className="bg-[#0B1628] border-t border-[#1E3250] px-3 py-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                aria-label={isPlaying ? 'Pause match' : 'Play match'}
                className="px-3 py-1.5 text-xs font-semibold bg-[#D4AF37] text-[#08111E] rounded-md flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <GtexIcon name={isPlaying ? 'pause' : 'play'} weight="fill" size={13} />
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>
              {playbackMode === 'full_sim' && (
                <button
                  type="button"
                  onClick={() => setSpeedMultiplier((s) => (s === 10 ? 24 : s === 24 ? 48 : 10))}
                  className="px-2.5 py-1.5 text-xs font-mono-tabular text-[#F2F5FA] bg-[#0F1C30] border border-[#1E3250] rounded-md cursor-pointer whitespace-nowrap"
                >
                  {speedMultiplier === 10 ? '1× Live' : speedMultiplier === 24 ? '2.5× Fast' : '5× Rapid'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setMatchSeed((s) => s + 1)}
                aria-label="New fixture"
                title="Generate new match"
                className="p-1.5 text-[#9BAAC2] hover:text-[#F2F5FA] bg-[#0F1C30] border border-[#1E3250] rounded-md cursor-pointer"
              >
                <GtexIcon name="arrow-counter-clockwise" size={14} />
              </button>
              <button
                type="button"
                onClick={handleToggleSound}
                aria-label={soundEnabled ? 'Mute audio' : 'Enable audio'}
                className="p-1.5 text-[#9BAAC2] hover:text-[#F2F5FA] bg-[#0F1C30] border border-[#1E3250] rounded-md cursor-pointer"
              >
                <GtexIcon name={soundEnabled ? 'speaker-high' : 'speaker-slash'} size={14} />
              </button>
            </div>

            {viewMode === '3d' && (
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    ['auto_tv', 'Auto TV'],
                    ['broadcast_main', 'Main Cam'],
                    ['tactical_high', 'Tactical'],
                    ['sideline', 'Sideline'],
                    ['goal_cam', 'Box Cam'],
                    ['closeup_ball', 'Close'],
                  ] as Array<[BroadcastCameraMode, string]>
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setCameraMode(mode)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap ${
                      cameraMode === mode
                        ? 'bg-[#223B61] text-[#E8C766] border border-[#D4AF37]/60'
                        : 'text-[#9BAAC2] hover:text-[#F2F5FA]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {viewMode === '3d' && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setShowPlayerNames3D((v) => !v)}
                  aria-pressed={showPlayerNames3D}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer whitespace-nowrap border ${
                    showPlayerNames3D
                      ? 'bg-[#1a3052] border-[#D4AF37]/60 text-[#E8C766]'
                      : 'bg-transparent border-[#1E3250] text-[#9BAAC2] hover:text-[#F2F5FA]'
                  }`}
                >
                  {showPlayerNames3D ? '3D Names + Stamina' : '3D Names Off'}
                </button>
                <span aria-hidden="true" className="text-[#2E4A73] mx-0.5">|</span>
                {(
                  [
                    ['daylight', 'Day'],
                    ['golden_hour', 'Dusk'],
                    ['night_floodlit', 'Night'],
                  ] as Array<[StadiumLightingMode, string]>
                ).map(([lm, label]) => (
                  <button
                    key={lm}
                    type="button"
                    onClick={() => setLightingMode(lm)}
                    className={`px-2 py-1 text-[11px] rounded cursor-pointer whitespace-nowrap ${
                      lightingMode === lm
                        ? 'bg-[#1a3052] text-[#F2F5FA]'
                        : 'text-[#6B7E9B] hover:text-[#F2F5FA]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#162742]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[#9BAAC2] mr-1">
                Live Tactics:
              </span>
              {TACTICAL_PRESETS.map((preset) => {
                const active = snapshot.home.tactics.approach === preset.approach;
                return (
                  <button
                    key={preset.approach}
                    type="button"
                    onClick={() => handleApplyLiveTactics(preset.approach)}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded border transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#16362d] border-[#22C58B] text-[#22C58B]'
                        : 'bg-[#08111E] border-[#1E3250] text-[#9BAAC2] hover:text-[#F2F5FA]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[#9BAAC2] mr-1">Mentality:</span>
              {(
                [
                  ['defensive', 'Defensive'],
                  ['balanced', 'Balanced'],
                  ['attacking', 'Attacking'],
                ] as Array<[MentalityPreset, string]>
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleApplyMentality(m)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded border transition-colors cursor-pointer whitespace-nowrap ${
                    mentalityPreset === m
                      ? 'bg-[#223B61] border-[#D4AF37] text-[#E8C766]'
                      : 'bg-[#08111E] border-[#1E3250] text-[#9BAAC2] hover:text-[#F2F5FA]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Below-Viewport: Interactive xG Timeline & Momentum Shift Chart (Zero-SVG Canvas) */}
      <MatchXgTimelineChart
        homeShortCode={snapshot.home.shortCode}
        awayShortCode={snapshot.away.shortCode}
        homeClubName={snapshot.home.clubName}
        awayClubName={snapshot.away.clubName}
        points={xgTimelinePoints}
        keyMoments={xgTimelineMoments}
        currentMinute={xgCurrentMinute}
        isHighlightsMode={playbackMode === 'highlights'}
        onSelectMinute={handleSelectXgMinute}
      />

      {/* Below-Viewport: Challenge Ladder + Live Match Stats & Stamina + Full AI Commentary & Tactical Desk */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 gx-panel p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#F2F5FA]">
              GTEX Challenge Opponents
            </h2>
            <span className="text-[11px] text-[#22C58B]">Zero Market Mutation</span>
          </div>
          <div className="space-y-2">
            {worldState.challengeClubs.map((opp) => {
              const active = opp.key === selectedOpponentKey;
              return (
                <button
                  key={opp.key}
                  type="button"
                  onClick={() => setSelectedOpponentKey(opp.key)}
                  className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#162742] border-[#D4AF37]'
                      : 'bg-[#0A1526] border-[#1E3250] hover:border-[#2E4A73]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#F2F5FA]">{opp.name}</span>
                    <span className="font-mono-tabular text-xs font-semibold text-[#E8C766]">
                      GSI {opp.avgGsi}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#9BAAC2] mt-0.5">
                    {opp.tierLabel} · {opp.tactics.formation} · {opp.managerName}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-4 gx-panel p-4 space-y-3">
          <h2 className="font-display text-lg font-bold text-[#F2F5FA]">
            Live Telemetry &amp; Individual Stamina
          </h2>
          <div className="grid grid-cols-3 gap-2 text-center gx-well p-2.5 font-mono-tabular text-xs">
            <div>
              <div className="text-[#9BAAC2]">Possession</div>
              <div className="text-[#F2F5FA] font-semibold mt-0.5">
                {homePossPct}% / {awayPossPct}%
              </div>
            </div>
            <div>
              <div className="text-[#9BAAC2]">Shots / xG</div>
              <div className="text-[#E8C766] font-semibold mt-0.5">
                {snapshot.stats.home.shots} ({snapshot.stats.home.xg.toFixed(2)})
              </div>
            </div>
            <div>
              <div className="text-[#9BAAC2]">Def Line</div>
              <div className="text-[#22C58B] font-semibold mt-0.5">
                {snapshot.stats.home.avgDefensiveLineX}m
              </div>
            </div>
          </div>

          <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
            {homePlayers.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-2 text-xs">
                <div className="truncate min-w-0 flex-1 text-[#F2F5FA]">
                  <span className="font-mono-tabular text-[#6B7E9B] mr-1.5">#{p.shirtNumber}</span>
                  <span>{p.name}</span>
                  {p.isSubstitute && <span className="text-[#22C58B] ml-1">(Sub)</span>}
                  {p.redCarded && <span className="text-[#F87171] ml-1">(RED)</span>}
                </div>
                <span className="text-[10px] text-[#9BAAC2] w-20 truncate text-right">
                  {p.tacticalIntent.replace(/_/g, ' ')}
                </span>
                <div className="w-16 h-1.5 bg-[#050B14] rounded overflow-hidden shrink-0">
                  <div
                    className="h-full"
                    style={{
                      width: `${Math.round(p.staminaPct)}%`,
                      backgroundColor:
                        p.staminaPct > 65 ? '#22C58B' : p.staminaPct > 38 ? '#EFA83B' : '#F0523A',
                    }}
                  />
                </div>
                <span className="font-mono-tabular text-[11px] w-8 text-right text-[#9BAAC2]">
                  {Math.round(p.staminaPct)}%
                </span>
              </div>
            ))}
          </div>
        </div>

        <LiveCommentaryDeskPanel
          entries={liveCommentary.entries}
          isStreaming={liveCommentary.isStreaming}
          autoStreamEnabled={liveCommentary.autoStreamEnabled}
          onToggleAutoStream={() => liveCommentary.setAutoStreamEnabled((v) => !v)}
          onRequestTacticalPulse={liveCommentary.triggerTacticalPulse}
          filter={commentaryFilter}
          onChangeFilter={setCommentaryFilter}
          provider={liveCommentary.activeProvider}
          subsUsed={snapshot.stats.home.substitutionsUsed}
          finalThirdRegains={snapshot.stats.home.finalThirdRegains}
        />
      </div>
    </div>
  );
};
