import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GtexPlatformState, OwnedClubRecord } from '../../domain/gtexWorldState';
import {
  ClubWorldLocationId,
  ClubWorldSceneController,
  mountClubWorldScene,
} from '../../lib/3d/scenes/ClubWorldScene';
import { GtexIcon, GtexIconName } from '../ui/GtexIcon';

interface ClubWorldWorkspaceProps {
  worldState: GtexPlatformState;
  onUpgradeStadium: () => void;
  onSelectClub: (clubId: string) => void;
  onCreateClub: (name: string, tag: string) => { ok: boolean; error?: string };
}

const LOCATIONS: Array<{
  id: ClubWorldLocationId;
  label: string;
  icon: GtexIconName;
  caption: string;
}> = [
  {
    id: 'stadium_campus',
    label: 'Stadium & Campus',
    icon: 'stadium',
    caption: 'Exterior arena bowl, HQ tower, academy pitches & live expansion stages',
  },
  {
    id: 'executive_office',
    label: 'Owner Office',
    icon: 'briefcase',
    caption: 'Private mahogany suite overlooking the stadium pitch with Sporting Director brief',
  },
  {
    id: 'vip_box',
    label: 'VIP Box',
    icon: 'crown',
    caption: 'In-house PBR luxury skybox replacing defective dugout duplicate',
  },
  {
    id: 'boardroom',
    label: 'Boardroom',
    icon: 'users-three',
    caption: 'Executive governance table with seated Ara 3D staff representatives',
  },
  {
    id: 'trophy_room',
    label: 'Trophy Room',
    icon: 'trophy',
    caption: 'Pivot-centered Championship Trophy & earned institutional honours',
  },
  {
    id: 'dressing_room',
    label: 'Dressing Room',
    icon: 't-shirt',
    caption: 'Matchday home lockers, club kits & illuminated players tunnel',
  },
  {
    id: 'academy_ground',
    label: 'Academy Pitch',
    icon: 'graduation-cap',
    caption: 'Youth prospects executing live drills under Ara Head of Youth Development',
  },
  {
    id: 'private_jet',
    label: 'Showroom & Jet',
    icon: 'airplane-tilt',
    caption: 'In-house PBR Executive Cabin & Cockpit on airport tarmac (zero paid assets)',
  },
];

