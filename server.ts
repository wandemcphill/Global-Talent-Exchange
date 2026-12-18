import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CommentaryStreamRequestPayload,
  composeGroundedEventCommentary,
  composeGroundedTacticalAnalysis,
  sanitizeCommentaryStreamRequest,
  tokenizeForBroadcastStream,
  verifyCommentaryGrounding,
} from './src/engine/match/liveCommentaryEngine';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_OPENAI_URL = 'https://api.openai.com/v1/chat/completions';
const matchLlmCallCounts = new Map<string, number>();

function resolveSafeLlmEndpoint(): string {
  const raw = process.env.GTE_LIVE_COMMENTARY_LLM_ENDPOINT_URL?.trim();
  if (!raw) return DEFAULT_OPENAI_URL;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return DEFAULT_OPENAI_URL;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return DEFAULT_OPENAI_URL;
    }
    return parsed.toString();
  } catch {
    return DEFAULT_OPENAI_URL;
  }
}

function getServerOpenAiApiKey(): string | null {
  const explicitKey = process.env.GTE_LIVE_COMMENTARY_LLM_API_KEY?.trim();
  if (explicitKey) return explicitKey;
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (openaiKey) return openaiKey;
  return null;
}

function consumeMatchLlmBudget(matchId: string): boolean {
  const maxCallsRaw = Number(process.env.GTE_LIVE_COMMENTARY_MAX_LLM_CALLS_PER_MATCH || 24);
  const maxCalls = Number.isFinite(maxCallsRaw) && maxCallsRaw > 0 ? Math.min(maxCallsRaw, 60) : 24;
  const current = matchLlmCallCounts.get(matchId) || 0;
  if (current >= maxCalls) return false;
  if (matchLlmCallCounts.size > 200) {
    const oldestKey = matchLlmCallCounts.keys().next().value;
    if (oldestKey) matchLlmCallCounts.delete(oldestKey);
  }
  matchLlmCallCounts.set(matchId, current + 1);
  return true;
}

function writeSsePacket(res: express.Response, packet: Record<string, unknown>): void {
  if (res.writableEnded) return;
  res.write(`data: ${JSON.stringify(packet)}\n\n`);
}

function buildOpenAiMessages(payload: CommentaryStreamRequestPayload): Array<{ role: string; content: string }> {
  const ctx = payload.tacticalContext;
  const systemPrompt =
    'You are the live TV broadcast commentator and tactical analyst for Global Talent Exchange (GTEX). ' +
    'Strict rule: ONLY narrate facts present in the authoritative JSON payload. NEVER invent a goal, shot, save, card, or injury not explicitly present in the payload. ' +
    'Keep output to 1-2 crisp, authoritative football broadcast sentences (under 36 words), plain text only, no markdown or emojis.';

  const userPayload =
    payload.mode === 'tactical_analysis'
      ? {
          request: 'Live tactical desk analysis',
          minute: ctx.minute,
          score: `${ctx.homeClubName} ${ctx.homeGoals}-${ctx.awayGoals} ${ctx.awayClubName}`,
          formations: `${ctx.homeFormation} (${ctx.homeApproach}) vs ${ctx.awayFormation} (${ctx.awayApproach})`,
          possessionPct: `${ctx.homePossessionPct}% vs ${ctx.awayPossessionPct}%`,
          xG: `${ctx.homeXg} vs ${ctx.awayXg}`,
          defensiveLineMeters: `${ctx.homeDefLineM}m vs ${ctx.awayDefLineM}m`,
          homeFinalThirdRegains: ctx.homeFinalThirdRegains,
          avgStaminaPct: `${ctx.homeAvgStaminaPct}% vs ${ctx.awayAvgStaminaPct}%`,
          mostFatiguedHomePlayer: ctx.mostFatiguedHomePlayer,
          activeBallZone: ctx.ballZone.label,
        }
      : {
          request: 'Live play-by-play event call',
          minute: payload.event?.minute ?? ctx.minute,
          score: `${ctx.homeClubName} ${ctx.homeGoals}-${ctx.awayGoals} ${ctx.awayClubName}`,
          event: payload.event,
          activeBallZone: ctx.ballZone.label,
          memorySummary: payload.memorySummary,
        };

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: JSON.stringify(userPayload) },
  ];
}

