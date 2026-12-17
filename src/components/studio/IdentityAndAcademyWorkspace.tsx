import React, { useEffect, useRef, useState } from 'react';
import {
  AcademyProspect,
  Crest3DDefinition,
  GtexPlatformState,
  Kit3DDefinition,
  OwnedClubRecord,
} from '../../domain/gtexWorldState';
import {
  IdentityStudio3DController,
  IdentityStudioMode,
  mountIdentityStudio3DScene,
} from '../../lib/3d/scenes/IdentityStudio3DScene';
import { GtexIcon } from '../ui/GtexIcon';

interface IdentityAndAcademyWorkspaceProps {
  mode: 'identity_studio' | 'academy';
  worldState: GtexPlatformState;
  onSaveClubIdentity: (crest: Crest3DDefinition, kits: Kit3DDefinition) => void;
  onTrainProspect: (prospectId: string, focus: AcademyProspect['trainingFocus']) => void;
  onPromoteProspect: (prospectId: string) => void;
  onHostTrophyCeremony: (awardTitle: string, competition: string) => void;
}

const CREST_PALETTES = ['#0E2444', '#14332A', '#3B1522', '#1F2937', '#2B1D4E', '#4A2511'];
const KIT_PALETTES = ['#0F2547', '#EDE8DC', '#112E28', '#8B1E24', '#1E3A8A', '#D97706', '#18181B'];
const ACCENT_PALETTES = ['#D4AF37', '#22C58B', '#F2F5FA', '#E8C766', '#4E8DF5', '#E5534B'];

/**
 * Phase 7 (3D Crest & Jersey Studio — Zero SVG) & Phase 8 (Youth Academy, Regional/Global Awards &
 * Protected 4,134-Player Legendary Registry Governance).
 */
