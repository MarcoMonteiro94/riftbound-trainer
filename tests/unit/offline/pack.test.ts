import { describe, expect, it, vi } from "vitest";
import { createMemoryBackend } from "@/lib/offline/idb";
import {
  OFFLINE_CATALOG_URL,
  buildPackUrls,
  clearOfflinePack,
  deckPackUrl,
  downloadOfflinePack,
  formatBytes,
  formatPackStatus,
  formatStorageEstimate,
} from "@/lib/offline/pack";
import { readCatalogSnapshot, readPackMeta } from "@/lib/offline/store";
import type { CatalogCard } from "@/lib/sim/cards/catalog-schema";

const CARD: CatalogCard = {
  name: "Annie - Dark Child",
  type: "legend",
  supertype: "champion",
  domains: ["fury", "chaos"],
  energyCost: null,
  powerCount: 0,
  powerCostVerified: true,
  might: null,
  imageUrl: "https://images.rifthunt.com/cards/large/front/annie.webp",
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

const PACK = {
  deckIds: ["annie", "garen"],
  imageUrls: [
    "https://images.rifthunt.com/cards/large/front/annie.webp",
    "https://images.rifthunt.com/cards/large/front/garen.webp",
  ],
};

describe("offline pack (#997)", () => {
  it("builds unique absolute URLs for the catalog, deck pack and art", () => {
    expect(deckPackUrl("annie", "garen", ["Card A", "Card A", ""])).toBe(
      "/api/offline/pack?p1=annie&p2=garen&cards=Card+A",
    );
    const urls = buildPackUrls({
      packUrl: "/api/offline/pack?p1=annie",
      imageUrls: [...PACK.imageUrls, PACK.imageUrls[0]!, "not-a-url"],
    });
    expect(urls).toEqual([
      OFFLINE_CATALOG_URL,
      "/api/offline/pack?p1=annie",
      PACK.imageUrls[0],
      PACK.imageUrls[1],
    ]);
  });

  it("downloads the catalog and art, stores snapshots, persists and reports metadata", async () => {
    const backend = createMemoryBackend();
    const cacheUrls = vi.fn(async (urls: readonly string[]) => ({
      cached: urls.length,
      failed: [],
    }));
    const persist = vi.fn(async () => true);
    const fetchJson = vi.fn(async (url: string) => {
      if (url === OFFLINE_CATALOG_URL) return [CARD];
      return PACK;
    });
    const meta = await downloadOfflinePack({
      p1: "annie",
      p2: "garen",
      backend,
      deps: {
        fetchJson,
        cacheUrls,
        persist,
        estimate: async () => ({ usage: 1000, quota: 10_000 }),
        now: () => 1234,
      },
    });
    expect(fetchJson).toHaveBeenCalledWith(OFFLINE_CATALOG_URL);
    expect(fetchJson).toHaveBeenCalledWith(deckPackUrl("annie", "garen"));
    expect(persist).toHaveBeenCalledOnce();
    expect(cacheUrls).toHaveBeenCalledWith([
      OFFLINE_CATALOG_URL,
      deckPackUrl("annie", "garen"),
      ...PACK.imageUrls,
    ]);
    expect(meta).toEqual({
      v: 1,
      deckIds: ["annie", "garen"],
      cardCount: 1,
      imageCount: 2,
      cachedUrls: 4,
      failedUrls: 0,
      cachedAt: 1234,
      bytes: 0,
      persisted: true,
    });
    expect(await readPackMeta(backend)).toEqual(meta);
    expect((await readCatalogSnapshot(backend))?.cards).toEqual([CARD]);
    expect(formatPackStatus(meta)).toBe("Offline pack ready · 1 card · 2 images · 0 B");
  });

  it("keeps working when the art list endpoint fails and counts failed cache URLs", async () => {
    const backend = createMemoryBackend();
    const fetchJson = vi.fn(async (url: string) => {
      if (url === OFFLINE_CATALOG_URL) return [CARD];
      throw new Error("pack endpoint unavailable");
    });
    const meta = await downloadOfflinePack({
      p1: "annie",
      p2: "garen",
      backend,
      deps: {
        fetchJson,
        cacheUrls: async () => ({ cached: 0, failed: [OFFLINE_CATALOG_URL] }),
        persist: async () => false,
        estimate: async () => ({ usage: 500, quota: null }),
        now: () => 99,
      },
    });
    expect(meta.deckIds).toEqual([]);
    expect(meta.imageCount).toBe(0);
    expect(meta.failedUrls).toBe(1);
    expect(meta.bytes).toBe(0);
    expect(meta.persisted).toBe(false);
    expect(meta.cardCount).toBe(1);
  });

  it("clears cached pack URLs, catalog snapshot and pack metadata", async () => {
    const backend = createMemoryBackend();
    const clearCaches = vi.fn(async () => {});
    await downloadOfflinePack({
      p1: "annie",
      p2: "garen",
      backend,
      deps: {
        fetchJson: async (url: string) => (url === OFFLINE_CATALOG_URL ? [CARD] : PACK),
        cacheUrls: async (urls) => ({ cached: urls.length, failed: [] }),
        persist: async () => true,
        estimate: async () => ({ usage: 0, quota: 1 }),
        now: () => 1,
      },
    });
    expect(await readPackMeta(backend)).not.toBeNull();
    await clearOfflinePack({ backend, deps: { clearCaches } });
    expect(clearCaches).toHaveBeenCalledOnce();
    expect(await readPackMeta(backend)).toBeNull();
    expect(await readCatalogSnapshot(backend)).toBeNull();
  });

  it("formats sizes, pack status and storage estimates", () => {
    expect(formatBytes(null)).toBe("—");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(15 * 1024 * 1024)).toBe("15 MB");
    expect(formatStorageEstimate({ usage: null, quota: null })).toBe(
      "Storage estimate unavailable",
    );
    expect(formatStorageEstimate({ usage: 2048, quota: 1024 * 1024 })).toBe(
      "2.0 KB used of 1.0 MB available",
    );
  });
});
