import React, { useCallback, useState } from 'react';
import {
  AcademyProspect,
  createAdditionalClub,
  createInitialGtexState,
  Crest3DDefinition,
  executePlayerSharePurchase,
  GtexNavSection,
  GtexPlatformState,
  Kit3DDefinition,
} from './domain/gtexWorldState';
import { gtexCinematicDirector } from './lib/3d/cinematics/GtexCinematicDirector';
import { MatchdayWorkspace } from './components/match/MatchdayWorkspace';
import { ClubWorldWorkspace } from './components/world/ClubWorldWorkspace';
import { StaffMarketWorkspace } from './components/staff/StaffMarketWorkspace';
import { IdentityAndAcademyWorkspace } from './components/studio/IdentityAndAcademyWorkspace';
import { HubEcosystemWorkspace } from './components/hub/HubEcosystemWorkspace';
import { CinematicDirectorOverlay } from './components/cinematics/CinematicDirectorOverlay';
import { GtexIcon, GtexIconName } from './components/ui/GtexIcon';

const NAV_ITEMS: Array<{ id: GtexNavSection; label: string; icon: GtexIconName }> = [
  { id: 'matchday', label: 'Matchday', icon: 'soccer-ball' },
  { id: 'club_world', label: 'Club World', icon: 'stadium' },
  { id: 'staff_market', label: 'Staff Market', icon: 'users-three' },
  { id: 'identity_studio', label: 'Identity 3D', icon: 'shield-star' },
  { id: 'academy', label: 'Academy', icon: 'graduation-cap' },
  { id: 'hub_ecosystem', label: 'GTEX Hub', icon: 'chart-line-up' },
];

function nowStamp(): string {
  return new Date().toISOString().slice(0, 16).replace('T', ' ');
}

