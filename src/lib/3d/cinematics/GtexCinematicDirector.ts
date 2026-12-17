/**
 * GTEX Phase 4 & Phase 10 — Reusable Event-Driven GtexCinematicDirector.
 * Supports all 10 mandatory GTEX cinematic event categories across Matchday, Club World,
 * Staff Employment, Identity Studio, Academy, Transfers, and National-Team Rental.
 * Enforces strict backendReceiptId honesty guardrail: unverified triggers are rejected.
 */

export type CinematicEventCategory =
  | 'manager_hiring_arrival'
  | 'manager_dismissal_departure'
  | 'new_player_introduction'
  | 'staff_recruitment'
  | 'trophy_ceremony'
  | 'stadium_opening'
  | 'academy_graduation'
  | 'club_milestone'
  | 'major_transfer'
  | 'national_team_presentation';

export const ALL_CINEMATIC_EVENT_CATEGORIES: readonly CinematicEventCategory[] = [
  'manager_hiring_arrival',
  'manager_dismissal_departure',
  'new_player_introduction',
  'staff_recruitment',
  'trophy_ceremony',
  'stadium_opening',
  'academy_graduation',
  'club_milestone',
  'major_transfer',
  'national_team_presentation',
];

export type CinematicMode = 'cinematic' | 'conversational';

export type CameraChoreographyPreset =
  | 'boardroom_two_shot'
  | 'tunnel_walkout_dolly'
  | 'stadium_aerial_orbit'
  | 'trophy_stage_pedestal'
  | 'office_handshake_pan'
  | 'academy_pitch_tracking'
  | 'press_conference_zoom';

export interface CinematicDialogueBeat {
  speaker: string;
  role: string;
  line: string;
  expression: 'confident' | 'celebratory' | 'measured' | 'tense' | 'disappointed' | 'proud';
}

export interface GtexCinematicEventPayload {
  eventId: string;
  eventCategory: CinematicEventCategory;
  mode: CinematicMode;
  title: string;
  subtitle: string;
  sceneId:
    | 'boardroom'
    | 'executive_office'
    | 'vip_box'
    | 'trophy_room'
    | 'stadium_arena'
    | 'dressing_room'
    | 'academy_pitch'
    | 'private_jet_tarmac';
  entityIds: string[];
  characterNames: string[];
  animationProfile: string;
  cameraChoreography: CameraChoreographyPreset;
  dialogueBeats: CinematicDialogueBeat[];
  factsSummary: string[];
  triggerVerifiedAt: string;
  backendReceiptId: string;
}

export interface CinematicDispatchResult {
  accepted: boolean;
  reason?: string;
  activeEvent?: GtexCinematicEventPayload;
}

type Listener = (active: GtexCinematicEventPayload | null, history: GtexCinematicEventPayload[]) => void;

export class GtexCinematicDirector {
  private activeEvent: GtexCinematicEventPayload | null = null;
  private history: GtexCinematicEventPayload[] = [];
  private listeners = new Set<Listener>();

  public getActiveEvent(): GtexCinematicEventPayload | null {
    return this.activeEvent;
  }

  public getHistory(): GtexCinematicEventPayload[] {
    return [...this.history];
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const l of this.listeners) {
      l(this.activeEvent, this.getHistory());
    }
  }

  /**
   * Validates and triggers a cinematic or conversational sequence.
   * Rejects any payload lacking a valid non-empty backendReceiptId or unsupported category.
   */
  public trigger(payload: GtexCinematicEventPayload): CinematicDispatchResult {
    if (!ALL_CINEMATIC_EVENT_CATEGORIES.includes(payload.eventCategory)) {
      return {
        accepted: false,
        reason: `Unsupported cinematic event category: ${String(payload.eventCategory)}`,
      };
    }
    if (!payload.backendReceiptId || payload.backendReceiptId.trim().length < 6) {
      return {
        accepted: false,
        reason: 'Rejected unverified cinematic trigger: missing committed backendReceiptId.',
      };
    }
    if (!payload.dialogueBeats || payload.dialogueBeats.length === 0) {
      return {
        accepted: false,
        reason: 'Cinematic event requires at least one grounded dialogue or narration beat.',
      };
    }

    this.activeEvent = payload;
    this.history.unshift(payload);
    if (this.history.length > 30) {
      this.history.pop();
    }
    this.emit();
    return { accepted: true, activeEvent: payload };
  }

  public dismiss(): void {
    this.activeEvent = null;
    this.emit();
  }
}

export const gtexCinematicDirector = new GtexCinematicDirector();
