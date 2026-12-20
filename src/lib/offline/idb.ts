/**
 * Tiny IndexedDB adapter for the offline store (#997). No dependency: one
 * object store per data family, out-of-line keys, and a memory fallback so
 * server rendering, jsdom and private modes degrade silently.
 */

export const OFFLINE_DB_NAME = "riftbound-offline";
export const OFFLINE_DB_VERSION = 1;

export const OFFLINE_STORES = ["decks", "preferences", "history", "catalog", "meta"] as const;
export type OfflineStore = (typeof OFFLINE_STORES)[number];

export interface OfflineBackend {
  get(store: OfflineStore, key: string): Promise<unknown>;
  put(store: OfflineStore, key: string, value: unknown): Promise<void>;
  delete(store: OfflineStore, key: string): Promise<void>;
  clear(store: OfflineStore): Promise<void>;
}

export interface IdbFactoryLike {
  open(name: string, version?: number): IDBOpenDBRequest;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

/** IndexedDB backend with a lazily opened shared connection. */
export function createIndexedDbBackend(factory: IdbFactoryLike): OfflineBackend {
  let dbPromise: Promise<IDBDatabase> | null = null;

  const open = (): Promise<IDBDatabase> => {
    if (dbPromise === null) {
      dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const request = factory.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          for (const store of OFFLINE_STORES) {
            if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error("Could not open IndexedDB"));
        request.onblocked = () => reject(new Error("IndexedDB upgrade blocked"));
      }).catch((error: unknown) => {
        dbPromise = null;
        throw error;
      });
    }
    return dbPromise;
  };

  return {
    async get(store, key) {
      const db = await open();
      const tx = db.transaction(store, "readonly");
      const done = transactionDone(tx);
      const result = await requestResult(tx.objectStore(store).get(key));
      await done;
      return result;
    },
    async put(store, key, value) {
      const db = await open();
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).put(value, key);
      await transactionDone(tx);
    },
    async delete(store, key) {
      const db = await open();
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).delete(key);
      await transactionDone(tx);
    },
    async clear(store) {
      const db = await open();
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).clear();
      await transactionDone(tx);
    },
  };
}

/** In-memory backend used by tests and by environments without IndexedDB. */
export function createMemoryBackend(): OfflineBackend {
  const data = new Map<OfflineStore, Map<string, unknown>>(
    OFFLINE_STORES.map((store) => [store, new Map<string, unknown>()]),
  );
  const map = (store: OfflineStore) => data.get(store)!;
  return {
    async get(store, key) {
      const value = map(store).get(key);
      return value === undefined ? undefined : structuredClone(value);
    },
    async put(store, key, value) {
      map(store).set(key, structuredClone(value));
    },
    async delete(store, key) {
      map(store).delete(key);
    },
    async clear(store) {
      map(store).clear();
    },
  };
}

let backend: OfflineBackend | null = null;

/** Browser IndexedDB when present, else an in-memory store for this visit. */
export function defaultOfflineBackend(): OfflineBackend {
  if (backend !== null) return backend;
  if (typeof indexedDB !== "undefined") {
    backend = createIndexedDbBackend(indexedDB as unknown as IdbFactoryLike);
  } else {
    backend = createMemoryBackend();
  }
  return backend;
}
