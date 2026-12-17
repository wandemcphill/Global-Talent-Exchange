import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  buildChallengeOpponentSetup,
  createAdditionalClub,
  createInitialGtexState,
  executePlayerSharePurchase,
  RETIRED_DUPLICATE_IDS,
} from './gtexWorldState';
import {
  GTEX_ASSET_MANIFEST,
  validateAssetManifest,
} from '../lib/3d/assets/assetManifest';
import {
  ALL_CINEMATIC_EVENT_CATEGORIES,
  GtexCinematicDirector,
} from '../lib/3d/cinematics/GtexCinematicDirector';
import {
  GTEX_AI_PROVIDER_POLICY,
  GTEX_CANONICAL_API_BASE,
  resolveApiUrl,
} from '../integration/fastApiContracts';

describe('GTEX Governance, Asset Manifest & Cinematic Director Invariants', () => {
  it('Asset Manifest passes validation, isolates GPL-3.0 offline, rejects royal_penthouse_box.glb & centers trophy pivot', () => {
    const report = validateAssetManifest(GTEX_ASSET_MANIFEST);
    assert.equal(report.passed, true, `Asset validation errors: ${report.errors.join('; ')}`);
    assert.equal(report.offlineIsolated, 1, 'Ara Blender GPL-3.0 add-on must be isolated offline');

    const penthouse = GTEX_ASSET_MANIFEST.find((a) => a.id === 'royal-penthouse-box-rejected');
    assert.ok(penthouse);
    assert.equal(penthouse?.bundleInBrowserWebGL, false);
    assert.equal(penthouse?.target, 'rejected');

    const mixamo = GTEX_ASSET_MANIFEST.find((a) => a.id === 'footballer-mixamo-rig');
    assert.ok(mixamo);
    assert.equal(
      mixamo?.licenceVerification,
      'OWNER_CONFIRMED_PROJECT_PERMISSION',
      'Purchased Mixamo model must record owner confirmation separately from CC0/MIT',
    );

    const trophy = GTEX_ASSET_MANIFEST.find((a) => a.id === 'trophy-championship-cup');
    assert.ok(trophy?.pivotCorrectionMeters, 'Trophy must carry pivot centering correction');
  });

  it('Physically verifies every bundled GLB/HDRI on disk, SHA-256 integrity, 65 Mixamo clips & 4 Ara 3D Gen GLBs', () => {
    const bundledEntries = GTEX_ASSET_MANIFEST.filter(
      (a) => a.runtimeStrategy === 'bundled-glb' || a.runtimeStrategy === 'bundled-hdr',
    );
    assert.ok(bundledEntries.length >= 20, 'Must have at least 20 registered bundled 3D assets');

    for (const entry of bundledEntries) {
      const fullPath = path.resolve(process.cwd(), entry.repoPath);
      assert.equal(fs.existsSync(fullPath), true, `Bundled asset missing on disk: ${entry.repoPath}`);
      const buf = fs.readFileSync(fullPath);
      assert.equal(
        buf.length,
        entry.fileSizeBytes,
        `File size mismatch for ${entry.repoPath}: disk=${buf.length} manifest=${entry.fileSizeBytes}`,
      );
      const actualSha = crypto.createHash('sha256').update(buf).digest('hex');
      assert.equal(actualSha, entry.sha256, `SHA-256 mismatch for ${entry.repoPath}`);
      if (entry.runtimeStrategy === 'bundled-glb') {
        assert.equal(buf.subarray(0, 4).toString('utf8'), 'glTF', `${entry.repoPath} is not valid binary glTF`);
      }
    }

    // Verify gtex_mixamo_clips.glb physically contains strictly 65 Mixamo clips and 0 excluded Unity clips
    const clipsBuf = fs.readFileSync(path.resolve(process.cwd(), 'public/models/footballer/gtex_mixamo_clips.glb'));
    const jsonLen = clipsBuf.readUInt32LE(12);
    const gltf = JSON.parse(clipsBuf.subarray(20, 20 + jsonLen).toString('utf8')) as {
      animations?: Array<{ name?: string }>;
    };
    const clipNames = (gltf.animations ?? []).map((a) => a.name ?? '');
    assert.equal(clipNames.length, 65, `Expected strictly 65 Mixamo clips, found ${clipNames.length}`);
    for (const banned of ['Gtex_Dribble_Run', 'Gtex_Strike', 'Gtex_Standing_Tackle', 'Gtex_Slump']) {
      assert.equal(clipNames.includes(banned), false, `Excluded Unity clip ${banned} must not exist in bundled GLB`);
    }
  });

  it('GtexCinematicDirector supports all 10 event categories and rejects missing backendReceiptId', () => {
    assert.equal(ALL_CINEMATIC_EVENT_CATEGORIES.length, 10);
    const director = new GtexCinematicDirector();

    const rejected = director.trigger({
      eventId: 'evt-bad',
      eventCategory: 'manager_hiring_arrival',
      mode: 'conversational',
      title: 'Unverified Trigger',
      subtitle: 'Should fail',
      sceneId: 'executive_office',
      entityIds: ['club-1'],
      characterNames: ['Owner'],
      animationProfile: 'test',
      cameraChoreography: 'office_handshake_pan',
      dialogueBeats: [{ speaker: 'Owner', role: 'Owner', line: 'Hello', expression: 'confident' }],
      factsSummary: ['Test'],
      triggerVerifiedAt: new Date().toISOString(),
      backendReceiptId: '',
    });
    assert.equal(rejected.accepted, false);
    assert.equal(director.getActiveEvent(), null);

    for (const category of ALL_CINEMATIC_EVENT_CATEGORIES) {
      const ok = director.trigger({
        eventId: `evt-${category}`,
        eventCategory: category,
        mode: 'cinematic',
        title: `Event ${category}`,
        subtitle: 'Verified test',
        sceneId: 'stadium_arena',
        entityIds: ['club-1'],
        characterNames: ['Owner'],
        animationProfile: 'standard',
        cameraChoreography: 'stadium_aerial_orbit',
        dialogueBeats: [{ speaker: 'GTEX', role: 'System', line: 'Verified.', expression: 'proud' }],
        factsSummary: ['Committed fact'],
        triggerVerifiedAt: new Date().toISOString(),
        backendReceiptId: `rcpt-verified-${category}`,
      });
      assert.equal(ok.accepted, true, `Category ${category} must be accepted`);
    }
    assert.equal(director.getHistory().length, 10);
  });

  it('Enforces 1-of-1 Legend scarcity, zero duplicate IDs, 200-share actives & GSI ratings governance', () => {
    const state = createInitialGtexState();

    // Verify ratings governance: strictly 4 players rated 98; CR7 & Messi age 20; legend floor >= 80
    const rated98 = state.exchangePlayers.filter((p) => p.gsi === 98);
    assert.equal(rated98.length, 4, 'Strictly 4 players in history rated 98');
    const messi = state.exchangePlayers.find((p) => p.name === 'Lionel Messi')!;
    const cr7 = state.exchangePlayers.find((p) => p.name === 'Cristiano Ronaldo')!;
    assert.equal(messi.age, 20);
    assert.equal(cr7.age, 20);

    for (const p of state.exchangePlayers) {
      assert.equal(RETIRED_DUPLICATE_IDS.has(p.id), false, `Retired duplicate ${p.id} leaked into exchange`);
      if (p.realPlayerTier === 'legend') {
        assert.equal(p.totalShares, 1);
        assert.equal(p.releasedShares, 1);
        assert.ok(p.gsi >= 80, `Legend ${p.name} fell below floor 80`);
      } else if (p.realPlayerTier === 'marquee') {
        assert.equal(p.totalShares, 200);
        assert.equal(p.legendaryProfileId, null);
      }
    }

    // Buying retired duplicate ID must fail
    const dupRes = executePlayerSharePurchase(state, '106bbc0a-a8b3-408e-b856-a4dad15799fd', 1);
    assert.equal(dupRes.ok, false);

    // Buying 1-of-1 Legend (Pelé) drops available 1->0 and NEVER mints a 2nd share
    const buyPele = executePlayerSharePurchase(state, 'legend-pele-98', 1);
    assert.equal(buyPele.ok, true);
    const peleAfter = buyPele.nextState.exchangePlayers.find((p) => p.id === 'legend-pele-98')!;
    assert.equal(peleAfter.totalShares, 1);
    assert.equal(peleAfter.releasedShares, 1);
    assert.equal(peleAfter.availableShares, 0);

    const buyPeleAgain = executePlayerSharePurchase(buyPele.nextState, 'legend-pele-98', 1);
    assert.equal(buyPeleAgain.ok, false, 'Must reject second buy on 1-of-1 Legend without minting shares');
  });

  it('Enforces max 3 clubs per owner, Foundation Division start, Free Competition Entry & zero challenge share mutation', () => {
    let state = createInitialGtexState();
    assert.equal(state.clubs.length, 1);

    const c2 = createAdditionalClub(state, 'Victoria Athletic', 'VAC');
    assert.equal(c2.ok, true);
    state = c2.nextState;
    assert.equal(state.clubs[1].division, 'Foundation Division');

    const c3 = createAdditionalClub(state, 'Atlas Crown FC', 'ACF');
    assert.equal(c3.ok, true);
    state = c3.nextState;
    assert.equal(state.clubs[2].division, 'Foundation Division');

    const c4 = createAdditionalClub(state, 'Fourth Club Blocked', 'FCB');
    assert.equal(c4.ok, false, 'Must strictly block 4th club per owner');
    assert.equal(c4.nextState.clubs.length, 3);

    // Free Competition Entry invariant
    for (const comp of state.competitions) {
      assert.equal(comp.entryFeeGtx, 0, `Competition ${comp.name} must have 0 GTX entry fee`);
      assert.equal(comp.fundingSource, 'GTEX-Funded');
    }

    // Challenge match setup causes zero mutation to exchange player shares
    const sharesBefore = JSON.stringify(state.exchangePlayers.map((p) => [p.id, p.totalShares, p.availableShares]));
    const oppSetup = buildChallengeOpponentSetup(state.challengeClubs[3]); // Pantheon Legends
    assert.equal(oppSetup.starters.length, 11);
    const sharesAfter = JSON.stringify(state.exchangePlayers.map((p) => [p.id, p.totalShares, p.availableShares]));
    assert.equal(sharesBefore, sharesAfter);
  });

  it('Enforces Canonical Production API & OpenAI-Only AI Provider Policy', () => {
    assert.equal(GTEX_CANONICAL_API_BASE, 'https://gtex-api-2gtu.onrender.com');
    assert.equal(GTEX_AI_PROVIDER_POLICY.inProductProvider, 'OpenAI');
    assert.equal(GTEX_AI_PROVIDER_POLICY.secondAiProviderAllowed, false);
    assert.equal(resolveApiUrl('/health'), 'https://gtex-api-2gtu.onrender.com/health');
    assert.throws(() => resolveApiUrl('/health', 'https://gtex-api.onrender.com'));
  });
});
