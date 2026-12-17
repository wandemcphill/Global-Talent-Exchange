import { MatchSnapshot, PitchPlayerState } from '../../engine/match/matchTypes';

export type OverheadNameplateRole =
  | 'ON_BALL'
  | 'RECEIVING'
  | 'PASSED'
  | 'TACKLE'
  | 'PRESSING'
  | 'MARKING'
  | 'TRAILING';

export interface ActiveOverheadNameplate {
  playerId: string;
  shirtNumber: number;
  shortName: string;
  fullName: string;
  team: 'home' | 'away';
  teamColor: string;
  role: OverheadNameplateRole;
  roleLabel: string;
  worldX: number;
  worldY: number;
  worldZ: number;
  staminaPct: number;
  priority: number;
}

export function formatShortSurname(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return 'Player';
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 14);
  const last = parts[parts.length - 1];
  // Preserve short two-part surnames like "De Bruyne" or "van Dijk"
  const prev = parts[parts.length - 2];
  if (prev && prev.length <= 3 && /^(de|van|von|da|di|el|al|la|le)$/i.test(prev)) {
    return `${prev} ${last}`.slice(0, 16);
  }
  return last.slice(0, 14);
}

function getRoleLabel(role: OverheadNameplateRole): string {
  switch (role) {
    case 'ON_BALL':
      return 'ON BALL';
    case 'RECEIVING':
      return 'RECEIVING';
    case 'PASSED':
      return 'PASSED';
    case 'TACKLE':
      return 'TACKLE';
    case 'PRESSING':
      return 'PRESSING';
    case 'MARKING':
      return 'MARKING';
    case 'TRAILING':
      return 'LOOSE MARK';
  }
}

function buildPlate(
  p: PitchPlayerState,
  snap: MatchSnapshot,
  role: OverheadNameplateRole,
  priority: number,
): ActiveOverheadNameplate {
  const kit = p.team === 'home' ? snap.home.kit : snap.away.kit;
  const scaleH = Math.max(0.92, Math.min(1.1, p.heightMeters / 1.8));
  return {
    playerId: p.id,
    shirtNumber: p.shirtNumber,
    shortName: formatShortSurname(p.name),
    fullName: p.name,
    team: p.team,
    teamColor: p.role === 'GK' ? kit.gkPrimary : kit.primary,
    role,
    roleLabel: getRoleLabel(role),
    worldX: p.x - 52.5,
    worldY: 2.28 * scaleH,
    worldZ: p.z - 34,
    staminaPct: Math.round(p.staminaPct),
    priority,
  };
}

/**
 * Selects up to `maxLabels` (default 5) context-critical players on the 3D pitch so the audience
 * immediately sees who has the ball, who passed it, who is receiving a pass, and who is marking,
 * pressing, tackling, or losing their marker.
 */