async function streamGroundedDraftSse(
  res: express.Response,
  payload: CommentaryStreamRequestPayload,
  isClientClosed: () => boolean,
): Promise<void> {
  const draft =
    payload.mode === 'tactical_analysis'
      ? composeGroundedTacticalAnalysis(
          payload.tacticalContext,
          `sse-tac-${payload.matchId}-${payload.tacticalContext.minute}`,
        )
      : composeGroundedEventCommentary(payload);

  writeSsePacket(res, {
    type: 'meta',
    headline: draft.headline,
    tone: draft.tone,
    tacticalTag: draft.tacticalTag,
    zoneLabel: draft.zoneLabel,
    provider: 'gtex_grounded_sse',
  });

  const tokens = tokenizeForBroadcastStream(draft.text);
  for (const token of tokens) {
    if (isClientClosed() || res.writableEnded) return;
    writeSsePacket(res, { type: 'token', delta: token });
    await new Promise((resolve) => setTimeout(resolve, 32));
  }

  if (!isClientClosed() && !res.writableEnded) {
    writeSsePacket(res, {
      type: 'done',
      text: draft.text,
      provider: 'gtex_grounded_sse',
    });
    res.end();
  }
}

async function streamOpenAiCommentarySse(
  res: express.Response,
  payload: CommentaryStreamRequestPayload,
  apiKey: string,
  isClientClosed: () => boolean,
): Promise<boolean> {
  const endpoint = resolveSafeLlmEndpoint();
  const model =
    process.env.GTE_LIVE_COMMENTARY_LLM_MODEL?.trim() ||
    process.env.OPENAI_MODEL?.trim() ||
    'gpt-4o-mini';
  const timeoutMs = Math.max(
    1500,
    Math.min(12000, Number(process.env.OPENAI_TIMEOUT_MS || 6500)),
  );

  const fallbackDraft =
    payload.mode === 'tactical_analysis'
      ? composeGroundedTacticalAnalysis(
          payload.tacticalContext,
          `oa-tac-${payload.matchId}-${payload.tacticalContext.minute}`,
        )
      : composeGroundedEventCommentary(payload);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        stream: true,
        temperature: 0.35,
        max_tokens: 90,
        messages: buildOpenAiMessages(payload),
      }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!upstream.ok || !upstream.body) {
      return false;
    }

    writeSsePacket(res, {
      type: 'meta',
      headline: fallbackDraft.headline,
      tone: fallbackDraft.tone,
      tacticalTag: fallbackDraft.tacticalTag,
      zoneLabel: fallbackDraft.zoneLabel,
      provider: 'openai_sse',
    });

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';

    while (!isClientClosed()) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const dataStr = trimmed.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(dataStr) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const delta = parsed.choices?.[0]?.delta?.content;
          if (typeof delta === 'string' && delta.length > 0) {
            fullText += delta;
            writeSsePacket(res, { type: 'token', delta });
          }
        } catch {
          // Ignore partial or heartbeat frames
        }
      }
    }

    if (isClientClosed() || res.writableEnded) return true;

    const eventType = payload.mode === 'tactical_analysis' ? 'tactical_pulse' : (payload.event?.type ?? 'pass');
    const finalText =
      fullText.trim().length > 0 && verifyCommentaryGrounding(fullText, eventType)
        ? fullText.trim()
        : fallbackDraft.text;

    writeSsePacket(res, {
      type: 'done',
      text: finalText,
      provider: 'openai_sse',
    });
    res.end();
    return true;
  } catch {
    clearTimeout(timeoutId);
    return false;
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'gtex-web-shell',
      aiProvider: 'OpenAI',
      openAiConfigured: Boolean(getServerOpenAiApiKey()),
    });
  });

  const requiredMixamoGlbs = [
    '/models/footballer/gtex_home_kit_mixamo.glb',
    '/models/footballer/gtex_mixamo_clips.glb',
  ];
  const requiredAraStaffGlbs = [
    '/models/staff/The_Corporate_High-Flier.glb',
    '/models/staff/The_Female_Executive.glb',
    '/models/staff/The_Doctor.glb',
    '/models/staff/The_Gym_Instructor.glb',
  ];
  const requiredMatchEnvironmentGlbs = [
    '/models/match/football-stadium.glb',
    '/models/match/football_pbr.glb',
    '/models/match/goal_frame.glb',
    '/models/match/dugout_shelter.glb',
    '/models/presentation/cc0_scoreboard.glb',
  ];
  const requiredClubEnvironmentGlbs = [
    '/models/presentation/cc0_championship_trophy.glb',
    '/models/presentation/cc0_ceremony_stage.glb',
    '/models/presentation/cc0_trophy_plinth.glb',
    '/models/presentation/cc0_training_corner.glb',
    '/models/presentation/sovereign_900x_jet.glb',
    '/models/presentation/executive_suv.glb',
    '/models/presentation/veloce_gt9_hypercar.glb',
    '/models/campus/stadium_main.glb',
    '/models/campus/club_hq.glb',
    '/models/campus/academy_complex.glb',
    '/models/campus/elite_academy_complex.glb',
    '/models/campus/high_performance_centre.glb',
    '/models/campus/recovery_hydro_hub.glb',
    '/models/campus/vip_hospitality.glb',
    '/models/campus/executive_fleet_terminal.glb',
    '/models/campus/training_pitch.glb',
    '/models/campus/floodlight_tower.glb',
    '/models/campus/campus_tree_cluster.glb',
    '/models/campus/construction_crane_site.glb',
    '/models/furniture/modern_arm_chair_01.glb',
    '/models/furniture/mid_century_lounge_chair.glb',
    '/models/furniture/Sofa_01.glb',
    '/models/furniture/modern_coffee_table_01.glb',
    '/models/furniture/modern_wooden_cabinet.glb',
    '/models/furniture/potted_plant_04.glb',
    '/models/furniture/modern_ceiling_lamp_01.glb',
  ];

  const knownGlbPaths = [
    ...requiredMixamoGlbs,
    ...requiredAraStaffGlbs,
    ...requiredMatchEnvironmentGlbs,
    ...requiredClubEnvironmentGlbs,
  ];

  app.get('/api/assets/glb-availability', (_req, res) => {
    const publicRoot = path.resolve(__dirname, 'public');
    const distRoot = path.resolve(__dirname, 'dist');
    const assetRoots =
      process.env.NODE_ENV === 'production' ? [distRoot, publicRoot] : [publicRoot];
    const available: Record<string, boolean> = {};
    const missingAssets: string[] = [];
    for (const relUrl of knownGlbPaths) {
      const cleanRel = relUrl.replace(/^\/+/, '');
      const exists = assetRoots.some((rootDir) => {
        const diskPath = path.join(rootDir, cleanRel);
        return fs.existsSync(diskPath) && fs.statSync(diskPath).size > 0;
      });
      available[relUrl] = exists;
      if (!exists) missingAssets.push(relUrl);
    }
    const mixamoReady = requiredMixamoGlbs.every((p) => available[p]);
    const araStaffReady = requiredAraStaffGlbs.every((p) => available[p]);
    const stadiumReady = requiredMatchEnvironmentGlbs.every((p) => available[p]);
    const environmentsReady = requiredClubEnvironmentGlbs.every((p) => available[p]);
    res.json({
      available,
      readiness: {
        mixamoReady,
        araStaffReady,
        stadiumReady,
        environmentsReady,
        allRequiredReady: missingAssets.length === 0,
        bundledCount: knownGlbPaths.length - missingAssets.length,
        totalRequiredCount: knownGlbPaths.length,
        missingAssets,
      },
    });
  });

  app.get('/favicon.ico', (_req, res) => {
    res.status(204).end();
  });

  app.post('/api/v2/commentary/stream', async (req, res) => {
    const sanitized = sanitizeCommentaryStreamRequest(req.body);
    if (!sanitized) {
      res.status(400).json({ error: 'Invalid match commentary stream payload.' });
      return;
    }

    let closed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        closed = true;
      }
    });

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const apiKey = getServerOpenAiApiKey();
    const llmEnabled = process.env.GTE_LIVE_COMMENTARY_LLM_ENABLED !== 'false';

    if (apiKey && llmEnabled && consumeMatchLlmBudget(sanitized.matchId)) {
      const streamedOpenAi = await streamOpenAiCommentarySse(
        res,
        sanitized,
        apiKey,
        () => closed,
      );
      if (streamedOpenAi) return;
    }

    await streamGroundedDraftSse(res, sanitized, () => closed);
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const publicDir = path.resolve(__dirname, 'public');
    app.use(express.static(distDir));
    // vite.config.ts sets build.copyPublicDir: false, so production also serves public/models, fonts, and textures directly
    app.use(express.static(publicDir));
    app.use((req, res) => {
      if (
        req.path.startsWith('/models/') ||
        req.path.startsWith('/textures/') ||
        req.path.startsWith('/fonts/')
      ) {
        res.status(404).json({ error: `Static asset not found: ${req.path}` });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`GTEX Web Shell server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start GTEX server:', err);
  process.exit(1);
});
