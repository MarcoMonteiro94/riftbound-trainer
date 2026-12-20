import { rememberPreference } from "@/lib/offline/store";

export const MUSIC_STORAGE_ENABLED = "riftbound.music.enabled";
export const MUSIC_STORAGE_VOLUME = "riftbound.music.volume";
export const MUSIC_CHANGE_EVENT = "riftbound-music-change";
/** #848: a música de fundo fica desligada até escolhermos uma faixa CC0 nova. */
export const MUSIC_ENABLED = false;
export const MUSIC_TRACK_URL = "/audio/theme.ogg";
export const DEFAULT_MUSIC_VOLUME = 0.25;

export interface MusicPrefs {
  readonly enabled: boolean;
  readonly volume: number;
}

export function normalizeMusicVolume(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === "") return DEFAULT_MUSIC_VOLUME;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return DEFAULT_MUSIC_VOLUME;
  const clamped = Math.min(1, Math.max(0, number));
  return Math.round(clamped * 100) / 100;
}

export function parseMusicEnabled(value: string | null | undefined): boolean {
  return !(value === "false" || value === "off" || value === "0");
}

export function readMusicPrefs(): MusicPrefs {
  return { enabled: readMusicEnabled(), volume: readMusicVolume() };
}

export function readMusicEnabled(): boolean {
  try {
    return parseMusicEnabled(window.localStorage.getItem(MUSIC_STORAGE_ENABLED));
  } catch {
    return true;
  }
}

export function readMusicVolume(): number {
  try {
    return normalizeMusicVolume(window.localStorage.getItem(MUSIC_STORAGE_VOLUME));
  } catch {
    return DEFAULT_MUSIC_VOLUME;
  }
}

function notify(): void {
  window.dispatchEvent(new Event(MUSIC_CHANGE_EVENT));
}

export function writeMusicEnabled(enabled: boolean): void {
  const value = enabled ? "true" : "false";
  try {
    window.localStorage.setItem(MUSIC_STORAGE_ENABLED, value);
  } catch {
    // Storage can be unavailable (private mode); the choice still holds for this page.
  }
  rememberPreference(MUSIC_STORAGE_ENABLED, value);
  notify();
}

export function writeMusicVolume(volume: number): void {
  const next = normalizeMusicVolume(volume);
  try {
    window.localStorage.setItem(MUSIC_STORAGE_VOLUME, String(next));
  } catch {
    // Storage can be unavailable (private mode); the choice still holds for this page.
  }
  rememberPreference(MUSIC_STORAGE_VOLUME, String(next));
  notify();
}

export function subscribeMusic(onChange: () => void): () => void {
  window.addEventListener(MUSIC_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(MUSIC_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
