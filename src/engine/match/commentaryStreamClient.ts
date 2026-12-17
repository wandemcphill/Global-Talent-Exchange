import {
  CommentaryProviderSource,
  CommentaryStreamRequestPayload,
  composeGroundedEventCommentary,
  composeGroundedTacticalAnalysis,
  GroundedCommentaryDraft,
  tokenizeForBroadcastStream,
} from './liveCommentaryEngine';

export interface CommentaryStreamCallbacks {
  onMeta: (meta: {
    headline: string;
    tone: GroundedCommentaryDraft['tone'];
    tacticalTag: string;
    zoneLabel: string;
    provider: CommentaryProviderSource;
  }) => void;
  onToken: (delta: string) => void;
  onDone: (finalText: string, provider: CommentaryProviderSource) => void;
  onError?: (err: Error) => void;
}

interface SseEventPacket {
  type: 'meta' | 'token' | 'done' | 'error';
  headline?: string;
  tone?: GroundedCommentaryDraft['tone'];
  tacticalTag?: string;
  zoneLabel?: string;
  provider?: CommentaryProviderSource;
  delta?: string;
  text?: string;
  message?: string;
}

/**
 * Streams real-time AI match commentary and tactical analysis from POST /api/v2/commentary/stream
 * using HTTP Server-Sent Events (SSE). Automatically falls back to local deterministic token streaming
 * when running as a static SPA bundle without the Express SSE proxy.
 */
export async function streamLiveMatchCommentary(
  payload: CommentaryStreamRequestPayload,
  callbacks: CommentaryStreamCallbacks,
  signal: AbortSignal,
): Promise<void> {
  try {
    const response = await fetch('/api/v2/commentary/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(payload),
      signal,
    });

    if (!response.ok || !response.body) {
      throw new Error(`SSE unavailable (${response.status})`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';
    let activeProvider: CommentaryProviderSource = 'gtex_grounded_sse';
    let finished = false;

    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';

      for (const frame of frames) {
        const lines = frame.split('\n');
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const rawJson = line.slice(5).trim();
          if (!rawJson || rawJson === '[DONE]') continue;
          let packet: SseEventPacket;
          try {
            packet = JSON.parse(rawJson) as SseEventPacket;
          } catch {
            continue;
          }

          if (packet.type === 'meta') {
            activeProvider = packet.provider ?? 'gtex_grounded_sse';
            callbacks.onMeta({
              headline: packet.headline ?? 'Live Broadcast Feed',
              tone: packet.tone ?? 'play_by_play',
              tacticalTag: packet.tacticalTag ?? 'Live Phase',
              zoneLabel: packet.zoneLabel ?? payload.tacticalContext.ballZone.label,
              provider: activeProvider,
            });
          } else if (packet.type === 'token' && typeof packet.delta === 'string') {
            accumulated += packet.delta;
            callbacks.onToken(packet.delta);
          } else if (packet.type === 'done') {
            finished = true;
            const finalText = (packet.text && packet.text.trim()) || accumulated.trim();
            callbacks.onDone(finalText, packet.provider ?? activeProvider);
          }
        }
      }
    }

    if (!finished && !signal.aborted) {
      callbacks.onDone(accumulated.trim(), activeProvider);
    }
  } catch (err) {
    if (signal.aborted) return;
    // Static-hosting fallback: deterministic token-by-token streaming of the exact same grounded engine
    await streamLocalFallback(payload, callbacks, signal);
    if (err instanceof Error && callbacks.onError) {
      // Non-fatal fallback notice only when caller opts in
      callbacks.onError(err);
    }
  }
}

async function streamLocalFallback(
  payload: CommentaryStreamRequestPayload,
  callbacks: CommentaryStreamCallbacks,
  signal: AbortSignal,
): Promise<void> {
  const draft =
    payload.mode === 'tactical_analysis'
      ? composeGroundedTacticalAnalysis(
          payload.tacticalContext,
          `local-tac-${payload.matchId}-${payload.tacticalContext.minute}`,
        )
      : composeGroundedEventCommentary(payload);

  callbacks.onMeta({
    headline: draft.headline,
    tone: draft.tone,
    tacticalTag: draft.tacticalTag,
    zoneLabel: draft.zoneLabel,
    provider: 'gtex_grounded_local',
  });

  const tokens = tokenizeForBroadcastStream(draft.text);
  let built = '';
  for (const token of tokens) {
    if (signal.aborted) return;
    built += token;
    callbacks.onToken(token);
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, 34);
      signal.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
  }

  if (!signal.aborted) {
    callbacks.onDone(built.trim(), 'gtex_grounded_local');
  }
}
