/**
 * Offline pack (#997): downloads the card catalog, the art of the two decks
 * and the read-only catalog endpoints into the service worker caches, and
 * keeps the catalog + pack metadata in IndexedDB. The heavy work is injectable
 * so the flow is unit tested without a browser.
 */

import { z } from "zod";
import { catalogSchema } from "@/lib/sim/cards/catalog-schema";
import { defaultOfflineBackend, type OfflineBackend } from "./idb";
import {
  clearOfflineData,
  readPackMeta,
  readStorageEstimate,
  requestPersistentStorage,
  saveCatalogSnapshot,
  savePackMeta,
  type OfflinePackMeta,
  type StorageEstimate,
} from "./store";

export const OFFLINE_CATALOG_URL = "/api/offline/catalog";
export const OFFLINE_DECK_URL = "/api/offline/pack";

const packDeckResponseSchema = z.object({
  deckIds: z.array(z.string()).default([]),
  imageUrls: z.array(z.string()).default([]),
});

export interface PackDeckResponse {
  readonly deckIds: readonly string[];
  readonly imageUrls: readonly string[];
}

export function deckPackUrl(p1: string, p2: string, cards: readonly string[] = []): string {
  const params = new URLSearchParams();
  if (p1 !== "") params.set("p1", p1);
  if (p2 !== "") params.set("p2", p2);
  for (const name of new Set(cards)) {
    if (name.trim() !== "") params.append("cards", name);
  }
  return `${OFFLINE_DECK_URL}?${params.toString()}`;
}