export const IdentityAndAcademyWorkspace: React.FC<IdentityAndAcademyWorkspaceProps> = ({
  mode,
  worldState,
  onSaveClubIdentity,
  onTrainProspect,
  onPromoteProspect,
  onHostTrophyCeremony,
}) => {
  const activeClub: OwnedClubRecord =
    worldState.clubs.find((c) => c.id === worldState.activeClubId) || worldState.clubs[0];

  const [studioMode, setStudioMode] = useState<IdentityStudioMode>('crest_3d');
  const [draftCrest, setDraftCrest] = useState<Crest3DDefinition>(() =>
    structuredClone(activeClub.crest),
  );
  const [draftKits, setDraftKits] = useState<Kit3DDefinition>(() =>
    structuredClone(activeClub.kits),
  );
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const studioMountRef = useRef<HTMLDivElement | null>(null);
  const studioCtrlRef = useRef<IdentityStudio3DController | null>(null);

  useEffect(() => {
    setDraftCrest(structuredClone(activeClub.crest));
    setDraftKits(structuredClone(activeClub.kits));
  }, [activeClub.id, activeClub.crest, activeClub.kits]);

  useEffect(() => {
    if (mode !== 'identity_studio' || !studioMountRef.current) return;
    const ctrl = mountIdentityStudio3DScene(
      studioMountRef.current,
      studioMode,
      draftCrest,
      draftKits,
    );
    studioCtrlRef.current = ctrl;
    return () => {
      ctrl.dispose();
      studioCtrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    studioCtrlRef.current?.updateDesign(studioMode, draftCrest, draftKits);
  }, [studioMode, draftCrest, draftKits]);

  const activeKitSlot: 'home' | 'away' | 'third' =
    studioMode === 'jersey_away' ? 'away' : studioMode === 'jersey_third' ? 'third' : 'home';

  const updateKitField = <K extends keyof Kit3DDefinition['home']>(
    field: K,
    value: Kit3DDefinition['home'][K],
  ) => {
    setDraftKits((prev) => ({
      ...prev,
      [activeKitSlot]: {
        ...prev[activeKitSlot],
        [field]: value,
      },
    }));
  };

  if (mode === 'identity_studio') {
    const activeKit = draftKits[activeKitSlot];
    return (
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F2F5FA]">
              3D Club Identity &amp; Kit Studio
            </h1>
            <div className="text-xs text-[#9BAAC2] mt-0.5">
              Zero-SVG Extruded Metallic 3D Crest &amp; Rotatable Humanoid Jersey Configurator · Propagates Live to Matchday &amp; Club World
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#0F1C30] border border-[#1E3250] rounded-lg self-start sm:self-auto">
            {(
              [
                ['crest_3d', '3D Crest'],
                ['jersey_home', 'Home Kit'],
                ['jersey_away', 'Away Kit'],
                ['jersey_third', 'Third Kit'],
              ] as Array<[IdentityStudioMode, string]>
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setStudioMode(m)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                  studioMode === m
                    ? 'bg-[#D4AF37] text-[#08111E]'
                    : 'text-[#9BAAC2] hover:text-[#F2F5FA]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {savedNotice && (
          <div className="px-4 py-2.5 rounded-lg bg-[#0F2420] border border-[#22C58B]/50 text-xs text-[#A7F3D0] flex items-center justify-between">
            <span>{savedNotice}</span>
            <button
              type="button"
              onClick={() => setSavedNotice(null)}
              className="text-[#9BAAC2] hover:text-[#F2F5FA] cursor-pointer"
              aria-label="Close confirmation"
            >
              <GtexIcon name="x" size={14} />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* 3D Interactive Turntable Viewport */}
          <div className="lg:col-span-7 relative h-[480px] rounded-xl overflow-hidden border border-[#1E3250] bg-[#071120]">
            <div
              ref={studioMountRef}
              data-testid="gtex-identity-studio-3d"
              className="w-full h-full"
            />
            <div className="absolute top-3 left-3 gx-hud-surface px-3.5 py-2 pointer-events-none">
              <div className="font-display text-lg font-bold text-[#E8C766]">
                {activeClub.name} · {studioMode === 'crest_3d' ? 'Extruded 3D Crest' : `${activeKitSlot.toUpperCase()} Kit`}
              </div>
              <div className="text-[11px] text-[#9BAAC2]">
                Real-time PBR metallic &amp; procedural canvas fabric (Zero SVG)
              </div>
            </div>
          </div>

          {/* Right Configuration Panel */}
          <div className="lg:col-span-5 gx-panel p-5 flex flex-col justify-between gap-4">
            {studioMode === 'crest_3d' ? (
              <div className="space-y-4">
                <h2 className="font-display text-xl font-bold text-[#F2F5FA]">
                  3D Metallic Crest Parameters
                </h2>

                <div>
                  <div className="text-xs text-[#9BAAC2] mb-1.5">Crest Silhouette</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['shield', 'roundel', 'diamond', 'pennant'] as const).map((shape) => (
                      <button
                        key={shape}
                        type="button"
                        onClick={() => setDraftCrest((c) => ({ ...c, shape }))}
                        className={`py-2 text-xs font-medium capitalize rounded border cursor-pointer ${
                          draftCrest.shape === shape
                            ? 'bg-[#162742] border-[#D4AF37] text-[#E8C766]'
                            : 'bg-[#0A1526] border-[#1E3250] text-[#9BAAC2]'
                        }`}
                      >
                        {shape}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-[#9BAAC2] mb-1.5">Metallic Rim Finish</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['gold', 'silver', 'obsidian'] as const).map((finish) => (
                      <button
                        key={finish}
                        type="button"
                        onClick={() => setDraftCrest((c) => ({ ...c, metallicFinish: finish }))}
                        className={`py-2 text-xs font-medium capitalize rounded border cursor-pointer ${
                          draftCrest.metallicFinish === finish
                            ? 'bg-[#162742] border-[#D4AF37] text-[#E8C766]'
                            : 'bg-[#0A1526] border-[#1E3250] text-[#9BAAC2]'
                        }`}
                      >
                        {finish}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-[#9BAAC2] mb-1.5">Center Embossed Emblem</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['crown', 'star', 'pillars'] as const).map((emblem) => (
                      <button
                        key={emblem}
                        type="button"
                        onClick={() => setDraftCrest((c) => ({ ...c, emblem }))}
                        className={`py-2 text-xs font-medium capitalize rounded border cursor-pointer ${
                          draftCrest.emblem === emblem
                            ? 'bg-[#162742] border-[#D4AF37] text-[#E8C766]'
                            : 'bg-[#0A1526] border-[#1E3250] text-[#9BAAC2]'
                        }`}
                      >
                        {emblem}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-[#9BAAC2] mb-1.5">Enamel Primary Colour</div>
                  <div className="flex flex-wrap gap-2">
                    {CREST_PALETTES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Select crest color ${hex}`}
                        onClick={() => setDraftCrest((c) => ({ ...c, primaryColor: hex }))}
                        className={`w-8 h-8 rounded-md border-2 cursor-pointer ${
                          draftCrest.primaryColor === hex ? 'border-[#E8C766] scale-105' : 'border-[#1E3250]'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gx-well p-3">
                  <span className="text-xs text-[#9BAAC2]">Championship Stars</span>
                  <div className="flex items-center gap-2">
                    {[0, 1, 2, 3].map((stars) => (
                      <button
                        key={stars}
                        type="button"
                        onClick={() => setDraftCrest((c) => ({ ...c, starsCount: stars }))}
                        className={`w-7 h-7 text-xs font-mono-tabular rounded cursor-pointer ${
                          draftCrest.starsCount === stars
                            ? 'bg-[#D4AF37] text-[#08111E] font-bold'
                            : 'bg-[#0F1C30] text-[#9BAAC2]'
                        }`}
                      >
                        {stars}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <h2 className="font-display text-xl font-bold text-[#F2F5FA] capitalize">
                  {activeKitSlot} Jersey &amp; Matchday Kit
                </h2>

                <div>
                  <div className="text-xs text-[#9BAAC2] mb-1.5">Fabric Pattern</div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {(['solid', 'stripes', 'hoops', 'sash', 'halves'] as const).map((pattern) => (
                      <button
                        key={pattern}
                        type="button"
                        onClick={() => updateKitField('pattern', pattern)}
                        className={`py-2 text-xs font-medium capitalize rounded border cursor-pointer ${
                          activeKit.pattern === pattern
                            ? 'bg-[#162742] border-[#D4AF37] text-[#E8C766]'
                            : 'bg-[#0A1526] border-[#1E3250] text-[#9BAAC2]'
                        }`}
                      >
                        {pattern}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-[#9BAAC2] mb-1.5">Primary Jersey Colour</div>
                  <div className="flex flex-wrap gap-2">
                    {KIT_PALETTES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Primary kit color ${hex}`}
                        onClick={() => updateKitField('primary', hex)}
                        className={`w-8 h-8 rounded-md border-2 cursor-pointer ${
                          activeKit.primary === hex ? 'border-[#E8C766]' : 'border-[#1E3250]'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-[#9BAAC2] mb-1.5">Trim &amp; Number Accent</div>
                  <div className="flex flex-wrap gap-2">
                    {ACCENT_PALETTES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Accent kit color ${hex}`}
                        onClick={() => updateKitField('accent', hex)}
                        className={`w-8 h-8 rounded-md border-2 cursor-pointer ${
                          activeKit.accent === hex ? 'border-[#F2F5FA]' : 'border-[#1E3250]'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-[#9BAAC2] mb-1.5">Match Shorts Colour</div>
                  <div className="flex flex-wrap gap-2">
                    {KIT_PALETTES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Shorts color ${hex}`}
                        onClick={() => updateKitField('shorts', hex)}
                        className={`w-8 h-8 rounded-md border-2 cursor-pointer ${
                          activeKit.shorts === hex ? 'border-[#E8C766]' : 'border-[#1E3250]'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-[#1E3250]">
              <button
                type="button"
                onClick={() => {
                  onSaveClubIdentity(draftCrest, draftKits);
                  setSavedNotice(
                    `Saved 3D Crest & Matchday Kits for ${activeClub.name}. Updated live in Matchday Broadcast & Club World.`,
                  );
                }}
                className="w-full py-2.5 px-4 text-xs font-semibold bg-[#D4AF37] hover:bg-[#E8C766] text-[#08111E] rounded-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                <GtexIcon name="shield-star" weight="fill" size={15} />
                <span>Publish 3D Club Identity &amp; Kits</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Phase 8 — Youth Academy Pipeline, Regional/Global Awards & Protected 4,134-Player Registry
  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F2F5FA]">
          Youth Academy, Ceremonies &amp; Legendary Registry
        </h1>
        <div className="text-xs text-[#9BAAC2] mt-0.5">
          Develop &amp; Promote Academy Graduates to First-Team Matchday Squad · Regional/Global Award Ceremonies · Protected 4,134-Player Registry
        </div>
      </div>

      {/* Youth Academy Prospects Table */}
      <div className="gx-panel p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-bold text-[#F2F5FA]">
              Academy Development Pipeline ({activeClub.name})
            </h2>
            <p className="text-xs text-[#9BAAC2]">
              Academy Grade Level {activeClub.facilities.academyLevel} · Head of Youth Dev oversees daily 3D pitch drills
            </p>
          </div>
          <span className="font-mono-tabular text-xs text-[#22C58B]">
            {worldState.academyProspects.filter((p) => p.promotedToFirstTeam).length} Promoted to First Team
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {worldState.academyProspects.map((prospect) => (
            <div key={prospect.id} className="gx-well p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-[#F2F5FA] flex items-center gap-2">
                    <span>{prospect.name}</span>
                    <span className="text-[11px] font-mono-tabular text-[#E8C766]">
                      {prospect.role}
                    </span>
                  </div>
                  <div className="text-xs text-[#9BAAC2]">
                    {prospect.nationality} · Age {prospect.age} · Focus: {prospect.trainingFocus}
                  </div>
                </div>
                <div className="text-right font-mono-tabular">
                  <div className="text-xs text-[#F2F5FA] font-semibold">
                    GSI {prospect.currentGsi} → {prospect.potentialGsi}
                  </div>
                  <div className="text-[11px] text-[#22C58B]">
                    Readiness {prospect.developmentProgressPct}%
                  </div>
                </div>
              </div>

              <div className="w-full h-1.5 bg-[#050B14] rounded overflow-hidden">
                <div
                  className="h-full bg-[#22C58B]"
                  style={{ width: `${Math.min(100, prospect.developmentProgressPct)}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1">
                  {(['Passing', 'Finishing', 'Defending', 'Goalkeeping'] as const).map((focus) => (
                    <button
                      key={focus}
                      type="button"
                      onClick={() => onTrainProspect(prospect.id, focus)}
                      className={`px-2 py-1 text-[11px] rounded cursor-pointer ${
                        prospect.trainingFocus === focus
                          ? 'bg-[#1a3457] text-[#F2F5FA] border border-[#4E8DF5]/50'
                          : 'bg-[#0F1C30] text-[#9BAAC2] hover:text-[#F2F5FA]'
                      }`}
                    >
                      {focus}
                    </button>
                  ))}
                </div>

                {prospect.promotedToFirstTeam ? (
                  <span className="text-xs font-semibold text-[#22C58B] flex items-center gap-1">
                    <GtexIcon name="check-circle" weight="fill" size={14} />
                    <span>First-Team Registered</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onPromoteProspect(prospect.id)}
                    className="px-3 py-1.5 text-xs font-semibold bg-[#D4AF37] hover:bg-[#E8C766] text-[#08111E] rounded-md cursor-pointer whitespace-nowrap"
                  >
                    Promote to First Team
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Bottom Split: Regional & Global Awards Ceremonies + Protected 4,134-Player Legendary Registry */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 gx-panel p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold text-[#F2F5FA]">
              Regional &amp; Global Award Ceremonies
            </h2>
            <span className="font-mono-tabular text-xs text-[#E8C766]">
              {activeClub.facilities.trophiesWon.length} Honours in 3D Trophy Room
            </span>
          </div>

          <div className="space-y-2">
            {activeClub.facilities.trophiesWon.map((tr) => (
              <div key={tr.id} className="gx-well p-3 flex items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-semibold text-[#F2F5FA]">{tr.title}</div>
                  <div className="text-[#9BAAC2]">
                    {tr.competition} · Season {tr.season}
                  </div>
                </div>
                <GtexIcon name="trophy" weight="fill" size={18} className="text-[#D4AF37]" />
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-[#1E3250] flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                onHostTrophyCeremony(
                  'GTEX Continental Golden Boot & Academy Excellence Award',
                  'GTEX Regional & Global Honours Gala',
                )
              }
              className="px-4 py-2 text-xs font-semibold bg-[#D4AF37] hover:bg-[#E8C766] text-[#08111E] rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <GtexIcon name="medal" weight="fill" size={14} />
              <span>Convene Official Trophy Ceremony</span>
            </button>
          </div>
        </div>

        {/* Protected 4,134-Player Legendary Registry Governance */}
        <div className="lg:col-span-6 gx-panel p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold text-[#F2F5FA]">
              Protected Legendary Player Registry
            </h2>
            <span className="text-xs font-semibold text-[#22C58B] flex items-center gap-1">
              <GtexIcon name="lock-simple" weight="fill" size={13} />
              <span>Read-Only Protected</span>
            </span>
          </div>
          <p className="text-xs text-[#9BAAC2] leading-relaxed">
            GTEX preserves all {worldState.legendaryRegistryMeta.totalProfiles.toLocaleString()}{' '}
            canonical records in <span className="font-mono-tabular text-[#F2F5FA]">legendary_player_profiles</span>{' '}
            and protects existing verified Cloudinary portraits without overwriting or minting duplicate shares.
          </p>

          <div className="grid grid-cols-3 gap-2.5 font-mono-tabular text-xs">
            <div className="gx-well p-3">
              <div className="text-[#9BAAC2]">Sportmonks</div>
              <div className="text-base font-bold text-[#F2F5FA] mt-0.5">
                {worldState.legendaryRegistryMeta.sportmonksCount.toLocaleString()}
              </div>
            </div>
            <div className="gx-well p-3">
              <div className="text-[#9BAAC2]">FM23</div>
              <div className="text-base font-bold text-[#E8C766] mt-0.5">
                {worldState.legendaryRegistryMeta.fm23Count.toLocaleString()}
              </div>
            </div>
            <div className="gx-well p-3">
              <div className="text-[#9BAAC2]">SoFIFA</div>
              <div className="text-base font-bold text-[#22C58B] mt-0.5">
                {worldState.legendaryRegistryMeta.sofifaCount.toLocaleString()}
              </div>
            </div>
          </div>

          <div className="gx-well p-3 text-[11px] text-[#9BAAC2] space-y-1">
            <div>
              • Rating Governance: Strictly 4 players rated 98 (Pelé, Maradona, CR7 age 20, Messi age 20); Legend floor 80.
            </div>
            <div>
              • Portrait Workflow: <span className="font-mono-tabular text-[#F2F5FA]">{worldState.legendaryRegistryMeta.cloudinaryFaceWorkflow}</span> (no face overwrites).
            </div>
            <div>
              • Retired Duplicate IDs: Strictly archived &amp; excluded from all exchange queries.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