export function selectActiveOverheadNameplates(
  snap: MatchSnapshot,
  maxLabels: number = 5,
): ActiveOverheadNameplate[] {
  const selected = new Map<string, ActiveOverheadNameplate>();
  const players = snap.players;
  const ball = snap.ball;

  const byId = new Map<string, PitchPlayerState>();
  for (const p of players) {
    byId.set(p.id, p);
  }

  // 1. Current Ball Carrier (highest priority)
  const carrier =
    (ball.ownerId ? byId.get(ball.ownerId) : undefined) || players.find((p) => p.hasBall);
  if (carrier) {
    selected.set(carrier.id, buildPlate(carrier, snap, 'ON_BALL', 100));
  }

  // 2. Passer / Last Touch (when ball is in flight or immediately after passing/shooting)
  const passerByTouch =
    ball.lastTouchPlayerId && ball.lastTouchPlayerId !== carrier?.id
      ? byId.get(ball.lastTouchPlayerId)
      : undefined;
  const recentPasser =
    passerByTouch ||
    players.find(
      (p) =>
        p.id !== carrier?.id &&
        (p.animState === 'pass' || p.animState === 'shoot') &&
        p.animTimer > 0,
    );
  if (recentPasser && !selected.has(recentPasser.id)) {
    selected.set(recentPasser.id, buildPlate(recentPasser, snap, 'PASSED', 90));
  }

  // 3. Pass Receiver (when ball is moving freely in flight, project trajectory to find intended teammate)
  const ballSpeed = Math.hypot(ball.vx, ball.vz);
  let receiver: PitchPlayerState | undefined;
  if (!carrier && ballSpeed > 1.8) {
    const targetX = ball.x + ball.vx * 0.55;
    const targetZ = ball.z + ball.vz * 0.55;
    let bestScore = Infinity;
    for (const p of players) {
      if (p.team !== ball.lastTouchTeam || p.id === ball.lastTouchPlayerId) continue;
      const distToTarget = Math.hypot(p.x - targetX, p.z - targetZ);
      const distToBall = Math.hypot(p.x - ball.x, p.z - ball.z);
      const score = distToTarget * 0.72 + distToBall * 0.28;
      if (score < bestScore && score < 24) {
        bestScore = score;
        receiver = p;
      }
    }
    if (receiver && !selected.has(receiver.id)) {
      selected.set(receiver.id, buildPlate(receiver, snap, 'RECEIVING', 94));
    }
  } else if (carrier) {
    // Also highlight a teammate actively making an open support/overlap run nearby when carrier holds the ball
    const attackDir = carrier.team === 'home' ? 1 : -1;
    let bestOption: PitchPlayerState | undefined;
    let bestDist = Infinity;
    for (const p of players) {
      if (p.team !== carrier.team || p.id === carrier.id || p.role === 'GK') continue;
      if (p.tacticalIntent !== 'overlap_run' && p.tacticalIntent !== 'support_triangle' && p.tacticalIntent !== 'decoy_run') {
        continue;
      }
      const forwardGain = (p.x - carrier.x) * attackDir;
      const dist = Math.hypot(p.x - carrier.x, p.z - carrier.z);
      if (forwardGain > 3 && dist > 6 && dist < 24 && dist < bestDist) {
        bestDist = dist;
        bestOption = p;
      }
    }
    if (bestOption && !selected.has(bestOption.id)) {
      receiver = bestOption;
      selected.set(bestOption.id, buildPlate(bestOption, snap, 'RECEIVING', 72));
    }
  }

  // 4. Active Tacklers, Pressers, Markers & Trailing/Loose Markers on the defending team
  const focusPlayer = carrier || receiver;
  const focusX = focusPlayer ? focusPlayer.x : ball.x;
  const focusZ = focusPlayer ? focusPlayer.z : ball.z;
  const defendingTeam: 'home' | 'away' =
    (focusPlayer ? focusPlayer.team : ball.lastTouchTeam) === 'home' ? 'away' : 'home';

  const defenders: Array<{ player: PitchPlayerState; dist: number; role: OverheadNameplateRole; prio: number }> = [];
  for (const p of players) {
    if (p.team !== defendingTeam || selected.has(p.id)) continue;
    const dist = Math.hypot(p.x - focusX, p.z - focusZ);
    const isTackling = p.animState === 'tackle';
    const isPressing = p.tacticalIntent === 'press_ball';
    const isMarkingNearby = dist <= 12.5;

    if (!isTackling && !isPressing && !isMarkingNearby) continue;

    // Detect loose marking: defender is supposed to track carrier/receiver but trails behind toward attacking end or has heavy fatigue
    const attackDir = defendingTeam === 'home' ? -1 : 1; // direction opponent is attacking
    const trailingBehind =
      focusPlayer !== undefined &&
      (focusPlayer.x - p.x) * attackDir > 2.2 &&
      dist > 3.2 &&
      dist <= 10.5;

    let role: OverheadNameplateRole = 'MARKING';
    let prio = 78 - Math.min(20, dist);
    if (isTackling) {
      role = 'TACKLE';
      prio = 92;
    } else if (isPressing && dist <= 16) {
      role = 'PRESSING';
      prio = 86 - Math.min(12, dist * 0.6);
    } else if (trailingBehind || (dist <= 9 && p.staminaPct < 48)) {
      role = 'TRAILING';
      prio = 82 - Math.min(10, dist * 0.5);
    }

    defenders.push({ player: p, dist, role, prio });
  }

  defenders.sort((a, b) => b.prio - a.prio || a.dist - b.dist);
  for (const def of defenders) {
    if (selected.size >= maxLabels) break;
    selected.set(def.player.id, buildPlate(def.player, snap, def.role, def.prio));
  }

  return Array.from(selected.values())
    .sort((a, b) => b.priority - a.priority)
    .slice(0, maxLabels);
}
