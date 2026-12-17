import React, { useEffect, useRef, useState } from 'react';
import { AraStaffMember, GtexPlatformState, OwnedClubRecord } from '../../domain/gtexWorldState';
import {
  mountStaffShowcase3DScene,
  StaffShowcase3DController,
} from '../../lib/3d/scenes/StaffShowcase3DScene';
import { StaffExpressionPose } from '../../lib/3d/characters/AraStaffRig';
import { GtexIcon } from '../ui/GtexIcon';

interface StaffMarketWorkspaceProps {
  worldState: GtexPlatformState;
  onHireStaff: (staffId: string) => { ok: boolean; error?: string };
  onDismissStaff: (staffId: string) => { ok: boolean; error?: string };
}

const POSES: Array<{ id: StaffExpressionPose; label: string }> = [
  { id: 'confident', label: 'Confident' },
  { id: 'handshake', label: 'Handshake' },
  { id: 'presenting', label: 'Presenting' },
  { id: 'tense', label: 'Tense' },
  { id: 'dismissed', label: 'Departure' },
  { id: 'seated', label: 'Boardroom' },
];

/**
 * Phase 6 — Ara 3D Non-Playing Staff Market, Executive Negotiations & Boardroom Governance.
 * Enforces Owner ≠ Manager: the owner hires, evaluates, and dismisses staff; managers execute touchline tactics.
 */