export const ClubWorldWorkspace: React.FC<ClubWorldWorkspaceProps> = ({
  worldState,
  onUpgradeStadium,
  onSelectClub,
  onCreateClub,
}) => {
  const [location, setLocation] = useState<ClubWorldLocationId>('executive_office');
  const [timeOfDay, setTimeOfDay] = useState<'night' | 'day'>('night');
  const [newClubName, setNewClubName] = useState('');
  const [newClubTag, setNewClubTag] = useState('');
  const [clubFormError, setClubFormError] = useState<string | null>(null);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<ClubWorldSceneController | null>(null);

  const activeClub: OwnedClubRecord =
    worldState.clubs.find((c) => c.id === worldState.activeClubId) || worldState.clubs[0];

  const employedStaff = useMemo(
    () => worldState.staffCatalog.filter((s) => s.employedByClubId === activeClub.id),
    [worldState.staffCatalog, activeClub.id],
  );

  useEffect(() => {
    if (!mountRef.current) return;
    const ctrl = mountClubWorldScene(mountRef.current, location, activeClub, employedStaff);
    ctrl.setTimeOfDay(timeOfDay);
    controllerRef.current = ctrl;
    return () => {
      ctrl.dispose();
      controllerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    controllerRef.current?.setLocation(location);
  }, [location]);

  useEffect(() => {
    controllerRef.current?.setTimeOfDay(timeOfDay);
  }, [timeOfDay]);

  useEffect(() => {
    controllerRef.current?.updateClubData(activeClub, employedStaff);
  }, [activeClub, employedStaff]);

  const activeLocationMeta = LOCATIONS.find((l) => l.id === location)!;
  const nextStageCap =
    activeClub.facilities.stadiumStage === 1
      ? 18000
      : activeClub.facilities.stadiumStage === 2
        ? 42000
        : 75000;
  const upgradeCostGtx = activeClub.facilities.stadiumStage * 2400;

  const handleCreateClubSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onCreateClub(newClubName, newClubTag);
    if (!res.ok) {
      setClubFormError(res.error || 'Could not create club.');
    } else {
      setClubFormError(null);
      setNewClubName('');
      setNewClubTag('');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F2F5FA]">
            Living Club World &amp; Owner&apos;s Estate
          </h1>
          <div className="text-xs text-[#9BAAC2] mt-0.5">
            {activeClub.name} · {activeClub.division} · {activeClub.facilities.stadiumName} (
            {activeClub.facilities.stadiumCapacity.toLocaleString()} seats) · Drag viewport to orbit
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTimeOfDay((t) => (t === 'night' ? 'day' : 'night'))}
            className="px-3 py-1.5 text-xs font-medium bg-[#0F1C30] border border-[#1E3250] text-[#F2F5FA] rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <GtexIcon name={timeOfDay === 'night' ? 'moon' : 'sun'} size={14} />
            <span>{timeOfDay === 'night' ? 'Night Lighting' : 'Daylight'}</span>
          </button>
        </div>
      </div>

      {/* Interactive 3D Club World Viewport */}
      <div className="relative w-full h-[460px] sm:h-[520px] rounded-xl overflow-hidden border border-[#1E3250] bg-[#060E1A]">
        <div ref={mountRef} data-testid="gtex-club-world-3d" className="w-full h-full cursor-grab active:cursor-grabbing" />

        <div className="absolute top-3 left-3 z-10 gx-hud-surface px-4 py-2 max-w-md pointer-events-none">
          <div className="font-display text-lg font-bold text-[#E8C766]">
            {activeLocationMeta.label}
          </div>
          <div className="text-xs text-[#CBD5E1]">{activeLocationMeta.caption}</div>
        </div>

        {/* Bottom Environment Switcher Dock */}
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 w-[min(940px,95%)] gx-hud-surface p-2 flex flex-wrap items-center justify-center gap-1.5">
          {LOCATIONS.map((loc) => (
            <button
              key={loc.id}
              type="button"
              onClick={() => setLocation(loc.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                location === loc.id
                  ? 'bg-[#D4AF37] text-[#08111E] font-semibold'
                  : 'text-[#9BAAC2] hover:text-[#F2F5FA] hover:bg-[#162742]'
              }`}
            >
              <GtexIcon name={loc.icon} size={14} />
              <span>{loc.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Institutional Infrastructure & Max-3-Club Portfolio Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 gx-panel p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold text-[#F2F5FA]">
              Stadium Expansion &amp; Facilities Governance
            </h2>
            <span className="font-mono-tabular text-xs text-[#E8C766]">
              Stage {activeClub.facilities.stadiumStage} / 4
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono-tabular text-xs">
            <div className="gx-well p-3">
              <div className="text-[#9BAAC2]">Stadium Seats</div>
              <div className="text-base font-bold text-[#F2F5FA] mt-1">
                {activeClub.facilities.stadiumCapacity.toLocaleString()}
              </div>
            </div>
            <div className="gx-well p-3">
              <div className="text-[#9BAAC2]">Academy Grade</div>
              <div className="text-base font-bold text-[#22C58B] mt-1">
                Level {activeClub.facilities.academyLevel}
              </div>
            </div>
            <div className="gx-well p-3">
              <div className="text-[#9BAAC2]">Medical Lab</div>
              <div className="text-base font-bold text-[#F2F5FA] mt-1">
                Level {activeClub.facilities.medicalLabLevel}
              </div>
            </div>
            <div className="gx-well p-3">
              <div className="text-[#9BAAC2]">Club Trophies</div>
              <div className="text-base font-bold text-[#E8C766] mt-1">
                {activeClub.facilities.trophiesWon.length}
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#1E3250]">
            <div className="text-xs text-[#9BAAC2]">
              {activeClub.facilities.stadiumStage < 4
                ? `Authorise Stage ${activeClub.facilities.stadiumStage + 1} expansion to ${nextStageCap.toLocaleString()} seats for ${upgradeCostGtx.toLocaleString()} GTX. Triggers official inauguration ceremony & Newsroom update.`
                : 'Stadium has reached maximum 75,000-seat flagship capacity.'}
            </div>
            <button
              type="button"
              disabled={activeClub.facilities.stadiumStage >= 4}
              onClick={() => {
                setLocation('stadium_campus');
                onUpgradeStadium();
              }}
              className="px-4 py-2 text-xs font-semibold bg-[#D4AF37] hover:bg-[#E8C766] disabled:opacity-40 text-[#08111E] rounded-lg cursor-pointer whitespace-nowrap shrink-0"
            >
              {activeClub.facilities.stadiumStage >= 4
                ? 'Max Capacity Reached'
                : `Expand Stadium (${upgradeCostGtx.toLocaleString()} GTX)`}
            </button>
          </div>
        </div>

        {/* Multi-Club Ownership Portfolio (Strict Max 3 Clubs Rule) */}
        <div className="lg:col-span-5 gx-panel p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold text-[#F2F5FA]">
              Owner Club Portfolio
            </h2>
            <span className="font-mono-tabular text-xs text-[#9BAAC2]">
              {worldState.clubs.length} / {worldState.maxClubsAllowed} Clubs Max
            </span>
          </div>

          <div className="space-y-2">
            {worldState.clubs.map((club) => (
              <button
                key={club.id}
                type="button"
                onClick={() => onSelectClub(club.id)}
                className={`w-full text-left p-2.5 rounded-lg border flex items-center justify-between cursor-pointer ${
                  club.id === activeClub.id
                    ? 'bg-[#162742] border-[#D4AF37]'
                    : 'bg-[#0A1526] border-[#1E3250] hover:border-[#2E4A73]'
                }`}
              >
                <div>
                  <div className="text-sm font-semibold text-[#F2F5FA]">{club.name}</div>
                  <div className="text-[11px] text-[#9BAAC2]">
                    {club.division} · {club.facilities.stadiumCapacity.toLocaleString()} seats
                  </div>
                </div>
                <span className="font-mono-tabular text-xs text-[#22C58B]">
                  {club.valuationGtx.toLocaleString()} GTX
                </span>
              </button>
            ))}
          </div>

          <form onSubmit={handleCreateClubSubmit} className="pt-2 border-t border-[#1E3250] space-y-2">
            <div className="text-xs font-medium text-[#9BAAC2]">
              Charter New Club (Starts in Foundation Division · Free Entry)
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newClubName}
                onChange={(e) => setNewClubName(e.target.value)}
                placeholder="Club name (e.g. Victoria FC)"
                aria-label="New club name"
                className="flex-1 px-3 py-1.5 text-xs bg-[#050B14] border border-[#1E3250] rounded-md text-[#F2F5FA] placeholder-[#6B7E9B]"
              />
              <input
                type="text"
                value={newClubTag}
                onChange={(e) => setNewClubTag(e.target.value)}
                placeholder="TAG"
                maxLength={3}
                aria-label="New club tag"
                className="w-16 px-2 py-1.5 text-xs uppercase font-mono-tabular bg-[#050B14] border border-[#1E3250] rounded-md text-[#F2F5FA] placeholder-[#6B7E9B]"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold bg-[#162742] hover:bg-[#1e3559] border border-[#2E4A73] text-[#F2F5FA] rounded-md cursor-pointer whitespace-nowrap"
              >
                Charter
              </button>
            </div>
            {clubFormError && <div className="text-xs text-[#E5534B]">{clubFormError}</div>}
          </form>
        </div>
      </div>
    </div>
  );
};
