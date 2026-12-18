import { useCallback, useEffect, useRef, useState } from 'react';
import { MatchEventRecord, MatchSnapshot } from '../../engine/match/matchTypes';
import {
  advanceCommentaryMemory,
  buildTacticalTelemetryContext,
  CommentaryCategory,
  CommentaryMemoryState,
  CommentaryProviderSource,
  CommentaryStreamRequestPayload,
  createInitialCommentaryMemory,
  LiveCommentaryEntry,
} from '../../engine/match/liveCommentaryEngine';
import { streamLiveMatchCommentary } from '../../engine/match/commentaryStreamClient';

export type { CommentaryFilterMode } from '../../engine/match/liveCommentaryEngine';

interface QueuedCommentaryJob {
  id: string;
  mode: CommentaryCategory;
  minute: number;
  second: number;
  team: 'home' | 'away' | 'neutral';
  eventType: MatchEventRecord['type'] | 'tactical_pulse';
  eventId: string;
  payload: CommentaryStreamRequestPayload;
}

const HIGH_PRIORITY_EVENTS = new Set<MatchEventRecord['type']>([
  'goal',
  'missed_chance',
  'offside_goal',
  'save',
  'shot',
  'substitution',
  'halftime',
  'fulltime',
  'kickoff',
  'yellow_card',
  'red_card',
  'penalty',
  'injury',
]);

export interface UseLiveCommentaryStreamResult {
  entries: LiveCommentaryEntry[];
  activeEntry: LiveCommentaryEntry | null;
  isStreaming: boolean;
  autoStreamEnabled: boolean;
  setAutoStreamEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  activeProvider: CommentaryProviderSource;
  triggerTacticalPulse: () => void;
}

/**
 * React hook that watches authoritative MatchSnapshot updates, queues high-signal match events
 * and periodic tactical analysis pulses, and streams them sequentially via SSE with clean cancellation.
 */
