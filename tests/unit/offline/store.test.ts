import { describe, expect, it } from "vitest";
import {
  createIndexedDbBackend,
  createMemoryBackend,
  OFFLINE_DB_NAME,
  OFFLINE_DB_VERSION,
  OFFLINE_STORES,
  type IdbFactoryLike,
  type OfflineBackend,
} from "@/lib/offline/idb";
import {
  DECK_SNAPSHOT_KEY,
  PACK_META_KEY,
  PREFERENCE_KEYS,
  clearAccountSnapshots,
  clearOfflineData,
  clearPackMeta,
  hydratePreferencesFromIdb,
  isPreferenceKey,
  readAllPreferences,
  readCatalogSnapshot,
  readDeckSnapshot,
  readHistorySnapshot,
  readPackMeta,
  readPreference,
  rememberPreference,
  saveCatalogSnapshot,
  saveDeckSnapshot,
  saveHistorySnapshot,
  savePackMeta,
  savePreference,
} from "@/lib/offline/store";
import type { CatalogCard } from "@/lib/sim/cards/catalog-schema";

const CARD: CatalogCard = {
  name: "Test Unit",
  type: "unit",
  supertype: null,
  domains: ["fury"],
  energyCost: 2,
  powerCount: 0,
  powerCostVerified: true,
  might: 3,
  imageUrl: "https://images.rifthunt.com/cards/large/front/test.webp",
  tags: [],
  rulesText: [],
  printedKeywords: [],
  prints: [
    {
      riftbound_id: "ogn-001-298",
      set: "ogn",
      alternateArt: false,
      overnumbered: false,
      signature: false,
    },
  ],
};

const DECK = {
  id: "annie",
  name: "Annie – Dark Child",
  kind: "starter" as const,
  legendName: "Annie - Dark Child",
  domains: ["fury", "chaos"] as const,
  artUrls: ["https://images.rifthunt.com/a.webp", null],
  mainCount: 40,
  runeCount: 12,
  battlefieldCount: 3,
  unscriptedCount: 0,
  isLegal: true,
  unsupportedCount: 0,
};

function storageDouble(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  } as Storage;
}

/** Minimal in-memory IndexedDB factory implementing only what the adapter uses. */
function fakeIndexedDbFactory(): IdbFactoryLike {
  const databases = new Map<string, Map<string, Map<string, unknown>>>();
  const clone = <T>(value: T): T =>
    value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);

  return {
    open(name: string, version = 1) {
      let stores = databases.get(name);
      if (!stores) {
        stores = new Map();
        databases.set(name, stores);
      }
      const dbStores = stores;
      const request: Record<string, unknown> = {
        result: undefined,
        error: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
        onupgradeneeded: null,
      };
      const db = {
        objectStoreNames: { contains: (store: string) => dbStores.has(store) },
        createObjectStore: (store: string) => {
          if (!dbStores.has(store)) dbStores.set(store, new Map());
          return {};
        },
        transaction: (store: string) => {
          const map = dbStores.get(store);
          if (!map) throw new Error(`store ${store} missing`);
          const tx: Record<string, unknown> = {
            oncomplete: null,
            onerror: null,
            onabort: null,
            error: null,
            objectStore: () => ({
              get: (key: string) => {
                const req: Record<string, unknown> = {
                  result: undefined,
                  error: null,
                  onsuccess: null,
                  onerror: null,
                };
                queueMicrotask(() => {
                  req.result = clone(map.get(key));
                  (req.onsuccess as (() => void) | null)?.();
                  queueMicrotask(() => (tx.oncomplete as (() => void) | null)?.());
                });
                return req;
              },
              put: (value: unknown, key: string) => {
                const req: Record<string, unknown> = {
                  result: undefined,
                  error: null,
                  onsuccess: null,
                  onerror: null,
                };
                queueMicrotask(() => {
                  map.set(key, clone(value));
                  req.result = key;
                  (req.onsuccess as (() => void) | null)?.();
                  queueMicrotask(() => (tx.oncomplete as (() => void) | null)?.());
                });
                return req;
              },
              delete: (key: string) => {
                const req: Record<string, unknown> = {
                  result: undefined,
                  error: null,
                  onsuccess: null,
                  onerror: null,
                };
                queueMicrotask(() => {
                  map.delete(key);
                  (req.onsuccess as (() => void) | null)?.();
                  queueMicrotask(() => (tx.oncomplete as (() => void) | null)?.());
                });
                return req;
              },
              clear: () => {
                const req: Record<string, unknown> = {
                  result: undefined,
                  error: null,
                  onsuccess: null,
                  onerror: null,
                };
                queueMicrotask(() => {
                  map.clear();
                  (req.onsuccess as (() => void) | null)?.();
                  queueMicrotask(() => (tx.oncomplete as (() => void) | null)?.());
                });
                return req;
              },
            }),
          };
          return tx;
        },
        close: () => {},
      };
      queueMicrotask(() => {
        request.result = db;
        if (version > 1 && !dbStores.size) {
          (request.onupgradeneeded as (() => void) | null)?.();
        } else {
          // First open: create every store like a real upgrade handler does.
          if (dbStores.size === 0) {
            const upgrade = request.onupgradeneeded as (() => void) | null;
            if (upgrade) upgrade();
          }
        }
        (request.onsuccess as (() => void) | null)?.();
      });
      return request as unknown as IDBOpenDBRequest;
    },
  };
}

