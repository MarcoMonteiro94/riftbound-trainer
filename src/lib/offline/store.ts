/**
 * Offline data store (#997): IndexedDB snapshots for decks, preferences,
 * recent match history, the card catalog and the offline pack metadata.
 * Every record is validated with Zod on the way out; corrupt or unknown
 * records are ignored instead of crashing the app.
 */

import { z } from "zod";
import { DOMAINS } from "@/lib/sim/engine";
import { catalogSchema, type CatalogCard } from "@/lib/sim/cards/catalog-schema";
import type { PlayDeckView } from "@/app/play/play-decks";
import { defaultOfflineBackend, type OfflineBackend } from "./idb";
import { clearTrainingReplays } from "./replays";

export const DECK_SNAPSHOT_KEY = "savedDecks.v1";
export const CATALOG_SNAPSHOT_KEY = "catalog.v1";
export const HISTORY_SNAPSHOT_KEY = "recentMatches.v1";
export const PACK_META_KEY = "offlinePack.v1";
export const LOCAL_DECKS_KEY = "localDecks.v1";

/** LocalStorage keys mirrored into IndexedDB (never online tokens or credentials). */
export const PREFERENCE_KEYS = [
  "riftbound.theme",
  "riftbound.music.enabled",
  "riftbound.music.volume",
  "riftbound.boardTextScale",
  "riftbound.botLevel",
  "riftbound.skipBotAnimation",
  "riftbound.autoResolveTriggers",
  "riftbound.play.equippedDeck",
  "riftbound.play.mode",
  "riftbound.play.format",
  "riftbound.play.botDeck",
  "riftbound.play.seatDeck",
  "riftbound.play.tutorialDismissed",
  "riftbound.localDecks",
] as const;

const preferenceKeySchema = z.enum(PREFERENCE_KEYS);

const domainSchema = z.enum(DOMAINS);

const tournamentMetaSchema = z.object({
  event: z.string().min(1),
  date: z.string().min(1),
  endDate: z.string().min(1).optional(),
  placement: z.number().int().positive(),
  players: z.number().int().positive(),
  sourceUrl: z.string().min(1),
});

const playDeckViewSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  kind: z.enum(["starter", "tournament", "saved", "local"]),
  legendName: z.string(),
  tournament: tournamentMetaSchema.optional(),
  domains: z.array(domainSchema),
  artUrls: z.array(z.string().nullable()),
  mainCount: z.number().int().nonnegative(),
  runeCount: z.number().int().nonnegative(),
  battlefieldCount: z.number().int().nonnegative(),
  unscriptedCount: z.number().int().nonnegative(),
  unscriptedCards: z
    .array(z.object({ name: z.string(), count: z.number().int().positive() }))
    .optional(),
  isLegal: z.boolean(),
  issues: z.array(z.string()).optional(),
  unsupportedCount: z.number().int().nonnegative(),
  updatedAt: z.number().optional(),
  editHref: z.string().optional(),
});

const deckSnapshotSchema = z.object({
  v: z.literal(1),
  savedAt: z.number().nonnegative(),
  decks: z.array(playDeckViewSchema),
});

export interface DeckSnapshot {
  readonly savedAt: number;
  readonly decks: readonly PlayDeckView[];
}

const catalogSnapshotSchema = z.object({
  v: z.literal(1),
  savedAt: z.number().nonnegative(),
  cards: catalogSchema,
});

const historySnapshotSchema = z.object({
  v: z.literal(1),
  savedAt: z.number().nonnegative(),
  results: z.array(z.record(z.string(), z.unknown())),
});

const packMetaSchema = z.object({
  v: z.literal(1),
  deckIds: z.array(z.string()),
  cardCount: z.number().int().nonnegative(),
  imageCount: z.number().int().nonnegative(),
  cachedUrls: z.number().int().nonnegative(),
  failedUrls: z.number().int().nonnegative(),
  cachedAt: z.number().nonnegative(),
  bytes: z.number().int().nonnegative().nullable().optional(),
  persisted: z.boolean().optional(),
});

export type OfflinePackMeta = z.infer<typeof packMetaSchema>;

export async function saveDeckSnapshot(
  decks: readonly PlayDeckView[],
  backend: OfflineBackend = defaultOfflineBackend(),
  savedAt: number = Date.now(),
): Promise<void> {
  const snapshot = deckSnapshotSchema.parse({ v: 1, savedAt, decks });
  await backend.put("decks", DECK_SNAPSHOT_KEY, snapshot);
}

export async function readDeckSnapshot(
  backend: OfflineBackend = defaultOfflineBackend(),
): Promise<DeckSnapshot | null> {
  try {
    const parsed = deckSnapshotSchema.safeParse(await backend.get("decks", DECK_SNAPSHOT_KEY));
    return parsed.success ? { savedAt: parsed.data.savedAt, decks: parsed.data.decks } : null;
  } catch {
    return null;
  }
}

export async function saveCatalogSnapshot(
  cards: readonly CatalogCard[],
  backend: OfflineBackend = defaultOfflineBackend(),
  savedAt: number = Date.now(),
): Promise<void> {
  const snapshot = catalogSnapshotSchema.parse({ v: 1, savedAt, cards });
  await backend.put("catalog", CATALOG_SNAPSHOT_KEY, snapshot);
}

export async function readCatalogSnapshot(
  backend: OfflineBackend = defaultOfflineBackend(),
): Promise<{ readonly savedAt: number; readonly cards: readonly CatalogCard[] } | null> {
  try {
    const parsed = catalogSnapshotSchema.safeParse(
      await backend.get("catalog", CATALOG_SNAPSHOT_KEY),
    );
    return parsed.success ? { savedAt: parsed.data.savedAt, cards: parsed.data.cards } : null;
  } catch {
    return null;
  }
}