export function useLiveCommentaryStream(snapshot: MatchSnapshot): UseLiveCommentaryStreamResult {
  const [entries, setEntries] = useState<LiveCommentaryEntry[]>([]);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [autoStreamEnabled, setAutoStreamEnabled] = useState<boolean>(true);
  const [activeProvider, setActiveProvider] =
    useState<CommentaryProviderSource>('gtex_grounded_sse');

  const snapshotRef = useRef<MatchSnapshot>(snapshot);
  snapshotRef.current = snapshot;

  const seenEventIdsRef = useRef<Set<string>>(new Set());
  const memoryRef = useRef<CommentaryMemoryState>(createInitialCommentaryMemory());
  const queueRef = useRef<QueuedCommentaryJob[]>([]);
  const activeAbortRef = useRef<AbortController | null>(null);
  const workerBusyRef = useRef<boolean>(false);
  const currentMatchIdRef = useRef<string>('');
  const autoStreamRef = useRef<boolean>(autoStreamEnabled);
  autoStreamRef.current = autoStreamEnabled;

  const pumpQueue = useCallback(() => {
    if (workerBusyRef.current) return;
    const nextJob = queueRef.current.shift();
    if (!nextJob) {
      setIsStreaming(false);
      return;
    }

    workerBusyRef.current = true;
    setIsStreaming(true);

    const abortController = new AbortController();
    activeAbortRef.current = abortController;

    const initialEntry: LiveCommentaryEntry = {
      id: nextJob.id,
      matchId: nextJob.payload.matchId,
      eventId: nextJob.eventId,
      minute: nextJob.minute,
      second: nextJob.second,
      category: nextJob.mode,
      tone: nextJob.mode === 'tactical_analysis' ? 'tactical' : 'play_by_play',
      eventType: nextJob.eventType,
      team: nextJob.team,
      headline:
        nextJob.mode === 'tactical_analysis'
          ? `Tactical Desk · ${nextJob.minute}' Live Analysis`
          : `Live Call · ${nextJob.minute}'`,
      text: '',
      tacticalTag: nextJob.mode === 'tactical_analysis' ? 'Tactical Shape' : 'Live Event',
      zoneLabel: nextJob.payload.tacticalContext.ballZone.label,
      provider: activeProvider,
      isStreaming: true,
      createdAtMs: Date.now(),
    };

    setEntries((prev) => [initialEntry, ...prev].slice(0, 80));

    void streamLiveMatchCommentary(
      nextJob.payload,
      {
        onMeta(meta) {
          if (abortController.signal.aborted) return;
          setActiveProvider(meta.provider);
          setEntries((prev) =>
            prev.map((item) =>
              item.id === nextJob.id
                ? {
                    ...item,
                    headline: meta.headline,
                    tone: meta.tone,
                    tacticalTag: meta.tacticalTag,
                    zoneLabel: meta.zoneLabel,
                    provider: meta.provider,
                  }
                : item,
            ),
          );
        },
        onToken(delta) {
          if (abortController.signal.aborted) return;
          setEntries((prev) =>
            prev.map((item) =>
              item.id === nextJob.id ? { ...item, text: item.text + delta } : item,
            ),
          );
        },
        onDone(finalText, provider) {
          if (abortController.signal.aborted) return;
          setActiveProvider(provider);
          setEntries((prev) =>
            prev.map((item) =>
              item.id === nextJob.id
                ? {
                    ...item,
                    text: finalText || item.text,
                    provider,
                    isStreaming: false,
                  }
                : item,
            ),
          );
        },
      },
      abortController.signal,
    ).finally(() => {
      if (activeAbortRef.current === abortController) {
        activeAbortRef.current = null;
      }
      workerBusyRef.current = false;
      if (!abortController.signal.aborted) {
        pumpQueue();
      } else {
        setIsStreaming(false);
      }
    });
  }, [activeProvider]);

  const enqueueJob = useCallback(
    (job: QueuedCommentaryJob, highPriority: boolean) => {
      if (highPriority) {
        // Keep queue tight so goals/saves/manual tactical reads stream promptly without lag
        queueRef.current = [job, ...queueRef.current.slice(0, 2)];
      } else {
        if (queueRef.current.length >= 3) {
          // Drop stale low-priority chatter when simulation runs at 5x rapid speed
          queueRef.current.shift();
        }
        queueRef.current.push(job);
      }
      pumpQueue();
    },
    [pumpQueue],
  );

  // Reset stream state cleanly whenever a new match/opponent/seed begins
  useEffect(() => {
    if (currentMatchIdRef.current === snapshot.matchId) return;
    currentMatchIdRef.current = snapshot.matchId;

    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    workerBusyRef.current = false;
    queueRef.current = [];
    seenEventIdsRef.current = new Set();
    memoryRef.current = createInitialCommentaryMemory();
    setEntries([]);
    setIsStreaming(false);

    // Immediately stream opening kickoff commentary + opening tactical matchup brief
    const ctx = buildTacticalTelemetryContext(snapshot);
    const kickoffEvt = snapshot.events[0];
    if (kickoffEvt) {
      seenEventIdsRef.current.add(kickoffEvt.id);
      enqueueJob(
        {
          id: `stream-${snapshot.matchId}-${kickoffEvt.id}`,
          mode: 'match_event',
          minute: kickoffEvt.minute,
          second: kickoffEvt.second,
          team: kickoffEvt.team,
          eventType: kickoffEvt.type,
          eventId: kickoffEvt.id,
          payload: {
            matchId: snapshot.matchId,
            mode: 'match_event',
            event: kickoffEvt,
            tacticalContext: ctx,
            memorySummary: {
              homeSaves: 0,
              awaySaves: 0,
              playerGoalsSoFar: 0,
              playerShotsSoFar: 0,
            },
          },
        },
        true,
      );
    }

    memoryRef.current.lastTacticalPulseMinute = 0;
    enqueueJob(
      {
        id: `stream-${snapshot.matchId}-tactical-open`,
        mode: 'tactical_analysis',
        minute: ctx.minute,
        second: 0,
        team: 'neutral',
        eventType: 'tactical_pulse',
        eventId: `tactical-open-${snapshot.matchId}`,
        payload: {
          matchId: snapshot.matchId,
          mode: 'tactical_analysis',
          tacticalContext: ctx,
          memorySummary: {
            homeSaves: 0,
            awaySaves: 0,
            playerGoalsSoFar: 0,
            playerShotsSoFar: 0,
          },
        },
      },
      false,
    );
  }, [snapshot, enqueueJob]);

  // Observe new simulation events & periodic tactical pulses during active play
  useEffect(() => {
    if (!autoStreamRef.current) return;
    if (currentMatchIdRef.current !== snapshot.matchId) return;

    const unseen = snapshot.events
      .filter((evt) => !seenEventIdsRef.current.has(evt.id))
      .reverse(); // chronological order

    const ctx = buildTacticalTelemetryContext(snapshot);

    for (const evt of unseen) {
      seenEventIdsRef.current.add(evt.id);
      memoryRef.current = advanceCommentaryMemory(memoryRef.current, evt);

      // Stream all high-priority events plus tactical duels/recoveries without flooding on routine passes
      const shouldNarrate =
        HIGH_PRIORITY_EVENTS.has(evt.type) ||
        evt.type === 'tackle' ||
        evt.type === 'interception' ||
        memoryRef.current.totalEmitted % 2 === 0;

      if (!shouldNarrate) continue;

      const playerName = evt.playerName || '';
      enqueueJob(
        {
          id: `stream-${snapshot.matchId}-${evt.id}`,
          mode: 'match_event',
          minute: evt.minute,
          second: evt.second,
          team: evt.team,
          eventType: evt.type,
          eventId: evt.id,
          payload: {
            matchId: snapshot.matchId,
            mode: 'match_event',
            event: evt,
            tacticalContext: ctx,
            memorySummary: {
              homeSaves: memoryRef.current.savesByTeam.home,
              awaySaves: memoryRef.current.savesByTeam.away,
              playerGoalsSoFar: playerName ? memoryRef.current.goalsByPlayer[playerName] || 0 : 0,
              playerShotsSoFar: playerName ? memoryRef.current.shotsByPlayer[playerName] || 0 : 0,
            },
          },
        },
        HIGH_PRIORITY_EVENTS.has(evt.type),
      );
    }

    // Periodic AI Tactical Desk breakdown every 12 simulated minutes
    if (
      snapshot.minute >= memoryRef.current.lastTacticalPulseMinute + 12 &&
      snapshot.phase !== 'pre_match' &&
      snapshot.phase !== 'full_time'
    ) {
      memoryRef.current.lastTacticalPulseMinute = snapshot.minute;
      enqueueJob(
        {
          id: `stream-${snapshot.matchId}-tactical-${snapshot.minute}-${Date.now()}`,
          mode: 'tactical_analysis',
          minute: snapshot.minute,
          second: Math.floor(snapshot.clockSeconds % 60),
          team: 'neutral',
          eventType: 'tactical_pulse',
          eventId: `tactical-${snapshot.minute}`,
          payload: {
            matchId: snapshot.matchId,
            mode: 'tactical_analysis',
            tacticalContext: ctx,
            memorySummary: {
              homeSaves: memoryRef.current.savesByTeam.home,
              awaySaves: memoryRef.current.savesByTeam.away,
              playerGoalsSoFar: 0,
              playerShotsSoFar: 0,
            },
          },
        },
        false,
      );
    }
  }, [snapshot, enqueueJob]);

  // Cancel any in-flight SSE request cleanly on unmount
  useEffect(() => {
    return () => {
      activeAbortRef.current?.abort();
    };
  }, []);

  const triggerTacticalPulse = useCallback(() => {
    const snap = snapshotRef.current;
    const ctx = buildTacticalTelemetryContext(snap);
    memoryRef.current.lastTacticalPulseMinute = snap.minute;
    enqueueJob(
      {
        id: `stream-${snap.matchId}-manual-tac-${Date.now()}`,
        mode: 'tactical_analysis',
        minute: snap.minute,
        second: Math.floor(snap.clockSeconds % 60),
        team: 'neutral',
        eventType: 'tactical_pulse',
        eventId: `manual-tac-${Date.now()}`,
        payload: {
          matchId: snap.matchId,
          mode: 'tactical_analysis',
          tacticalContext: ctx,
          memorySummary: {
            homeSaves: memoryRef.current.savesByTeam.home,
            awaySaves: memoryRef.current.savesByTeam.away,
            playerGoalsSoFar: 0,
            playerShotsSoFar: 0,
          },
        },
      },
      true,
    );
  }, [enqueueJob]);

  return {
    entries,
    activeEntry: entries[0] ?? null,
    isStreaming,
    autoStreamEnabled,
    setAutoStreamEnabled,
    activeProvider,
    triggerTacticalPulse,
  };
}