export const App: React.FC = () => {
  const [worldState, setWorldState] = useState<GtexPlatformState>(() => createInitialGtexState());
  const [activeNav, setActiveNav] = useState<GtexNavSection>('matchday');

  const activeClub =
    worldState.clubs.find((c) => c.id === worldState.activeClubId) || worldState.clubs[0];

  // Phase 2/3 Match completion propagation -> History, Standings, Newsroom, Ledger
  const handleRecordMatchComplete = useCallback(
    (summary: {
      matchId: string;
      homeClub: string;
      awayClub: string;
      homeGoals: number;
      awayGoals: number;
      competition: string;
      isChallengeMatch: boolean;
    }) => {
      const receiptId = `rcpt-match-${summary.matchId}`;
      const rewardGtx = summary.homeGoals > summary.awayGoals ? 650 : summary.homeGoals === summary.awayGoals ? 280 : 120;

      setWorldState((prev) => ({
        ...prev,
        gtxBalance: Number((prev.gtxBalance + rewardGtx).toFixed(2)),
        matchHistory: [
          {
            matchId: summary.matchId,
            date: nowStamp().slice(0, 10),
            homeClub: summary.homeClub,
            awayClub: summary.awayClub,
            homeGoals: summary.homeGoals,
            awayGoals: summary.awayGoals,
            competition: summary.competition,
          },
          ...prev.matchHistory,
        ],
        ledger: [
          {
            id: receiptId,
            timestamp: nowStamp(),
            type: 'PRIZE_CREDIT',
            description: `GTEX-Funded Matchday Distribution: ${summary.homeClub} ${summary.homeGoals}–${summary.awayGoals} ${summary.awayClub}`,
            currency: 'GTX',
            amount: rewardGtx,
          },
          ...prev.ledger,
        ],
        newsroom: [
          {
            id: `news-${receiptId}`,
            category: 'Matchday',
            headline: `${summary.homeClub} ${summary.homeGoals}–${summary.awayGoals} ${summary.awayClub} in ${summary.competition}`,
            summary: `Full-time official record (${receiptId}): ${summary.homeClub} completed 90 minutes with zero player-share minting on simulation challenge squads.`,
            publishedAt: 'Just now',
            providerBadge: 'OpenAI Grounded Editorial',
            verifiedFactReceiptId: receiptId,
          },
          ...prev.newsroom,
        ],
      }));
    },
    [],
  );

  // Phase 5 Stadium expansion -> Updates 3D Campus capacity, Ledger, Newsroom & triggers stadium_opening
  const handleUpgradeStadium = useCallback(() => {
    const club = worldState.clubs.find((c) => c.id === worldState.activeClubId) || worldState.clubs[0];
    if (club.facilities.stadiumStage >= 4) return;
    const costGtx = club.facilities.stadiumStage * 2400;
    if (worldState.gtxBalance < costGtx) return;

    const nextStage = (club.facilities.stadiumStage + 1) as 1 | 2 | 3 | 4;
    const nextCapacity = nextStage === 2 ? 18000 : nextStage === 3 ? 42000 : 75000;
    const receiptId = `rcpt-stadium-s${nextStage}-${Date.now()}`;

    setWorldState((prev) => ({
      ...prev,
      gtxBalance: Number((prev.gtxBalance - costGtx).toFixed(2)),
      clubs: prev.clubs.map((c) =>
        c.id !== club.id
          ? c
          : {
              ...c,
              valuationGtx: c.valuationGtx + costGtx * 1.4,
              facilities: {
                ...c.facilities,
                stadiumStage: nextStage,
                stadiumCapacity: nextCapacity,
              },
            },
      ),
      ledger: [
        {
          id: receiptId,
          timestamp: nowStamp(),
          type: 'FACILITY_UPGRADE',
          description: `Stadium Stage ${nextStage} Expansion (${nextCapacity.toLocaleString()} seats) — ${club.facilities.stadiumName}`,
          currency: 'GTX',
          amount: -costGtx,
        },
        ...prev.ledger,
      ],
      newsroom: [
        {
          id: `news-${receiptId}`,
          category: 'Executive',
          headline: `${club.name} Inaugurates ${nextCapacity.toLocaleString()}-Seat Stage ${nextStage} Stadium Expansion`,
          summary: `Capital investment of ${costGtx.toLocaleString()} GTX completed at ${club.facilities.stadiumName} (${receiptId}).`,
          publishedAt: 'Just now',
          providerBadge: 'OpenAI Grounded Editorial',
          verifiedFactReceiptId: receiptId,
        },
        ...prev.newsroom,
      ],
    }));

    gtexCinematicDirector.trigger({
      eventId: `evt-${receiptId}`,
      eventCategory: 'stadium_opening',
      mode: 'cinematic',
      title: `${club.facilities.stadiumName} Stage ${nextStage} Inauguration`,
      subtitle: `Expanded to ${nextCapacity.toLocaleString()} seats under night floodlights`,
      sceneId: 'stadium_arena',
      entityIds: [club.id],
      characterNames: [worldState.ownerName, 'Henrik Lindqvist'],
      animationProfile: 'aerial_flyover_floodlight_reveal',
      cameraChoreography: 'stadium_aerial_orbit',
      dialogueBeats: [
        {
          speaker: 'Henrik Lindqvist',
          role: 'Sporting Director',
          line: `Stage ${nextStage} structural works at ${club.facilities.stadiumName} are officially signed off. We now command ${nextCapacity.toLocaleString()} seats on matchday.`,
          expression: 'proud',
        },
        {
          speaker: worldState.ownerName,
          role: 'Club Owner',
          line: 'Open the gates. Every tier is built for sustainable football growth across the GTEX pyramid.',
          expression: 'celebratory',
        },
      ],
      factsSummary: [
        `New Capacity: ${nextCapacity.toLocaleString()} seats`,
        `Capital Allocation: ${costGtx.toLocaleString()} GTX`,
        `Division: ${club.division}`,
      ],
      triggerVerifiedAt: new Date().toISOString(),
      backendReceiptId: receiptId,
    });
  }, [worldState]);

  // Phase 5 Multi-Club creation (strict max 3 clubs, starts in Foundation Division)
  const handleCreateClub = useCallback((name: string, tag: string) => {
    let outcome: { ok: boolean; error?: string } = { ok: false };
    setWorldState((prev) => {
      const res = createAdditionalClub(prev, name, tag);
      outcome = { ok: res.ok, error: res.error };
      return res.nextState;
    });
    return outcome;
  }, []);

  // Phase 6 Staff hiring -> Updates club, Matchday tactics, Inbox, Newsroom & fires GtexCinematicDirector
  const handleHireStaff = useCallback(
    (staffId: string): { ok: boolean; error?: string } => {
      const member = worldState.staffCatalog.find((s) => s.id === staffId);
      if (!member) return { ok: false, error: 'Staff record not found.' };
      if (member.employedByClubId === activeClub.id) {
        return { ok: false, error: `${member.name} is already employed by ${activeClub.name}.` };
      }
      const signingFeeFan = member.wageFanPerWeek * 2;
      if (worldState.fanBalance < signingFeeFan) {
        return { ok: false, error: `Need ${signingFeeFan.toLocaleString()} FAN to finalize contract.` };
      }

      const receiptId = `rcpt-hire-${member.id}-${Date.now()}`;
      setWorldState((prev) => ({
        ...prev,
        fanBalance: prev.fanBalance - signingFeeFan,
        staffCatalog: prev.staffCatalog.map((s) => {
          if (s.id === member.id) return { ...s, employedByClubId: activeClub.id };
          // If appointing a new Manager, vacate previous manager at this club
          if (member.role === 'Manager' && s.role === 'Manager' && s.employedByClubId === activeClub.id) {
            return { ...s, employedByClubId: null };
          }
          return s;
        }),
        clubs: prev.clubs.map((c) => {
          if (c.id !== activeClub.id) return c;
          const nextIds = Array.from(new Set([...c.hiredStaffIds, member.id]));
          return {
            ...c,
            hiredManagerId: member.role === 'Manager' ? member.id : c.hiredManagerId,
            hiredStaffIds: nextIds,
          };
        }),
        ledger: [
          {
            id: receiptId,
            timestamp: nowStamp(),
            type: 'STAFF_CONTRACT',
            description: `Appointed ${member.name} (${member.role}) at ${activeClub.name}`,
            currency: 'FAN',
            amount: -signingFeeFan,
          },
          ...prev.ledger,
        ],
        inbox: [
          {
            id: `msg-${receiptId}`,
            channel: 'Boardroom Memo',
            sender: member.name,
            role: member.role,
            subject: `Reporting for Duty at ${activeClub.name}`,
            body: `Contract executed (${receiptId}). Ready to align immediately with our ${member.tacticalStyle} objectives.`,
            timestamp: 'Just now',
            unread: true,
            confidential: true,
          },
          ...prev.inbox,
        ],
        newsroom: [
          {
            id: `news-${receiptId}`,
            category: 'Executive',
            headline: `${activeClub.name} Officially Appoints ${member.name} as ${member.role}`,
            summary: `Verified club announcement (${receiptId}): ${member.name} joins on a ${member.wageFanPerWeek.toLocaleString()} FAN/wk mandate.`,
            publishedAt: 'Just now',
            providerBadge: 'OpenAI Grounded Editorial',
            verifiedFactReceiptId: receiptId,
          },
          ...prev.newsroom,
        ],
      }));

      gtexCinematicDirector.trigger({
        eventId: `evt-${receiptId}`,
        eventCategory: member.role === 'Manager' ? 'manager_hiring_arrival' : 'staff_recruitment',
        mode: 'conversational',
        title: `${member.name} Appointed ${member.role}`,
        subtitle: `Executive unveiling at ${activeClub.name}`,
        sceneId: 'executive_office',
        entityIds: [activeClub.id, member.id],
        characterNames: [worldState.ownerName, member.name],
        animationProfile: 'ara_executive_handshake_unveil',
        cameraChoreography: 'office_handshake_pan',
        dialogueBeats: [
          {
            speaker: worldState.ownerName,
            role: 'Club Owner',
            line: `Welcome to ${activeClub.name}, ${member.name}. The board has backed your ${member.tacticalStyle} blueprint.`,
            expression: 'confident',
          },
          {
            speaker: member.name,
            role: member.role,
            line: `Thank you for the mandate. My job begins on the training pitch today — you handle the institutional vision, and I will deliver on the touchline.`,
            expression: 'celebratory',
          },
        ],
        factsSummary: [
          `Role: ${member.role} (${member.preferredFormation})`,
          `Weekly Wage: ${member.wageFanPerWeek.toLocaleString()} FAN`,
          `Signing Allocation: ${signingFeeFan.toLocaleString()} FAN`,
        ],
        triggerVerifiedAt: new Date().toISOString(),
        backendReceiptId: receiptId,
      });

      return { ok: true };
    },
    [worldState.staffCatalog, worldState.fanBalance, worldState.ownerName, activeClub],
  );

  // Phase 6 Boardroom Dismissal -> Settles severance, updates club & fires manager_dismissal_departure
  const handleDismissStaff = useCallback(
    (staffId: string): { ok: boolean; error?: string } => {
      const member = worldState.staffCatalog.find((s) => s.id === staffId);
      if (!member || member.employedByClubId !== activeClub.id) {
        return { ok: false, error: 'Staff member is not currently employed by this club.' };
      }
      if (worldState.gtxBalance < member.severanceGtx) {
        return {
          ok: false,
          error: `Insufficient GTX to settle ${member.severanceGtx.toLocaleString()} GTX severance clause.`,
        };
      }

      const receiptId = `rcpt-dismiss-${member.id}-${Date.now()}`;
      setWorldState((prev) => ({
        ...prev,
        gtxBalance: Number((prev.gtxBalance - member.severanceGtx).toFixed(2)),
        staffCatalog: prev.staffCatalog.map((s) =>
          s.id === member.id ? { ...s, employedByClubId: null } : s,
        ),
        clubs: prev.clubs.map((c) => {
          if (c.id !== activeClub.id) return c;
          return {
            ...c,
            hiredManagerId: c.hiredManagerId === member.id ? null : c.hiredManagerId,
            hiredStaffIds: c.hiredStaffIds.filter((id) => id !== member.id),
          };
        }),
        ledger: [
          {
            id: receiptId,
            timestamp: nowStamp(),
            type: 'SEVERANCE',
            description: `Contract Severance Settlement: ${member.name} (${member.role})`,
            currency: 'GTX',
            amount: -member.severanceGtx,
          },
          ...prev.ledger,
        ],
        inbox: [
          {
            id: `msg-${receiptId}`,
            channel: 'Boardroom Memo',
            sender: 'Club Legal & Governance',
            role: 'Board Secretary',
            subject: `Confidential Termination & Severance Receipt — ${member.name}`,
            body: `Severance of ${member.severanceGtx.toLocaleString()} GTX settled under receipt ${receiptId}. Position is now open in the Staff Market.`,
            timestamp: 'Just now',
            unread: true,
            confidential: true,
          },
          ...prev.inbox,
        ],
        newsroom: [
          {
            id: `news-${receiptId}`,
            category: 'Executive',
            headline: `${activeClub.name} Parts Ways With ${member.role} ${member.name}`,
            summary: `Official board statement (${receiptId}): ${activeClub.name} confirms immediate departure following a boardroom review.`,
            publishedAt: 'Just now',
            providerBadge: 'OpenAI Grounded Editorial',
            verifiedFactReceiptId: receiptId,
          },
          ...prev.newsroom,
        ],
      }));

      gtexCinematicDirector.trigger({
        eventId: `evt-${receiptId}`,
        eventCategory: 'manager_dismissal_departure',
        mode: 'conversational',
        title: `Boardroom Departure: ${member.name}`,
        subtitle: `Contract terminated with full severance at ${activeClub.name}`,
        sceneId: 'boardroom',
        entityIds: [activeClub.id, member.id],
        characterNames: [worldState.ownerName, member.name],
        animationProfile: 'ara_boardroom_dismissal_exit',
        cameraChoreography: 'boardroom_two_shot',
        dialogueBeats: [
          {
            speaker: worldState.ownerName,
            role: 'Club Owner',
            line: `${member.name}, we appreciate your service to ${activeClub.name}, but the board has decided to move in a new technical direction effective today.`,
            expression: 'tense',
          },
          {
            speaker: member.name,
            role: member.role,
            line: `I stand by the foundation we built here. With the severance terms honoured, I will vacate the office cleanly and wish the squad well.`,
            expression: 'disappointed',
          },
        ],
        factsSummary: [
          `Departed Role: ${member.role}`,
          `Severance Settled: ${member.severanceGtx.toLocaleString()} GTX`,
          `Board Trust at Exit: ${member.trustScore}/100`,
        ],
        triggerVerifiedAt: new Date().toISOString(),
        backendReceiptId: receiptId,
      });

      return { ok: true };
    },
    [worldState.staffCatalog, worldState.gtxBalance, worldState.ownerName, activeClub],
  );

  // Phase 7 Save 3D Crest & Kits -> Propagates to Matchday & Club World + triggers club_milestone
  const handleSaveClubIdentity = useCallback(
    (crest: Crest3DDefinition, kits: Kit3DDefinition) => {
      const receiptId = `rcpt-identity-${activeClub.id}-${Date.now()}`;
      setWorldState((prev) => ({
        ...prev,
        clubs: prev.clubs.map((c) =>
          c.id !== activeClub.id ? c : { ...c, crest: structuredClone(crest), kits: structuredClone(kits) },
        ),
        newsroom: [
          {
            id: `news-${receiptId}`,
            category: 'Executive',
            headline: `${activeClub.name} Unveils New 3D Metallic Crest & Matchday Kits`,
            summary: `Official club brand refresh (${receiptId}) deployed live across stadium dressing rooms and 3D match broadcasts.`,
            publishedAt: 'Just now',
            providerBadge: 'OpenAI Grounded Editorial',
            verifiedFactReceiptId: receiptId,
          },
          ...prev.newsroom,
        ],
      }));

      gtexCinematicDirector.trigger({
        eventId: `evt-${receiptId}`,
        eventCategory: 'club_milestone',
        mode: 'cinematic',
        title: `${activeClub.name} 3D Identity & Kit Unveiling`,
        subtitle: `${crest.shape.toUpperCase()} ${crest.metallicFinish.toUpperCase()} crest & ${kits.home.pattern.toUpperCase()} Home Kit published`,
        sceneId: 'dressing_room',
        entityIds: [activeClub.id],
        characterNames: [worldState.ownerName],
        animationProfile: 'kit_unveil_turntable',
        cameraChoreography: 'press_conference_zoom',
        dialogueBeats: [
          {
            speaker: worldState.ownerName,
            role: 'Club Owner',
            line: `Our new extruded 3D identity and matchday kits are now live in the dressing room and on the broadcast pitch.`,
            expression: 'proud',
          },
        ],
        factsSummary: [
          `3D Crest: ${crest.shape} · ${crest.metallicFinish} finish`,
          `Home Kit Pattern: ${kits.home.pattern}`,
          `Zero-SVG Renderer: Verified`,
        ],
        triggerVerifiedAt: new Date().toISOString(),
        backendReceiptId: receiptId,
      });
    },
    [activeClub.id, activeClub.name, worldState.ownerName],
  );

  // Phase 8 Academy Training & First-Team Promotion
  const handleTrainProspect = useCallback(
    (prospectId: string, focus: AcademyProspect['trainingFocus']) => {
      setWorldState((prev) => ({
        ...prev,
        fanBalance: Math.max(0, prev.fanBalance - 250),
        academyProspects: prev.academyProspects.map((p) => {
          if (p.id !== prospectId) return p;
          const nextProg = Math.min(100, p.developmentProgressPct + 6);
          const nextGsi = nextProg >= 95 ? Math.min(p.potentialGsi, p.currentGsi + 1) : p.currentGsi;
          return { ...p, trainingFocus: focus, developmentProgressPct: nextProg, currentGsi: nextGsi };
        }),
      }));
    },
    [],
  );

  const handlePromoteProspect = useCallback(
    (prospectId: string) => {
      const prospect = worldState.academyProspects.find((p) => p.id === prospectId);
      if (!prospect || prospect.promotedToFirstTeam) return;
      const receiptId = `rcpt-acad-${prospect.id}-${Date.now()}`;

      setWorldState((prev) => ({
        ...prev,
        academyProspects: prev.academyProspects.map((p) =>
          p.id === prospectId ? { ...p, promotedToFirstTeam: true } : p,
        ),
        newsroom: [
          {
            id: `news-${receiptId}`,
            category: 'Academy',
            headline: `Academy Graduate ${prospect.name} (${prospect.role}) Promoted to ${activeClub.name} First Team`,
            summary: `Confirmed squad registration (${receiptId}): ${prospect.name} (GSI ${prospect.currentGsi}, potential ${prospect.potentialGsi}) enters Matchday selection.`,
            publishedAt: 'Just now',
            providerBadge: 'OpenAI Grounded Editorial',
            verifiedFactReceiptId: receiptId,
          },
          ...prev.newsroom,
        ],
      }));

      gtexCinematicDirector.trigger({
        eventId: `evt-${receiptId}`,
        eventCategory: 'academy_graduation',
        mode: 'cinematic',
        title: `First-Team Graduation: ${prospect.name}`,
        subtitle: `Promoted from ${activeClub.name} Youth Academy to Senior Matchday Squad`,
        sceneId: 'academy_pitch',
        entityIds: [activeClub.id, prospect.id],
        characterNames: [prospect.name, 'Diogo Vasconcelos'],
        animationProfile: 'academy_tunnel_walkout',
        cameraChoreography: 'academy_pitch_tracking',
        dialogueBeats: [
          {
            speaker: 'Diogo Vasconcelos',
            role: 'Head of Youth Dev',
            line: `${prospect.name} topped every ${prospect.trainingFocus.toLowerCase()} drill on the academy grass. He has earned his senior shirt.`,
            expression: 'proud',
          },
          {
            speaker: prospect.name,
            role: `First-Team ${prospect.role}`,
            line: `Pulling on the senior ${activeClub.shortCode} kit is everything I trained for. I am ready for Matchday.`,
            expression: 'celebratory',
          },
        ],
        factsSummary: [
          `Graduate: ${prospect.name} (Age ${prospect.age})`,
          `Position: ${prospect.role} · GSI ${prospect.currentGsi} / Pot ${prospect.potentialGsi}`,
          `Registered in Matchday Squad`,
        ],
        triggerVerifiedAt: new Date().toISOString(),
        backendReceiptId: receiptId,
      });
    },
    [worldState.academyProspects, activeClub.id, activeClub.name, activeClub.shortCode],
  );

  // Phase 8 Trophy Ceremony -> Adds honour to 3D Trophy Room & fires trophy_ceremony
  const handleHostTrophyCeremony = useCallback(
    (awardTitle: string, competition: string) => {
      const receiptId = `rcpt-trophy-${Date.now()}`;
      setWorldState((prev) => ({
        ...prev,
        clubs: prev.clubs.map((c) =>
          c.id !== activeClub.id
            ? c
            : {
                ...c,
                facilities: {
                  ...c.facilities,
                  trophiesWon: [
                    { id: receiptId, title: awardTitle, season: '2026/27', competition },
                    ...c.facilities.trophiesWon,
                  ],
                },
              },
        ),
        newsroom: [
          {
            id: `news-${receiptId}`,
            category: 'Competitions',
            headline: `${activeClub.name} Honoured With ${awardTitle}`,
            summary: `Official GTEX honours ceremony (${receiptId}) installed the pivot-centered Championship Trophy inside the 3D Trophy Room.`,
            publishedAt: 'Just now',
            providerBadge: 'OpenAI Grounded Editorial',
            verifiedFactReceiptId: receiptId,
          },
          ...prev.newsroom,
        ],
      }));

      gtexCinematicDirector.trigger({
        eventId: `evt-${receiptId}`,
        eventCategory: 'trophy_ceremony',
        mode: 'cinematic',
        title: awardTitle,
        subtitle: `${competition} · Installed in ${activeClub.name} 3D Trophy Room`,
        sceneId: 'trophy_room',
        entityIds: [activeClub.id],
        characterNames: [worldState.ownerName, activeClub.name],
        animationProfile: 'championship_trophy_lift',
        cameraChoreography: 'trophy_stage_pedestal',
        dialogueBeats: [
          {
            speaker: 'GTEX Ceremonies Director',
            role: 'Global Competition Authority',
            line: `Presented to ${activeClub.name} for institutional excellence across the GTEX football pyramid.`,
            expression: 'celebratory',
          },
          {
            speaker: worldState.ownerName,
            role: 'Club Owner',
            line: 'This silverware belongs in our Trophy Room alongside every supporter and academy graduate who built this season.',
            expression: 'proud',
          },
        ],
        factsSummary: [
          `Honour: ${awardTitle}`,
          `Asset: Pivot-Centered Championship Trophy`,
          `Visible Live in 3D Trophy Room`,
        ],
        triggerVerifiedAt: new Date().toISOString(),
        backendReceiptId: receiptId,
      });
    },
    [activeClub.id, activeClub.name, worldState.ownerName],
  );

  // Phase 9 Player Share Purchase -> Enforces 1-of-1 Legend invariant & triggers major_transfer / new_player_introduction
  const handleBuyPlayerShares = useCallback(
    (playerId: string, quantity: number): { ok: boolean; error?: string } => {
      const player = worldState.exchangePlayers.find((p) => p.id === playerId);
      const res = executePlayerSharePurchase(worldState, playerId, quantity);
      if (!res.ok || !res.receiptId || !player) {
        return { ok: false, error: res.error };
      }
      setWorldState(res.nextState);

      const isLegend = player.realPlayerTier === 'legend';
      gtexCinematicDirector.trigger({
        eventId: `evt-${res.receiptId}`,
        eventCategory: isLegend ? 'major_transfer' : 'new_player_introduction',
        mode: 'cinematic',
        title: isLegend
          ? `1-of-1 Pantheon Acquisition: ${player.name}`
          : `Exchange Signing: ${player.name}`,
        subtitle: isLegend
          ? `ICON · 1 OF 1 ownership secured (zero additional shares minted)`
          : `${quantity} share${quantity > 1 ? 's' : ''} acquired from 200-share active marquee pool`,
        sceneId: isLegend ? 'vip_box' : 'stadium_arena',
        entityIds: [player.id, activeClub.id],
        characterNames: [worldState.ownerName, player.name],
        animationProfile: 'player_tunnel_shirt_unveil',
        cameraChoreography: 'tunnel_walkout_dolly',
        dialogueBeats: [
          {
            speaker: 'GTEX Exchange Clearinghouse',
            role: 'Authoritative Settlement',
            line: `Order ${res.receiptId} settled: ${quantity}× ${player.name} transferred to ${worldState.ownerName} at ${player.sharePriceGtx.toLocaleString()} GTX per share.`,
            expression: 'confident',
          },
          {
            speaker: worldState.ownerName,
            role: 'Club Owner',
            line: isLegend
              ? `Securing the sole 1-of-1 ${player.name} asset defines our club's global standing.`
              : `Adding ${player.name} strengthens our active portfolio on and off the pitch.`,
            expression: 'celebratory',
          },
        ],
        factsSummary: [
          `Player: ${player.name} (GSI ${player.gsi})`,
          `Tier: ${isLegend ? 'ICON · 1 OF 1 Legend' : 'Active Marquee (200 Pool)'}`,
          `Settled: ${(player.sharePriceGtx * quantity).toLocaleString()} GTX`,
        ],
        triggerVerifiedAt: new Date().toISOString(),
        backendReceiptId: res.receiptId,
      });

      return { ok: true };
    },
    [worldState, activeClub.id],
  );

  // Phase 9 National-Team Squad Rental (Entry Fee = 0 GTX; Rental Cost ONLY)
  const handleRentNationalSquad = useCallback(
    (nationName: string, rentalCostGtx: number): { ok: boolean; error?: string } => {
      if (worldState.gtxBalance < rentalCostGtx) {
        return {
          ok: false,
          error: `Need ${rentalCostGtx.toLocaleString()} GTX for squad rental (competition entry itself is free).`,
        };
      }
      const receiptId = `rcpt-nation-${Date.now()}`;
      setWorldState((prev) => ({
        ...prev,
        gtxBalance: Number((prev.gtxBalance - rentalCostGtx).toFixed(2)),
        competitions: prev.competitions.map((comp) =>
          comp.kind !== 'national'
            ? comp
            : { ...comp, isEntered: true, rentedNation: nationName },
        ),
        ledger: [
          {
            id: receiptId,
            timestamp: nowStamp(),
            type: 'NATIONAL_RENTAL',
            description: `National-Team Squad Rental: ${nationName} (Competition Entry Fee: 0 GTX)`,
            currency: 'GTX',
            amount: -rentalCostGtx,
          },
          ...prev.ledger,
        ],
        newsroom: [
          {
            id: `news-${receiptId}`,
            category: 'Competitions',
            headline: `${worldState.ownerName} Rents ${nationName} for GTEX Nations Cup`,
            summary: `Squad rental (${rentalCostGtx.toLocaleString()} GTX) confirmed under receipt ${receiptId}. Competition entry fee remains strictly 0 GTX.`,
            publishedAt: 'Just now',
            providerBadge: 'OpenAI Grounded Editorial',
            verifiedFactReceiptId: receiptId,
          },
          ...prev.newsroom,
        ],
      }));

      gtexCinematicDirector.trigger({
        eventId: `evt-${receiptId}`,
        eventCategory: 'national_team_presentation',
        mode: 'cinematic',
        title: `National-Team Presentation: ${nationName}`,
        subtitle: `GTEX Nations Cup · Free Competition Entry · Squad Rental Confirmed`,
        sceneId: 'stadium_arena',
        entityIds: [activeClub.id],
        characterNames: [worldState.ownerName, nationName],
        animationProfile: 'national_anthem_lineup',
        cameraChoreography: 'press_conference_zoom',
        dialogueBeats: [
          {
            speaker: 'GTEX International Federation',
            role: 'Tournament Directorate',
            line: `${nationName} squad mandate confirmed for ${worldState.ownerName}. Competition entry is free and GTEX funds the 60,000 GTX prize pool.`,
            expression: 'celebratory',
          },
        ],
        factsSummary: [
          `Squad: ${nationName}`,
          `Squad Rental: ${rentalCostGtx.toLocaleString()} GTX`,
          `Competition Entry Fee: 0 GTX (Free)`,
        ],
        triggerVerifiedAt: new Date().toISOString(),
        backendReceiptId: receiptId,
      });

      return { ok: true };
    },
    [worldState.gtxBalance, worldState.ownerName, activeClub.id],
  );

  // Confidential Owner DM (Strictly Isolated from Public Newsroom)
  const handleSendConfidentialMessage = useCallback(
    (recipient: string, subject: string, body: string) => {
      setWorldState((prev) => ({
        ...prev,
        inbox: [
          {
            id: `dm-${Date.now()}`,
            channel: 'Direct Message',
            sender: `${prev.ownerName} → ${recipient}`,
            role: 'Owner Confidential',
            subject,
            body,
            timestamp: 'Just now',
            unread: false,
            confidential: true,
          },
          ...prev.inbox,
        ],
      }));
    },
    [],
  );

  return (
    <div className="min-h-screen bg-[#08111E] text-[#F2F5FA] flex flex-col">
      {/* Clean 3-Zone Institutional Header (Zero SVG, Zero Clutter) */}
      <header className="sticky top-0 z-30 bg-[#070F1C] border-b border-[#1E3250]">
        <div className="max-w-[1440px] mx-auto px-4 h-16 flex items-center justify-between gap-4">
          {/* Zone 1: Brand + Active Club */}
          <div className="flex items-center gap-3 shrink-0">
            <div className="w-9 h-9 rounded-lg bg-[#0F223D] border border-[#D4AF37]/70 flex items-center justify-center text-[#E8C766]">
              <GtexIcon name="crown" weight="fill" size={18} />
            </div>
            <div className="leading-tight">
              <div className="font-display text-xl font-bold tracking-wide text-[#F2F5FA]">
                GTEX
              </div>
              <div className="text-[11px] text-[#9BAAC2] hidden sm:block">
                {activeClub.name} · {activeClub.division}
              </div>
            </div>
          </div>

          {/* Zone 2: Primary Navigation (6 Workspaces) */}
          <nav aria-label="GTEX Primary Navigation" className="flex items-center gap-1 overflow-x-auto">
            {NAV_ITEMS.map((item) => {
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveNav(item.id)}
                  className={`px-3 py-2 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#D4AF37] text-[#08111E]'
                      : 'text-[#9BAAC2] hover:text-[#F2F5FA] hover:bg-[#102038]'
                  }`}
                >
                  <GtexIcon name={item.icon} weight={active ? 'fill' : 'regular'} size={15} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Dual-Currency Balances (GTX Emerald / FAN Gold) */}
          <div className="hidden md:flex items-center gap-3 font-mono-tabular text-xs shrink-0">
            <div className="text-right">
              <div className="text-[10px] text-[#6B7E9B]">GTX</div>
              <div className="font-bold text-[#22C58B]">
                {worldState.gtxBalance.toLocaleString()}
              </div>
            </div>
            <div className="h-6 w-px bg-[#1E3250]" />
            <div className="text-right">
              <div className="text-[10px] text-[#6B7E9B]">FAN</div>
              <div className="font-bold text-[#E8C766]">
                {worldState.fanBalance.toLocaleString()}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Active Workspace Viewport */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 py-5">
        {activeNav === 'matchday' && (
          <MatchdayWorkspace
            worldState={worldState}
            onRecordMatchComplete={handleRecordMatchComplete}
          />
        )}
        {activeNav === 'club_world' && (
          <ClubWorldWorkspace
            worldState={worldState}
            onUpgradeStadium={handleUpgradeStadium}
            onSelectClub={(clubId) => setWorldState((prev) => ({ ...prev, activeClubId: clubId }))}
            onCreateClub={handleCreateClub}
          />
        )}
        {activeNav === 'staff_market' && (
          <StaffMarketWorkspace
            worldState={worldState}
            onHireStaff={handleHireStaff}
            onDismissStaff={handleDismissStaff}
          />
        )}
        {activeNav === 'identity_studio' && (
          <IdentityAndAcademyWorkspace
            mode="identity_studio"
            worldState={worldState}
            onSaveClubIdentity={handleSaveClubIdentity}
            onTrainProspect={handleTrainProspect}
            onPromoteProspect={handlePromoteProspect}
            onHostTrophyCeremony={handleHostTrophyCeremony}
          />
        )}
        {activeNav === 'academy' && (
          <IdentityAndAcademyWorkspace
            mode="academy"
            worldState={worldState}
            onSaveClubIdentity={handleSaveClubIdentity}
            onTrainProspect={handleTrainProspect}
            onPromoteProspect={handlePromoteProspect}
            onHostTrophyCeremony={handleHostTrophyCeremony}
          />
        )}
        {activeNav === 'hub_ecosystem' && (
          <HubEcosystemWorkspace
            worldState={worldState}
            onBuyPlayerShares={handleBuyPlayerShares}
            onRentNationalSquad={handleRentNationalSquad}
            onSendConfidentialMessage={handleSendConfidentialMessage}
          />
        )}
      </main>

      {/* Reusable Phase 4 & 10 Event-Driven Cinematic Director */}
      <CinematicDirectorOverlay />
    </div>
  );
};

export default App;
