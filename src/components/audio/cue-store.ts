/**
 * Preferências dos focus cues (#988): ligado/volume/haptics. Chaves próprias,
 * separadas de `riftbound.music.*` (a música segue como está, desligada pela
 * #848). Leitura tolerante a storage indisponível: a escolha vale na página.
 */

export const CUE_STORAGE_ENABLED = "riftbound.cues.enabled";
export const CUE_STORAGE_VOLUME = "riftbound.cues.volume";
export const CUE_STORAGE_HAPTICS = "riftbound.cues.haptics";
export const CUE_CHANGE_EVENT = "riftbound-cues-change";
export const DEFAULT_CUE_VOLUME = 0.4;

export interface CuePrefs {
  readonly enabled: boolean;
  readonly volume: number;
  readonly haptics: boolean;
}

export function normalizeCueVolume(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === "") return DEFAULT_CUE_VOLUME;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return DEFAULT_CUE_VOLUME;
  const clamped = Math.min(1, Math.max(0, number));
  return Math.round(clamped * 100) / 100;
}

/** Só "false"/"off"/"0" desligam; qualquer outro valor/ausente mantém ligado. */
export function parseCueEnabled(value: string | null | undefined): boolean {
  return !(value === "false" || value === "off" || value === "0");
}

/** Haptics é opt-in: somente "true" liga. */
export function parseCueHaptics(value: string | null | undefined): boolean {
  return value === "true";
}

export function readCueEnabled(): boolean {
  try {
    return parseCueEnabled(window.localStorage.getItem(CUE_STORAGE_ENABLED));
  } catch {
    return true;
  }
}

export function readCueVolume(): number {
  try {
    return normalizeCueVolume(window.localStorage.getItem(CUE_STORAGE_VOLUME));
  } catch {
    return DEFAULT_CUE_VOLUME;
  }
}

export function readCueHaptics(): boolean {
  try {
    return parseCueHaptics(window.localStorage.getItem(CUE_STORAGE_HAPTICS));
  } catch {
    return false;
  }
}

export function readCuePrefs(): CuePrefs {
  return { enabled: readCueEnabled(), volume: readCueVolume(), haptics: readCueHaptics() };
}

function notify(): void {
  window.dispatchEvent(new Event(CUE_CHANGE_EVENT));
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable (private mode); the choice still holds for this page.
  }
  notify();
}

export function writeCueEnabled(enabled: boolean): void {
  write(CUE_STORAGE_ENABLED, enabled ? "true" : "false");
}

export function writeCueVolume(volume: number): void {
  write(CUE_STORAGE_VOLUME, String(normalizeCueVolume(volume)));
}

export function writeCueHaptics(haptics: boolean): void {
  write(CUE_STORAGE_HAPTICS, haptics ? "true" : "false");
}

export function subscribeCuePrefs(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && !event.key.startsWith("riftbound.cues.")) return;
    onChange();
  };
  window.addEventListener(CUE_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CUE_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}