export async function saveHistorySnapshot(
  results: readonly unknown[],
  backend: OfflineBackend = defaultOfflineBackend(),
  savedAt: number = Date.now(),
): Promise<void> {
  const parsed = z
    .array(z.record(z.string(), z.unknown()))
    .safeParse(JSON.parse(JSON.stringify(results)) as unknown);
  if (!parsed.success) return;
  await backend.put("history", HISTORY_SNAPSHOT_KEY, {
    v: 1,
    savedAt,
    results: parsed.data,
  });
}

export async function readHistorySnapshot(
  backend: OfflineBackend = defaultOfflineBackend(),
): Promise<readonly unknown[]> {
  try {
    const parsed = historySnapshotSchema.safeParse(
      await backend.get("history", HISTORY_SNAPSHOT_KEY),
    );
    return parsed.success ? parsed.data.results : [];
  } catch {
    return [];
  }
}

export function isPreferenceKey(key: string): boolean {
  return preferenceKeySchema.safeParse(key).success;
}

export async function savePreference(
  key: string,
  value: string,
  backend: OfflineBackend = defaultOfflineBackend(),
): Promise<void> {
  if (!isPreferenceKey(key)) return;
  await backend.put("preferences", key, {
    v: 1,
    key,
    value,
    updatedAt: Date.now(),
  });
}

export async function readPreference(
  key: string,
  backend: OfflineBackend = defaultOfflineBackend(),
): Promise<string | null> {
  try {
    const raw = await backend.get("preferences", key);
    if (typeof raw !== "object" || raw === null) return null;
    const value = (raw as { value?: unknown }).value;
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
}

export async function readAllPreferences(
  backend: OfflineBackend = defaultOfflineBackend(),
): Promise<Readonly<Record<string, string>>> {
  const entries: [string, string][] = [];
  for (const key of PREFERENCE_KEYS) {
    const value = await readPreference(key, backend);
    if (value !== null) entries.push([key, value]);
  }
  return Object.fromEntries(entries);
}

/** Mirrors one known preference into IndexedDB; unknown keys (e.g. tokens) are ignored. */
export function rememberPreference(
  key: string,
  value: string | null,
  backend: OfflineBackend = defaultOfflineBackend(),
): void {
  if (!isPreferenceKey(key)) return;
  if (value === null) {
    void backend.delete("preferences", key).catch(() => {});
    return;
  }
  void savePreference(key, value, backend).catch(() => {});
}

/** Restores preferences into localStorage only where the key is missing (never overwrites). */
export async function hydratePreferencesFromIdb(
  storage: Storage,
  backend: OfflineBackend = defaultOfflineBackend(),
): Promise<number> {
  const prefs = await readAllPreferences(backend);
  let restored = 0;
  for (const [key, value] of Object.entries(prefs)) {
    try {
      if (storage.getItem(key) !== null) continue;
      storage.setItem(key, value);
      restored += 1;
    } catch {
      // Storage blocked: keep whatever is in IndexedDB for the next visit.
    }
  }
  return restored;
}

export async function savePackMeta(
  meta: OfflinePackMeta,
  backend: OfflineBackend = defaultOfflineBackend(),
): Promise<void> {
  const parsed = packMetaSchema.parse(meta);
  await backend.put("meta", PACK_META_KEY, parsed);
}

export async function readPackMeta(
  backend: OfflineBackend = defaultOfflineBackend(),
): Promise<OfflinePackMeta | null> {
  try {
    const parsed = packMetaSchema.safeParse(await backend.get("meta", PACK_META_KEY));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function clearPackMeta(
  backend: OfflineBackend = defaultOfflineBackend(),
): Promise<void> {
  try {
    await backend.delete("meta", PACK_META_KEY);
  } catch {
    // Nothing stored or storage unavailable.
  }
}

/**
 * Removes the snapshots that mirror server data of the signed-in account on
 * sign-out (#1180): saved decks and recent match history must never be merged
 * into another account's cached shell. Device preferences, local deck drafts,
 * the card catalog and the offline pack stay.
 */
export async function clearAccountSnapshots(
  backend: OfflineBackend = defaultOfflineBackend(),
): Promise<void> {
  await Promise.all([
    backend.delete("decks", DECK_SNAPSHOT_KEY).catch(() => {}),
    backend.delete("history", HISTORY_SNAPSHOT_KEY).catch(() => {}),
    clearTrainingReplays(backend),
  ]);
}

/** Removes the offline pack data (catalog, pack metadata) while keeping preferences/decks. */
export async function clearOfflineData(
  backend: OfflineBackend = defaultOfflineBackend(),
): Promise<void> {
  await Promise.all([
    backend.delete("catalog", CATALOG_SNAPSHOT_KEY).catch(() => {}),
    backend.delete("meta", PACK_META_KEY).catch(() => {}),
  ]);
}

export interface StorageEstimate {
  readonly usage: number | null;
  readonly quota: number | null;
}

export async function readStorageEstimate(): Promise<StorageEstimate> {
  try {
    if (typeof navigator === "undefined" || !navigator.storage?.estimate) {
      return { usage: null, quota: null };
    }
    const estimate = await navigator.storage.estimate();
    return {
      usage: typeof estimate.usage === "number" ? estimate.usage : null,
      quota: typeof estimate.quota === "number" ? estimate.quota : null,
    };
  } catch {
    return { usage: null, quota: null };
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !navigator.storage?.persist) return false;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