describe("offline IndexedDB backend", () => {
  it("creates all stores and persists through an IndexedDB factory", async () => {
    const backend = createIndexedDbBackend(fakeIndexedDbFactory());
    await backend.put("decks", "one", { name: "Annie" });
    expect(await backend.get("decks", "one")).toEqual({ name: "Annie" });
    await backend.put("preferences", "riftbound.theme", { value: "light" });
    expect(await backend.get("preferences", "riftbound.theme")).toEqual({ value: "light" });
    await backend.delete("preferences", "riftbound.theme");
    expect(await backend.get("preferences", "riftbound.theme")).toBeUndefined();
    await backend.put("history", "x", [1, 2]);
    await backend.clear("history");
    expect(await backend.get("history", "x")).toBeUndefined();
    expect(OFFLINE_DB_NAME).toBe("riftbound-offline");
    expect(OFFLINE_DB_VERSION).toBe(1);
    expect(OFFLINE_STORES).toEqual(
      expect.arrayContaining(["decks", "preferences", "history", "catalog", "meta"]),
    );
  });

  it("falls back to memory when IndexedDB is unavailable", async () => {
    const backend = createMemoryBackend();
    await backend.put("meta", "k", { v: 1 });
    expect(await backend.get("meta", "k")).toEqual({ v: 1 });
  });
});