export function buildPackUrls(input: {
  readonly catalogUrl?: string;
  readonly packUrl?: string;
  readonly imageUrls?: readonly string[];
}): string[] {
  const urls = new Set<string>();
  urls.add(input.catalogUrl ?? OFFLINE_CATALOG_URL);
  if (input.packUrl) urls.add(input.packUrl);
  for (const url of input.imageUrls ?? []) {
    if (/^https?:\/\//.test(url)) urls.add(url);
  }
  return [...urls];
}

export interface CacheUrlsResult {
  readonly cached: number;
  readonly failed: readonly string[];
}

export interface PackDeps {
  readonly backend?: OfflineBackend;
  readonly fetchJson?: (url: string) => Promise<unknown>;
  readonly cacheUrls?: (urls: readonly string[]) => Promise<CacheUrlsResult>;
  readonly clearCaches?: () => Promise<void>;
  readonly persist?: () => Promise<boolean>;
  readonly estimate?: () => Promise<StorageEstimate>;
  readonly now?: () => number;
}

function waitFor<T>(
  worker: ServiceWorker | null,
  message: unknown,
  channel: MessageChannel,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Service worker did not answer.")), 60_000);
    channel.port1.onmessage = (event) => {
      clearTimeout(timer);
      resolve(event.data as T);
    };
    try {
      if (!worker) throw new Error("No service worker.");
      worker.postMessage(message, [channel.port2]);
    } catch (error) {
      clearTimeout(timer);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

async function serviceWorkerForMessage(): Promise<ServiceWorker | null> {
  if (typeof navigator === "undefined" || !navigator.serviceWorker) return null;
  try {
    const registration = await navigator.serviceWorker.ready;
    return navigator.serviceWorker.controller ?? registration.active ?? null;
  } catch {
    return null;
  }
}

async function defaultFetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Could not download the offline pack (${response.status}).`);
  return response.json();
}

async function defaultCacheUrls(urls: readonly string[]): Promise<CacheUrlsResult> {
  const worker = await serviceWorkerForMessage();
  if (worker) {
    const channel = new MessageChannel();
    return waitFor<CacheUrlsResult>(
      worker,
      { type: "CACHE_URLS", requestId: Date.now(), urls },
      channel,
    );
  }
  if (typeof caches === "undefined") {
    return { cached: 0, failed: [...urls] };
  }
  let cached = 0;
  const failed: string[] = [];
  for (const raw of urls) {
    try {
      const url = new URL(raw, window.location.origin);
      const cacheName = url.pathname.startsWith("/api/")
        ? "riftbound-api-v3"
        : url.origin !== window.location.origin
          ? "riftbound-images-v3"
          : "riftbound-shell-v3";
      const cache = await caches.open(cacheName);
      const request =
        url.origin !== window.location.origin && url.pathname !== "/_next/image"
          ? new Request(url.href, { mode: "no-cors" })
          : new Request(url.href);
      const response = await fetch(request);
      await cache.put(url.href, response.clone());
      cached += 1;
    } catch {
      failed.push(raw);
    }
  }
  return { cached, failed };
}

async function defaultClearCaches(): Promise<void> {
  const worker = await serviceWorkerForMessage();
  if (worker) {
    const channel = new MessageChannel();
    await waitFor<unknown>(worker, { type: "CLEAR_OFFLINE_PACK", requestId: Date.now() }, channel);
    return;
  }
  if (typeof caches === "undefined") return;
  await Promise.all([caches.delete("riftbound-api-v3"), caches.delete("riftbound-images-v3")]);
}

export interface DownloadOfflinePackOptions {
  readonly p1: string;
  readonly p2: string;
  /** Card names of local drafts (the server cannot see localStorage). */
  readonly cards?: readonly string[];
  readonly backend?: OfflineBackend;
  readonly deps?: PackDeps;
}

export async function downloadOfflinePack({
  p1,
  p2,
  cards: localCards = [],
  backend = defaultOfflineBackend(),
  deps = {},
}: DownloadOfflinePackOptions): Promise<OfflinePackMeta> {
  const fetchJson = deps.fetchJson ?? defaultFetchJson;
  const now = deps.now ?? (() => Date.now());
  const persist = deps.persist ?? requestPersistentStorage;
  const estimate = deps.estimate ?? readStorageEstimate;
  const packUrl = deckPackUrl(p1, p2, localCards);

  const [catalogRaw, deckRaw] = await Promise.all([
    fetchJson(OFFLINE_CATALOG_URL),
    fetchJson(packUrl).catch(() => ({ deckIds: [], imageUrls: [] })),
  ]);
  const catalogCards = catalogSchema.parse(catalogRaw);
  const deck = packDeckResponseSchema.parse(deckRaw);

  await saveCatalogSnapshot(catalogCards, backend, now());
  const persisted = await persist().catch(() => false);
  const before = await estimate().catch(() => ({ usage: null, quota: null }));
  const urls = buildPackUrls({ packUrl, imageUrls: deck.imageUrls });
  const cached = await (deps.cacheUrls ?? defaultCacheUrls)(urls);
  const after = await estimate().catch(() => ({ usage: null, quota: null }));
  const bytes =
    before.usage !== null && after.usage !== null && after.usage >= before.usage
      ? after.usage - before.usage
      : null;
  const meta: OfflinePackMeta = {
    v: 1,
    deckIds: deck.deckIds,
    cardCount: catalogCards.length,
    imageCount: deck.imageUrls.length,
    cachedUrls: cached.cached,
    failedUrls: cached.failed.length,
    cachedAt: now(),
    bytes,
    persisted,
  };
  await savePackMeta(meta, backend);
  return meta;
}

export async function clearOfflinePack({
  backend = defaultOfflineBackend(),
  deps = {},
}: { readonly backend?: OfflineBackend; readonly deps?: PackDeps } = {}): Promise<void> {
  await (deps.clearCaches ?? defaultClearCaches)().catch(() => {});
  await clearOfflineData(backend);
}

export async function offlinePackStatus(backend: OfflineBackend = defaultOfflineBackend()) {
  return readPackMeta(backend);
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

export function formatPackStatus(meta: OfflinePackMeta): string {
  const parts = [
    `${meta.cardCount} ${meta.cardCount === 1 ? "card" : "cards"}`,
    `${meta.imageCount} ${meta.imageCount === 1 ? "image" : "images"}`,
    formatBytes(meta.bytes ?? null),
  ];
  return `Offline pack ready · ${parts.join(" · ")}`;
}

export function formatStorageEstimate(estimate: StorageEstimate): string {
  if (estimate.usage === null || estimate.quota === null) return "Storage estimate unavailable";
  return `${formatBytes(estimate.usage)} used of ${formatBytes(estimate.quota)} available`;
}
