import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyHighlightClipToSnapshot,
  getHighlightBadgeMeta,
  interpolateReplayFrame,
  simulateMatchHighlights,
} from './matchHighlightDirector';
import { TeamMatchSetup } from './matchTypes';

function makeSquad(tag: string, gsi: number) {
  const roles: Array<'GK' | 'LB' | 'CB' | 'RB' | 'CDM' | 'CM' | 'LW' | 'RW' | 'ST'> = [
    'GK', 'LB', 'CB', 'CB', 'RB', 'CDM', 'CM', 'CM', 'LW', 'RW', 'ST',
  ];
  return roles.map((role, i) => ({
    id: `${tag}-${i}`,
    name: `${tag} Player ${i + 1}`,
    shirtNumber: i === 0 ? 1 : i + 1,
    role,
    gsi,
    pace: 80,
    shooting: 79,
    passing: 80,
    dribbling: 79,
    defending: 77,
    stamina: 82,
    skinTone: '#8D5524',
    hairColor: '#1a1a1a',
    heightMeters: 1.82,
  }));
}

function makeSetup(clubId: string, clubName: string, shortCode: string, gsi: number): TeamMatchSetup {
  return {
    clubId,
    clubName,
    shortCode,
    managerName: `${shortCode} Boss`,
    tactics: {
      formation: '4-3-3',
      approach: 'high-press',
      mentality: 68,
      pressingIntensity: 78,
      defensiveLineHeight: 68,
      width: 65,
      tempo: 72,
    },
    kit: {
      primary: '#1E40AF',
      secondary: '#FFFFFF',
      accent: '#E8C766',
      shorts: '#1E3A8A',
      socks: '#1E40AF',
      gkPrimary: '#22C58B',
      pattern: 'solid',
      clubTag: shortCode,
    },
    starters: makeSquad(shortCode, gsi),
    bench: makeSquad(`${shortCode}B`, gsi - 5).slice(0, 5),
  };
}

describe('matchHighlightDirector', () => {
  const home = makeSetup('h', 'Lagos Athletic', 'LAG', 82);
  const away = makeSetup('a', 'Abuja Royals', 'ABJ', 80);

  it('produces deterministic extended highlight clips sorted chronologically', () => {
    const a = simulateMatchHighlights({ seed: 777123, matchId: 'm-1', home, away, maxClips: 16 });
    const b = simulateMatchHighlights({ seed: 777123, matchId: 'm-1', home, away, maxClips: 16 });

    assert.equal(a.clips.length, b.clips.length);
    assert.ok(a.clips.length > 0, 'Expected at least one key highlight clip');
    assert.deepEqual(
      a.clips.map((c) => ({ type: c.type, minute: c.minute, headline: c.headline })),
      b.clips.map((c) => ({ type: c.type, minute: c.minute, headline: c.headline })),
    );

    for (let i = 1; i < a.clips.length; i++) {
      assert.ok(a.clips[i].minute >= a.clips[i - 1].minute, 'Clips must stay chronologically ordered');
    }
  });

  it('preserves score invariants for goals and disallowed offside goals', () => {
    const res = simulateMatchHighlights({ seed: 777123, matchId: 'm-2', home, away, maxClips: 16 });

    for (const clip of res.clips) {
      assert.ok(clip.frames.length >= 6, `Clip ${clip.id} should include buildup and reaction frames`);
      const badge = getHighlightBadgeMeta(clip.type);
      assert.ok(badge.label.length > 0);

      if (clip.type === 'goal') {
        const beforeSum = clip.scoreBefore.home + clip.scoreBefore.away;
        const afterSum = clip.scoreAfter.home + clip.scoreAfter.away;
        assert.equal(afterSum, beforeSum + 1, 'Goal clip must increment total score by exactly 1');
      } else if (clip.type === 'offside_goal') {
        assert.deepEqual(clip.scoreAfter, clip.scoreBefore, 'Disallowed offside goal must NOT alter score');
        const climaxSnap = applyHighlightClipToSnapshot(
          res.initialSnapshot,
          clip,
          clip.eventOffsetSeconds + 0.25,
        );
        assert.equal(typeof climaxSnap.offsideLineX, 'number', 'Offside review must expose offsideLineX');
      }
    }
  });

  it('interpolates replay frames smoothly without teleporting reset jumps', () => {
    const res = simulateMatchHighlights({ seed: 20261218, matchId: 'm-3', home, away, maxClips: 12 });
    const sampleClip = res.clips[0];
    assert.ok(sampleClip && sampleClip.frames.length >= 2);
    const mid = interpolateReplayFrame(sampleClip.frames[0], sampleClip.frames[1], 0.5);
    assert.ok(Number.isFinite(mid.ball.x) && Number.isFinite(mid.ball.z));
    assert.equal(mid.players.length, sampleClip.frames[0].players.length);

    const projected = applyHighlightClipToSnapshot(res.initialSnapshot, sampleClip, 1.0);
    assert.ok(projected.players.every((p) => p.staminaPct >= 0 && p.staminaPct <= 100));
  });
});