async function testStore(backend: () => OfflineBackend) {
  describe("offline store records", () => {
    it("round-trips the saved deck snapshot and rejects corrupt data", async () => {
      const db = backend();
      expect(await readDeckSnapshot(db)).toBeNull();
      await saveDeckSnapshot([DECK], db, 1000);
      const snapshot = await readDeckSnapshot(db);
      expect(snapshot).toEqual({ savedAt: 1000, decks: [DECK] });
      await db.put("decks", DECK_SNAPSHOT_KEY, { v: 1, savedAt: 1, decks: [{ id: 3 }] });
      expect(await readDeckSnapshot(db)).toBeNull();
    });

    it("round-trips the card catalog snapshot", async () => {
      const db = backend();
      await saveCatalogSnapshot([CARD], db, 2000);
      const snapshot = await readCatalogSnapshot(db);
      expect(snapshot?.savedAt).toBe(2000);
      expect(snapshot?.cards).toEqual([CARD]);
    });

    it("round-trips recent matches and ignores invalid payloads", async () => {
      const db = backend();
      await saveHistorySnapshot([{ id: "m1", winner: "p1" }], db, 3000);
      expect(await readHistorySnapshot(db)).toEqual([{ id: "m1", winner: "p1" }]);
      await db.put("history", "recentMatches.v1", { v: 1, savedAt: 1, results: "nope" });
      expect(await readHistorySnapshot(db)).toEqual([]);
    });

    it("saves only known preferences, ignores tokens, and hydrates missing keys only", async () => {
      const db = backend();
      expect(PREFERENCE_KEYS).toContain("riftbound.theme");
      expect(isPreferenceKey("riftbound.online.session.ABCD")).toBe(false);
      await savePreference("riftbound.theme", "light", db);
      await savePreference("riftbound.online.session.ABCD", "secret-token", db);
      expect(await readPreference("riftbound.online.session.ABCD", db)).toBeNull();
      expect(await readPreference("riftbound.theme", db)).toBe("light");

      rememberPreference("riftbound.boardTextScale", "140", db);
      rememberPreference("riftbound.online.token", "secret", db);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(await readPreference("riftbound.boardTextScale", db)).toBe("140");
      expect(await readPreference("riftbound.online.token", db)).toBeNull();

      const storage = storageDouble();
      storage.setItem("riftbound.theme", "dark");
      const restored = await hydratePreferencesFromIdb(storage, db);
      expect(restored).toBeGreaterThanOrEqual(1);
      expect(storage.getItem("riftbound.theme")).toBe("dark");
      expect(storage.getItem("riftbound.boardTextScale")).toBe("140");

      rememberPreference("riftbound.boardTextScale", null, db);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(await readPreference("riftbound.boardTextScale", db)).toBeNull();
    });

    it("clears account snapshots while keeping preferences and the catalog (#1180)", async () => {
      const db = backend();
      await saveDeckSnapshot([DECK], db, 1000);
      await saveHistorySnapshot([{ id: "m1", winner: "p1" }], db, 2000);
      await saveCatalogSnapshot([CARD], db, 3000);
      await savePreference("riftbound.theme", "dark", db);

      await clearAccountSnapshots(db);

      expect(await db.get("decks", DECK_SNAPSHOT_KEY)).toBeUndefined();
      expect(await db.get("history", "recentMatches.v1")).toBeUndefined();
      expect(await readDeckSnapshot(db)).toBeNull();
      expect(await readHistorySnapshot(db)).toEqual([]);
      expect((await readCatalogSnapshot(db))?.cards).toEqual([CARD]);
      expect(await readPreference("riftbound.theme", db)).toBe("dark");
    });

    it("round-trips pack metadata and clears the catalog and metadata", async () => {
      const db = backend();
      const meta = {
        v: 1 as const,
        deckIds: ["annie", "garen"],
        cardCount: 1,
        imageCount: 1,
        cachedUrls: 3,
        failedUrls: 0,
        cachedAt: 4000,
        bytes: 1234,
        persisted: true,
      };
      await savePackMeta(meta, db);
      expect(await readPackMeta(db)).toEqual(meta);
      await saveCatalogSnapshot([CARD], db, 5000);
      await clearOfflineData(db);
      expect(await readCatalogSnapshot(db)).toBeNull();
      expect(await readPackMeta(db)).toBeNull();
      await savePackMeta(meta, db);
      await clearPackMeta(db);
      expect(await readPackMeta(db)).toBeNull();
      expect(PACK_META_KEY).toBe("offlinePack.v1");
    });

    it("lists every known preference through readAllPreferences", async () => {
      const db = backend();
      await savePreference("riftbound.theme", "dark", db);
      await savePreference("riftbound.play.equippedDeck", "garen", db);
      const prefs = await readAllPreferences(db);
      expect(prefs).toEqual({
        "riftbound.theme": "dark",
        "riftbound.play.equippedDeck": "garen",
      });
    });
  });
}

testStore(createMemoryBackend);
testStore(() => createIndexedDbBackend(fakeIndexedDbFactory()));
