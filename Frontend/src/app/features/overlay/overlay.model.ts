import { Language } from '../../i18n/languages';

export const OVERLAY_PERIODS = ['stream', 'month', 'all'] as const;
export type OverlayPeriod = typeof OVERLAY_PERIODS[number];
export type OverlayStyle = 'card' | 'compact' | 'plain';
export type OverlaySize = 'small' | 'medium' | 'large';
export type OverlayRowCount = 3 | 5 | 10;

export interface OverlayTopSettings {
  enabled: boolean;
  /** 1–60. */
  intervalMinutes: number;
}

export interface OverlaySettings {
  stream: OverlayTopSettings;
  month: OverlayTopSettings;
  all: OverlayTopSettings;
  /** 10–30, including the appearing and disappearing animations. */
  durationSeconds: number;
  style: OverlayStyle;
  /** '#rrggbb'. */
  accent: string;
  size: OverlaySize;
  rows: OverlayRowCount;
  showAvatars: boolean;
  showGains: boolean;
  language: Language;
}

export interface OverlayViewer {
  twitchUserId: string;
  displayName: string;
  profileImageUrl?: string | null;
  experience: number;
}

export interface OverlayTop {
  /** Identifies the stream or month: gains are only comparable while it stays the same. */
  periodKey: string;
  viewers: OverlayViewer[];
}

export interface Overlay {
  isLive: boolean;
  settings: OverlaySettings;
}

export interface OwnerOverlay {
  token: string;
  settings: OverlaySettings;
}

/** Links with a Twitch ID, issued before overlays had settings, keep showing the all-time top every 10 minutes. */
export function legacyOverlaySettings(language: Language): OverlaySettings {
  return {
    stream: { enabled: false, intervalMinutes: 10 },
    month: { enabled: false, intervalMinutes: 10 },
    all: { enabled: true, intervalMinutes: 10 },
    durationSeconds: 12, style: 'card', accent: '#a3baff', size: 'medium', rows: 10,
    showAvatars: true, showGains: true, language
  };
}

export const OVERLAY_SCALE: Record<OverlaySize, number> = { small: .8, medium: 1, large: 1.25 };
export const OVERLAY_CARD_WIDTH = 560;
/** Free space around the card in the browser source. */
export const OVERLAY_MARGIN = 16;
/** Distance between rows, row height and everything else in the card, px. The card styles use the first two. */
export const OVERLAY_GEOMETRY: Record<OverlayStyle, { pitch: number; row: number; chrome: number }> = {
  card: { pitch: 58, row: 52, chrome: 136 },
  compact: { pitch: 40, row: 36, chrome: 96 },
  plain: { pitch: 50, row: 46, chrome: 76 }
};

export function overlayListHeight(style: OverlayStyle, rows: number): number {
  const { pitch, row } = OVERLAY_GEOMETRY[style];
  return pitch * (rows - 1) + row;
}

/** Browser source size that fits the whole card, rounded up to 10 px. */
export function overlaySourceSize(settings: Pick<OverlaySettings, 'style' | 'size' | 'rows'>): { width: number; height: number } {
  const scale = OVERLAY_SCALE[settings.size];
  const height = OVERLAY_GEOMETRY[settings.style].chrome + overlayListHeight(settings.style, settings.rows);
  const fit = (length: number) => Math.ceil((length * scale + OVERLAY_MARGIN * 2) / 10) * 10;
  return { width: fit(OVERLAY_CARD_WIDTH), height: fit(height) };
}
