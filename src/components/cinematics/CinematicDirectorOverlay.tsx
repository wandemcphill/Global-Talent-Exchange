import React, { useEffect, useRef, useState } from 'react';
import {
  GtexCinematicEventPayload,
  gtexCinematicDirector,
} from '../../lib/3d/cinematics/GtexCinematicDirector';
import { GtexIcon } from '../ui/GtexIcon';
import { matchAudioEngine } from '../../engine/audio/matchAudioEngine';
import { mountCinematicStage3D } from '../../lib/3d/scenes/CinematicStage3D';

const CATEGORY_LABELS: Record<GtexCinematicEventPayload['eventCategory'], string> = {
  manager_hiring_arrival: 'Manager Appointment & Arrival',
  manager_dismissal_departure: 'Boardroom Dismissal & Departure',
  new_player_introduction: 'New Player Unveiling',
  staff_recruitment: 'Executive Staff Appointment',
  trophy_ceremony: 'Official Trophy Ceremony',
  stadium_opening: 'Stadium Inauguration & Expansion',
  academy_graduation: 'Academy First-Team Graduation',
  club_milestone: 'Institutional Club Milestone',
  major_transfer: 'Major Exchange Transfer',
  national_team_presentation: 'National-Team Squad Presentation',
};

/**
 * Phase 4 & Phase 10 — Reusable Event-Driven GtexCinematicDirector Presentation Stage.
 * Renders real 3D Mixamo footballers, Ara 3D Gen staff, and Championship Trophy ceremony stages
 * alongside grounded dialogue beats backed strictly by verified backendReceiptId payloads.
 */
export const CinematicDirectorOverlay: React.FC = () => {
  const [active, setActive] = useState<GtexCinematicEventPayload | null>(() =>
    gtexCinematicDirector.getActiveEvent(),
  );
  const [beatIndex, setBeatIndex] = useState(0);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return gtexCinematicDirector.subscribe((evt) => {
      setActive(evt);
      setBeatIndex(0);
      if (evt) {
        matchAudioEngine.playCeremonyChord();
      }
    });
  }, []);

  useEffect(() => {
    if (!active || !stageContainerRef.current) return;
    const controller = mountCinematicStage3D(stageContainerRef.current, active);
    return () => {
      controller.dispose();
    };
  }, [active]);

  if (!active) return null;

  const beat = active.dialogueBeats[Math.min(beatIndex, active.dialogueBeats.length - 1)];
  const isLastBeat = beatIndex >= active.dialogueBeats.length - 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={active.title}
      data-testid="gtex-cinematic-director-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#040912]/90"
    >
      <div className="w-full max-w-3xl gx-elevated overflow-hidden border border-[#D4AF37]/50">
        {/* Cinematic Letterbox Header */}
        <div className="px-6 py-4 bg-[#071120] border-b border-[#1E3250] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-[#D4AF37] font-medium">
              <GtexIcon name="video-camera" weight="fill" size={14} />
              <span>{CATEGORY_LABELS[active.eventCategory]}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#9BAAC2] capitalize">{active.mode} Sequence</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#6B7E9B] font-mono-tabular">
                Camera: {active.cameraChoreography.replace(/_/g, ' ')}
              </span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F2F5FA] mt-1">
              {active.title}
            </h2>
            <p className="text-sm text-[#9BAAC2]">{active.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => gtexCinematicDirector.dismiss()}
            className="px-3 py-1.5 text-xs font-medium text-[#9BAAC2] hover:text-[#F2F5FA] bg-[#0F1C30] border border-[#1E3250] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            Skip Sequence
          </button>
        </div>

        {/* Real 3D Ceremony Stage Viewport */}
        <div
          ref={stageContainerRef}
          data-testid="gtex-cinematic-3d-stage"
          className="relative w-full h-[230px] bg-[#071120] border-b border-[#1E3250]"
        />

        {/* Visual Stage Summary + Grounded Dialogue Beat */}
        <div className="p-6 space-y-5 bg-[#0A1526]">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2 p-5 gx-well border-[#2E4A73]">
              <div className="flex items-center justify-between gap-2 text-xs text-[#9BAAC2] mb-2">
                <span className="font-semibold text-[#E8C766]">{beat.speaker}</span>
                <span>
                  {beat.role} · Tone: <span className="capitalize text-[#F2F5FA]">{beat.expression}</span>
                </span>
              </div>
              <p className="text-base text-[#F2F5FA] leading-relaxed">&ldquo;{beat.line}&rdquo;</p>
              <div className="mt-4 flex items-center justify-between text-xs text-[#6B7E9B]">
                <span>
                  Beat {beatIndex + 1} of {active.dialogueBeats.length}
                </span>
                <span className="font-mono-tabular">Scene: {active.sceneId.replace(/_/g, ' ')}</span>
              </div>
            </div>

            <div className="p-4 gx-well space-y-2">
              <div className="text-xs font-semibold text-[#D4AF37]">Verified Event Record</div>
              <ul className="space-y-1.5 text-xs text-[#9BAAC2]">
                {active.factsSummary.map((fact, idx) => (
                  <li key={idx} className="leading-snug">
                    {fact}
                  </li>
                ))}
              </ul>
              <div className="pt-2 border-t border-[#1E3250] text-[11px] font-mono-tabular text-[#6B7E9B] truncate">
                Receipt: {active.backendReceiptId}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2">
            <div className="text-xs text-[#6B7E9B]">
              Cast: {active.characterNames.join(' · ')}
            </div>
            <div className="flex items-center gap-2">
              {beatIndex > 0 && (
                <button
                  type="button"
                  onClick={() => setBeatIndex((i) => Math.max(0, i - 1))}
                  className="px-4 py-2 text-xs font-medium text-[#9BAAC2] bg-[#0F1C30] border border-[#1E3250] rounded-lg hover:text-[#F2F5FA] cursor-pointer whitespace-nowrap"
                >
                  Previous
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (isLastBeat) gtexCinematicDirector.dismiss();
                  else setBeatIndex((i) => i + 1);
                }}
                className="px-5 py-2 text-xs font-semibold text-[#08111E] bg-[#D4AF37] hover:bg-[#E8C766] rounded-lg cursor-pointer whitespace-nowrap"
              >
                {isLastBeat ? 'Complete Ceremony' : 'Continue'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
