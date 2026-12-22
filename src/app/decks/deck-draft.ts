/**
 * Rascunho local do deck builder (#273): o estado não salvo de cada deck (ou
 * do deck novo, chave `new`) mora em `localStorage`, sem servidor. Salvar
 * limpa o rascunho; abrir o editor com um rascunho diferente do salvo oferece
 * "Restore draft" / "Discard".
 */

import { z } from "zod";
import { deckListSchema, type CardArtMap, type DeckList } from "@/lib/sim/cards";

export interface DeckDraft {
  readonly name: string;
  readonly list: DeckList;
  readonly cardArts?: CardArtMap;
}

/** Um deck novo ainda pode não ter Legend nem Champion; o schema do catálogo exige os dois. */
const draftListSchema = deckListSchema.extend({
  legend: z.string(),
  champion: z.string(),
});

const PREFIX = "riftbound.deck-draft.";
const listeners = new Set<() => void>();

export function draftKey(deckId: string | null): string {
  return `${PREFIX}${deckId ?? "new"}`;
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function notify(): void {
  for (const listener of [...listeners]) listener();
}

/** Notifica mudanças neste separador e noutros (evento `storage`). */
export function subscribeDrafts(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(PREFIX)) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function readDraftRaw(deckId: string | null): string | null {
  const store = storage();
  if (!store) return null;
  try {
    return store.getItem(draftKey(deckId));
  } catch {
    return null;
  }
}

export function parseDraft(raw: string | null): DeckDraft | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as { name?: unknown; list?: unknown; cardArts?: unknown };
    if (typeof record.name !== "string") return null;
    const list = draftListSchema.safeParse(record.list);
    if (!list.success) return null;
    const rawArts = record.cardArts;
    const cardArts =
      typeof rawArts === "object" &&
      rawArts !== null &&
      !Array.isArray(rawArts) &&
      Object.entries(rawArts).every(
        ([key, value]) => typeof key === "string" && typeof value === "string",
      )
        ? (rawArts as Record<string, string>)
        : undefined;
    return { name: record.name, list: list.data, ...(cardArts === undefined ? {} : { cardArts }) };
  } catch {
    return null;
  }
}

export function readDraft(deckId: string | null): DeckDraft | null {
  return parseDraft(readDraftRaw(deckId));
}

export function writeDraft(deckId: string | null, draft: DeckDraft): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(draftKey(deckId), JSON.stringify(draft));
    notify();
  } catch {
    // Quota or private mode: the editor still works, just without a draft.
  }
}

export function clearDraft(deckId: string | null): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(draftKey(deckId));
    notify();
  } catch {
    // Nothing to clear.
  }
}

/** Clears every draft (all saved decks plus `new`), e.g. on account sign out. */
export function clearAllDrafts(): void {
  const store = storage();
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index);
      if (key !== null && key.startsWith(PREFIX)) keys.push(key);
    }
    for (const key of keys) store.removeItem(key);
    if (keys.length > 0) notify();
  } catch {
    // Nothing to clear.
  }
}