export const StaffMarketWorkspace: React.FC<StaffMarketWorkspaceProps> = ({
  worldState,
  onHireStaff,
  onDismissStaff,
}) => {
  const [roleFilter, setRoleFilter] = useState<'all' | 'Manager' | 'technical'>('all');
  const [selectedId, setSelectedId] = useState<string>(worldState.staffCatalog[0].id);
  const [pose, setPose] = useState<StaffExpressionPose>('confident');
  const [actionBanner, setActionBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<StaffShowcase3DController | null>(null);

  const activeClub: OwnedClubRecord =
    worldState.clubs.find((c) => c.id === worldState.activeClubId) || worldState.clubs[0];

  const filteredStaff = worldState.staffCatalog.filter((member) => {
    if (roleFilter === 'Manager') return member.role === 'Manager';
    if (roleFilter === 'technical') return member.role !== 'Manager';
    return true;
  });

  const selectedStaff: AraStaffMember =
    worldState.staffCatalog.find((s) => s.id === selectedId) || worldState.staffCatalog[0];

  const isEmployedHere = selectedStaff.employedByClubId === activeClub.id;
  const isCurrentManager = activeClub.hiredManagerId === selectedStaff.id;

  useEffect(() => {
    if (!mountRef.current) return;
    const ctrl = mountStaffShowcase3DScene(mountRef.current, selectedStaff);
    controllerRef.current = ctrl;
    return () => {
      ctrl.dispose();
      controllerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    controllerRef.current?.setStaff(selectedStaff, pose);
  }, [selectedStaff, pose]);

  const handleHire = () => {
    const res = onHireStaff(selectedStaff.id);
    if (res.ok) {
      setPose('handshake');
      setActionBanner({
        kind: 'ok',
        text: `${selectedStaff.name} appointed as ${selectedStaff.role} for ${activeClub.name}. Matchday & Club World updated.`,
      });
    } else {
      setActionBanner({ kind: 'err', text: res.error || 'Unable to appoint staff member.' });
    }
  };

  const handleDismiss = () => {
    const res = onDismissStaff(selectedStaff.id);
    if (res.ok) {
      setPose('dismissed');
      setActionBanner({
        kind: 'ok',
        text: `Boardroom dismissal executed for ${selectedStaff.name}. Severance (${selectedStaff.severanceGtx.toLocaleString()} GTX) settled.`,
      });
    } else {
      setActionBanner({ kind: 'err', text: res.error || 'Unable to dismiss staff member.' });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F2F5FA]">
            Ara 3D Staff Market &amp; Boardroom Employment
          </h1>
          <div className="text-xs text-[#9BAAC2] mt-0.5">
            Owner ≠ Manager Governance · Appoint Managers, Sporting Directors &amp; Medical Heads · Ara 3D Gen Non-Playing Archetypes
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#0F1C30] border border-[#1E3250] rounded-lg self-start sm:self-auto">
          {(
            [
              ['all', 'All Staff'],
              ['Manager', 'Managers'],
              ['technical', 'Executive & Technical'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setRoleFilter(id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                roleFilter === id
                  ? 'bg-[#D4AF37] text-[#08111E]'
                  : 'text-[#9BAAC2] hover:text-[#F2F5FA]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {actionBanner && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-3 ${
            actionBanner.kind === 'ok'
              ? 'bg-[#0F2420] border-[#22C58B]/50 text-[#A7F3D0]'
              : 'bg-[#2A1318] border-[#E5534B]/50 text-[#FCA5A5]'
          }`}
        >
          <span>{actionBanner.text}</span>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="text-[#9BAAC2] hover:text-[#F2F5FA] cursor-pointer"
            aria-label="Dismiss notice"
          >
            <GtexIcon name="x" size={14} />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Staff Roster List */}
        <div className="lg:col-span-4 gx-panel p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#F2F5FA]">
              Candidate &amp; Club Staff Registry
            </h2>
            <span className="font-mono-tabular text-xs text-[#9BAAC2]">
              {filteredStaff.length} profiles
            </span>
          </div>

          <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
            {filteredStaff.map((member) => {
              const selected = member.id === selectedStaff.id;
              const employed = member.employedByClubId === activeClub.id;
              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(member.id);
                    setPose(employed ? 'confident' : 'presenting');
                  }}
                  className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#162742] border-[#D4AF37]'
                      : 'bg-[#0A1526] border-[#1E3250] hover:border-[#2E4A73]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#F2F5FA] truncate">
                      {member.name}
                    </span>
                    <span className="font-mono-tabular text-xs font-bold text-[#E8C766] shrink-0">
                      RTG {member.rating}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#9BAAC2] mt-1">
                    <span>
                      {member.role} · {member.nationality}
                    </span>
                    <span className={employed ? 'text-[#22C58B] font-semibold' : 'text-[#6B7E9B]'}>
                      {employed ? 'Employed' : 'Available'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Center: Live 3D Ara Staff Viewport */}
        <div className="lg:col-span-4 gx-panel overflow-hidden flex flex-col">
          <div className="relative flex-1 min-h-[380px] bg-[#071120]">
            <div ref={mountRef} data-testid="gtex-ara-staff-3d" className="w-full h-full min-h-[380px]" />
            <div className="absolute top-3 left-3 gx-hud-surface px-3 py-1.5 pointer-events-none">
              <div className="text-xs font-semibold text-[#E8C766]">{selectedStaff.name}</div>
              <div className="text-[11px] text-[#9BAAC2]">
                Ara 3D Gen · {selectedStaff.araProfile.attire.replace(/_/g, ' ')}
              </div>
            </div>
          </div>

          <div className="p-3 bg-[#091424] border-t border-[#1E3250]">
            <div className="text-[11px] text-[#9BAAC2] mb-1.5">Conversational &amp; Boardroom Pose</div>
            <div className="flex flex-wrap gap-1">
              {POSES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPose(p.id)}
                  className={`px-2.5 py-1 text-[11px] rounded cursor-pointer ${
                    pose === p.id
                      ? 'bg-[#D4AF37] text-[#08111E] font-semibold'
                      : 'bg-[#0F1C30] text-[#9BAAC2] hover:text-[#F2F5FA]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Dossier, Tactics & Contract Execution */}
        <div className="lg:col-span-4 gx-panel p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div>
              <div className="text-xs font-semibold text-[#D4AF37]">{selectedStaff.role}</div>
              <h2 className="font-display text-2xl font-bold text-[#F2F5FA] mt-0.5">
                {selectedStaff.name}
              </h2>
              <div className="text-xs text-[#9BAAC2]">
                {selectedStaff.nationality} · Age {selectedStaff.age} · {selectedStaff.tacticalStyle}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 font-mono-tabular text-xs">
              <div className="gx-well p-3">
                <div className="text-[#9BAAC2]">Career Win Rate</div>
                <div className="text-base font-bold text-[#22C58B] mt-0.5">
                  {selectedStaff.winRatePct}%
                </div>
              </div>
              <div className="gx-well p-3">
                <div className="text-[#9BAAC2]">Board Trust</div>
                <div className="text-base font-bold text-[#E8C766] mt-0.5">
                  {selectedStaff.trustScore} / 100
                </div>
              </div>
              <div className="gx-well p-3">
                <div className="text-[#9BAAC2]">Weekly Wage</div>
                <div className="text-sm font-bold text-[#F2F5FA] mt-0.5">
                  {selectedStaff.wageFanPerWeek.toLocaleString()} FAN
                </div>
              </div>
              <div className="gx-well p-3">
                <div className="text-[#9BAAC2]">Severance Clause</div>
                <div className="text-sm font-bold text-[#F2F5FA] mt-0.5">
                  {selectedStaff.severanceGtx.toLocaleString()} GTX
                </div>
              </div>
            </div>

            {selectedStaff.role === 'Manager' && (
              <div className="gx-well p-3 space-y-1.5 text-xs">
                <div className="font-semibold text-[#E8C766]">
                  Touchline Tactical Doctrine ({selectedStaff.preferredFormation})
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono-tabular text-[11px] text-[#CBD5E1]">
                  <span>Pressing: {selectedStaff.tactics.pressingIntensity}</span>
                  <span>Def Line: {selectedStaff.tactics.defensiveLineHeight}</span>
                  <span>Tempo: {selectedStaff.tactics.tempo}</span>
                  <span>Width: {selectedStaff.tactics.width}</span>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[#9BAAC2]">Career History</div>
              <ul className="space-y-1 text-xs text-[#CBD5E1]">
                {selectedStaff.careerHistory.map((item, idx) => (
                  <li key={idx} className="gx-well px-2.5 py-1.5">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Contract Actions -> Fire GtexCinematicDirector */}
          <div className="pt-3 border-t border-[#1E3250] space-y-2">
            {!isEmployedHere ? (
              <button
                type="button"
                onClick={handleHire}
                className="w-full py-2.5 px-4 text-xs font-semibold bg-[#D4AF37] hover:bg-[#E8C766] text-[#08111E] rounded-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                <GtexIcon name="handshake" weight="fill" size={15} />
                <span>
                  Appoint {selectedStaff.role} (Triggers Official Arrival Ceremony)
                </span>
              </button>
            ) : (
              <div className="space-y-2">
                <div className="text-xs text-[#22C58B] font-medium flex items-center gap-1.5">
                  <GtexIcon name="check-circle" weight="fill" size={14} />
                  <span>
                    {isCurrentManager
                      ? `Active First-Team Manager at ${activeClub.name}`
                      : `Active Executive Staff at ${activeClub.name}`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="w-full py-2.5 px-4 text-xs font-semibold bg-[#2E161B] hover:bg-[#3f1c23] border border-[#E5534B]/60 text-[#FCA5A5] rounded-lg flex items-center justify-center gap-2 cursor-pointer"
                >
                  <GtexIcon name="warning-circle" size={15} />
                  <span>
                    Boardroom Dismissal (Pay {selectedStaff.severanceGtx.toLocaleString()} GTX Severance)
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
