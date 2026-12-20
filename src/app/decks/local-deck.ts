"use client";

/**
 * Local deck drafts when the database is not available: stored in
 * localStorage on this browser, reopened at /decks/local/<id>, and playable in
 * practice when the list is legal.
 */

import { useEffect, useState } from "react";
import { deckListSchema, type CardArtMap, type DeckList } from "@/lib/sim/cards";
import { rememberPreference } from "@/lib/offline/store";

export const LOCAL_DECKS_STORAGE_KEY = "riftbound.localDecks";
export const LOCAL_DECKS_CHANGE_EVENT = "riftbound-local-decks-change";

export interface LocalDeckRecord {
  readonly id: string;
  readonly name: string;
  readonly list: DeckList;
  /** Alt art do deck (#1019): nome da carta → riftbound_id oficial. */
  readonly cardArts?: CardArtMap;
  readonly updatedAt: number;
  readonly isLegal?: boolean;
}

const LOCAL_ID_PREFIX = "local-";

export function isLocalDeckId(id: string): boolean {
  return id.startsWith(LOCAL_ID_PREFIX);
}

export function newLocalDeckId(): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${LOCAL_ID_PREFIX}${Date.now().toString(36)}-${random}`;
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function parseRecord(value: unknown): LocalDeckRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.id !== "string" || !isLocalDeckId(candidate.id)) return null;
  if (typeof candidate.name !== "string") return null;
  const parsed = deckListSchema.safeParse(candidate.list);
  if (!parsed.success) return null;
  const rawArts = candidate.cardArts;
  const cardArts =
    typeof rawArts === "object" &&
    rawArts !== null &&
    !Array.isArray(rawArts) &&
    Object.values(rawArts).every((value) => typeof value === "string")
      ? (rawArts as Record<string, string>)
      : undefined;
  return {
    id: candidate.id,
    name: candidate.name,
    list: parsed.data,
    ...(cardArts === undefined ? {} : { cardArts }),
    updatedAt: typeof candidate.updatedAt === "number" ? candidate.updatedAt : 0,
    ...(typeof candidate.isLegal === "boolean" ? { isLegal: candidate.isLegal } : {}),
  };
}

export function readLocalDecks(store: Storage | null = storage()): LocalDeckRecord[] {
  if (!store) return [];
  try {
    const parsed: unknown = JSON.parse(store.getItem(LOCAL_DECKS_STORAGE_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(parseRecord)
      .filter((record): record is LocalDeckRecord => record !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export function readLocalDeck(
  id: string,
  store: Storage | null = storage(),
): LocalDeckRecord | null {
  return readLocalDecks(store).find((deck) => deck.id === id) ?? null;
}

function writeAll(decks: readonly LocalDeckRecord[], store: Storage | null): void {
  const encoded = JSON.stringify(decks);
  try {
    store?.setItem(LOCAL_DECKS_STORAGE_KEY, encoded);
  } catch {
    // Storage can be unavailable (private mode, quota): the draft stays in memory for this visit.
  }
  rememberPreference(LOCAL_DECKS_STORAGE_KEY, encoded);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(LOCAL_DECKS_CHANGE_EVENT));
  }
}

export function writeLocalDeck(
  input: Omit<LocalDeckRecord, "id" | "updatedAt"> & { readonly id?: string },
  store: Storage | null = storage(),
): LocalDeckRecord {
  const record: LocalDeckRecord = {
    ...input,
    id: input.id && isLocalDeckId(input.id) ? input.id : newLocalDeckId(),
    updatedAt: Date.now(),
  };
  const existing = readLocalDecks(store).filter((deck) => deck.id !== record.id);
  writeAll([record, ...existing], store);
  return record;
}

export function deleteLocalDeck(id: string, store: Storage | null = storage()): void {
  writeAll(
    readLocalDecks(store).filter((deck) => deck.id !== id),
    store,
  );
}

/** Local drafts, or null until the browser storage has been read. */
export function useLocalDecks(): LocalDeckRecord[] | null {
  const [decks, setDecks] = useState<LocalDeckRecord[] | null>(null);
  useEffect(() => {
    const update = () => setDecks(readLocalDecks());
    update();
    window.addEventListener(LOCAL_DECKS_CHANGE_EVENT, update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener(LOCAL_DECKS_CHANGE_EVENT, update);
      window.removeEventListener("storage", update);
    };
  }, []);
  return decks;
}
