/**
 * Persistence of the first-match tips (#268). localStorage keeps which tips the
 * player already dismissed, so they do not come back on the next match or after
 * a reload; "Replay tips" clears the key. Storage blocked is not an error: the
 * tips just work for the current screen.
 */

import { TIP_IDS, type TipId } from "./onboarding-tips";

export const SEEN_TIPS_KEY = "riftbound.seenTips";
export const SEEN_TIPS_EVENT = "riftbound-seen-tips-change";

export function parseSeenTips(raw: string | null): TipId[] {
  if (!raw) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const seen = new Set(value.filter((item): item is TipId => TIP_IDS.includes(item as TipId)));
  return TIP_IDS.filter((id) => seen.has(id));
}

export function seenTipsRaw(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(SEEN_TIPS_KEY) ?? "";
  } catch {
    return "";
  }
}

export function readSeenTips(): TipId[] {
  return parseSeenTips(seenTipsRaw());
}

function notify(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new Event(SEEN_TIPS_EVENT));
  } catch {
    // Sem DOM (testes de nó): só o storage importa.
  }
}

function writeSeenTips(tips: readonly TipId[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SEEN_TIPS_KEY, JSON.stringify(tips));
  } catch {
    // Storage blocked: the tip still stays dismissed for this mount.
  }
  notify();
}

export function markTipSeen(id: TipId): TipId[] {
  const seen = new Set(readSeenTips());
  seen.add(id);
  const next = TIP_IDS.filter((tip) => seen.has(tip));
  writeSeenTips(next);
  return next;
}

export function replayTips(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(SEEN_TIPS_KEY);
  } catch {
    // Storage blocked: nothing persisted to clear.
  }
  notify();
}
