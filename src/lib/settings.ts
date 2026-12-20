import type { MidiView, Style } from '../types';

/**
 * Preferences that outlive one project: the defaults a new project starts
 * with, plus the two MIDI overlays. They are stored on this computer.
 */
export interface AppSettings {
  /** Font a new project starts with. */
  defaultFont: string;
  /** Canvas colour when there is no background picture or video. */
  bgColor: string;
  /** Seconds a lyric line appears before it is sung. */
  lineLeadIn: number;
  /** Seconds a finished line stays, capped by the next line on its row. */
  holdTime: number;
  fadeEnabled: boolean;
  fadeIn: number;
  fadeOut: number;
  /** Which MIDI picture a new project starts with. */
  midiView: MidiView;
  showNoteHighway: boolean;
}

const STORAGE_KEY = 'karaoke-studio.settings';

export const DEFAULT_SETTINGS: AppSettings = {
  defaultFont: 'Segoe UI',
  bgColor: '#000000',
  lineLeadIn: 5,
  holdTime: 1.5,
  fadeEnabled: true,
  fadeIn: 500,
  fadeOut: 1000,
  midiView: 'pianoRoll',
  showNoteHighway: true,
};

const num = (value: unknown, fallback: number): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

/** Read the saved preferences, filling anything missing with its default. */
export function loadSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const saved = JSON.parse(raw) as Partial<AppSettings> & { showMidiVisualizer?: boolean };
    return {
      defaultFont:
        typeof saved.defaultFont === 'string' && saved.defaultFont.trim()
          ? saved.defaultFont
          : DEFAULT_SETTINGS.defaultFont,
      bgColor:
        typeof saved.bgColor === 'string' && /^#[0-9a-f]{6}$/i.test(saved.bgColor)
          ? saved.bgColor
          : DEFAULT_SETTINGS.bgColor,
      lineLeadIn: Math.max(0, Math.min(15, num(saved.lineLeadIn, DEFAULT_SETTINGS.lineLeadIn))),
      holdTime: Math.max(0, Math.min(8, num(saved.holdTime, DEFAULT_SETTINGS.holdTime))),
      fadeEnabled: saved.fadeEnabled !== false,
      fadeIn: Math.max(0, Math.min(4000, num(saved.fadeIn, DEFAULT_SETTINGS.fadeIn))),
      fadeOut: Math.max(0, Math.min(4000, num(saved.fadeOut, DEFAULT_SETTINGS.fadeOut))),
      midiView:
        saved.midiView === 'pianoRoll' || saved.midiView === 'off'
          ? saved.midiView
          : saved.midiView === 'channels' || saved.showMidiVisualizer === true
            ? 'pianoRoll'
            : DEFAULT_SETTINGS.midiView,
      showNoteHighway: saved.showNoteHighway !== false,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // The settings still apply to this session.
  }
}

/** The parts of a Style that the preferences control. */
export function settingsToStyle(settings: AppSettings): Partial<Style> {
  return {
    fontFamily: settings.defaultFont,
    bgColor: settings.bgColor,
    lineLeadIn: settings.lineLeadIn,
    holdTime: settings.holdTime,
    fadeEnabled: settings.fadeEnabled,
    fadeIn: settings.fadeIn,
    fadeOut: settings.fadeOut,
    midiView: settings.midiView,
    showMidiVisualizer: settings.midiView === 'channels',
    showNoteHighway: settings.showNoteHighway,
  };
}
