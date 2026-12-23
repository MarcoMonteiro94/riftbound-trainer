import { describe, expect, it, vi } from "vitest";
import { GET } from "@/app/version/route";
import { isTableRoute } from "@/components/shell/nav";
import { navigateTo, setNewVersionLoader } from "@/lib/offline/navigation";
import { holdUpdate, updateHolds } from "@/lib/offline/update-hold";
import {
  claimAutoLoad,
  fetchLiveVersion,
  pageVersion,
  TRIED_VERSION_KEY,
} from "@/lib/offline/version-update";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  } as Storage;
}

describe("version route (#1459)", () => {
  it("returns only the deployment id and is never cached", async () => {
    vi.stubEnv("NEXT_DEPLOYMENT_ID", "dpl_live");
    const response = GET();
    expect(await response.json()).toEqual({ id: "dpl_live" });
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("cdn-cache-control")).toBe("no-store");
    expect(response.headers.get("vercel-cdn-cache-control")).toBe("no-store");
    vi.stubEnv("NEXT_DEPLOYMENT_ID", "");
    expect(await GET().json()).toEqual({ id: null });
    vi.unstubAllEnvs();
  });
});

describe("live version (#1459)", () => {
  it("asks without cookies, cache or the tab's headers", async () => {
    const fetcher = vi.fn(async () => Response.json({ id: "dpl_new" }));
    expect(await fetchLiveVersion(fetcher as typeof fetch)).toBe("dpl_new");
    expect(fetcher).toHaveBeenCalledWith("/version", { cache: "no-store", credentials: "omit" });
  });

  it("says nothing without an id or when the route fails", async () => {
    const answers = [
      async () => Response.json({ id: null }),
      async () => new Response("<html>", { status: 200 }),
      async () => new Response(null, { status: 500 }),
      async () => Promise.reject(new TypeError("offline")),
    ];
    for (const answer of answers) {
      expect(await fetchLiveVersion(answer as typeof fetch)).toBeNull();
    }
  });

  it("reads the page id Next leaves on the global, and nothing when there is none", () => {
    expect(pageVersion()).toBeNull();
    vi.stubGlobal("NEXT_DEPLOYMENT_ID", "dpl_page");
    expect(pageVersion()).toBe("dpl_page");
    vi.unstubAllGlobals();
  });

  it("loads each new version on its own only once", () => {
    const storage = memoryStorage();
    expect(claimAutoLoad("dpl_b", () => storage)).toBe(true);
    expect(storage.getItem(TRIED_VERSION_KEY)).toBe("dpl_b");
    expect(claimAutoLoad("dpl_b", () => storage)).toBe(false);
    expect(claimAutoLoad("dpl_c", () => storage)).toBe(true);
    const blocked = () => {
      throw new Error("blocked");
    };
    expect(claimAutoLoad("dpl_d", blocked)).toBe(false);
  });
});

describe("holds and navigation (#1459)", () => {
  it("counts holds and releases each one once", () => {
    const first = holdUpdate("live");
    const second = holdUpdate("live");
    first();
    first();
    expect(updateHolds()).toEqual({ live: true, table: false, unsaved: false });
    second();
    expect(updateHolds().live).toBe(false);
  });

  it("turns a router push into a document load only when a new version is taken", () => {
    const router = { push: vi.fn(), replace: vi.fn() };
    const assign = vi.fn();
    vi.stubGlobal("window", { location: { assign, replace: vi.fn() } });
    setNewVersionLoader(() => true);
    navigateTo(router, "/decks");
    expect(assign).toHaveBeenCalledWith("/decks");
    expect(router.push).not.toHaveBeenCalled();
    setNewVersionLoader(null);
    navigateTo(router, "/cards");
    expect(router.push).toHaveBeenCalledWith("/cards");
    vi.unstubAllGlobals();
  });
});

describe("table screens (#1459)", () => {
  it("keeps the page notice off the routes that own the viewport", () => {
    for (const path of [
      "/practice",
      "/tutorial",
      "/online/room/ABCD",
      "/online/watch/ABCD",
      "/play/replay/abc",
      "/you/matches/abc/replay",
    ]) {
      expect(isTableRoute(path), path).toBe(true);
    }
    for (const path of ["/play", "/online", "/you/matches/abc", "/decks", "/login"]) {
      expect(isTableRoute(path), path).toBe(false);
    }
  });
});
