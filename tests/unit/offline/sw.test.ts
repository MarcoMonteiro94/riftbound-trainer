import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const ORIGIN = "https://app.test";
const AUTH_ROOT_PATH = "/__auth_shell__";
const SW_SOURCE = readFileSync(path.resolve(__dirname, "../../../public/sw.js"), "utf8");

function normalize(input: unknown): string {
  if (typeof input === "string") return new URL(input, ORIGIN).href;
  if (input !== null && typeof input === "object" && "url" in input) {
    return new URL(String((input as { url: unknown }).url), ORIGIN).href;
  }
  return new URL(String(input), ORIGIN).href;
}

class FakeCache {
  readonly entries = new Map<string, Response>();
  async match(
    input: unknown,
    options: { ignoreSearch?: boolean } = {},
  ): Promise<Response | undefined> {
    const target = new URL(normalize(input));
    for (const [key, response] of this.entries) {
      const candidate = new URL(key);
      const match = options.ignoreSearch
        ? candidate.origin + candidate.pathname === target.origin + target.pathname
        : candidate.href === target.href;
      if (match) return response.clone();
    }
    return undefined;
  }
  async put(input: unknown, response: Response): Promise<void> {
    this.entries.set(normalize(input), response.clone());
  }
  async delete(input: unknown): Promise<boolean> {
    return this.entries.delete(normalize(input));
  }
  async keys(): Promise<string[]> {
    return [...this.entries.keys()];
  }
}

class FakeCaches {
  readonly caches = new Map<string, FakeCache>();
  async open(name: string): Promise<FakeCache> {
    let cache = this.caches.get(name);
    if (!cache) {
      cache = new FakeCache();
      this.caches.set(name, cache);
    }
    return cache;
  }
  async keys(): Promise<string[]> {
    return [...this.caches.keys()];
  }
  async delete(name: string): Promise<boolean> {
    return this.caches.delete(name);
  }
  async match(input: unknown, options?: { ignoreSearch?: boolean }): Promise<Response | undefined> {
    for (const cache of this.caches.values()) {
      const found = await cache.match(input, options);
      if (found) return found;
    }
    return undefined;
  }
  async has(name: string, input: unknown): Promise<boolean> {
    const cache = this.caches.get(name);
    return cache ? (await cache.match(input)) !== undefined : false;
  }
}

type RouteHandler = (
  url: string,
  request: unknown,
  init?: RequestInit,
) => Response | Error | Promise<Response>;

function routeTable(routes: Record<string, RouteHandler>): RouteHandler {
  return (url, request, init) => {
    const pathname = new URL(url).pathname;
    if (routes[pathname]) return routes[pathname]!(url, request, init);
    if (routes["*"]) return routes["*"]!(url, request, init);
    return new Response("not found", { status: 404 });
  };
}

async function loadWorker(routes: Record<string, RouteHandler>) {
  const caches = new FakeCaches();
  const calls: string[] = [];
  const listeners = new Map<string, (event: unknown) => void>();
  const claimed: boolean[] = [];
  const skipped: boolean[] = [];
  const fetchImpl = async (input: unknown, init?: RequestInit) => {
    const url = normalize(input);
    calls.push(url);
    const handler = routeTable(routes);
    const result = await handler(url, input, init);
    if (result instanceof Error) throw result;
    return result.clone();
  };
  const self = {
    location: { origin: ORIGIN },
    registration: { navigationPreload: null },
    clients: {
      claim: async () => {
        claimed.push(true);
      },
    },
    skipWaiting: async () => {
      skipped.push(true);
    },
    addEventListener(type: string, handler: (event: unknown) => void) {
      listeners.set(type, handler);
    },
  };
  const sandbox = {
    self,
    caches,
    fetch: fetchImpl,
    Response,
    Request,
    Headers,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    console,
    Promise,
  };
  vm.runInNewContext(SW_SOURCE, sandbox, { filename: "public/sw.js" });
  const dispatch = (type: string, event: Record<string, unknown>) => {
    const handler = listeners.get(type);
    if (!handler) throw new Error(`no listener for ${type}`);
    handler(event);
    return event;
  };
  const install = async () => {
    const event: Record<string, unknown> = {
      waitUntil(promise: Promise<unknown>) {
        event.promise = promise;
      },
    };
    dispatch("install", event);
    await event.promise;
  };
  const activate = async () => {
    const event: Record<string, unknown> = {
      waitUntil(promise: Promise<unknown>) {
        event.promise = promise;
      },
    };
    dispatch("activate", event);
    await event.promise;
  };
  const fetchEvent = async (request: Record<string, unknown>) => {
    const event: Record<string, unknown> = {
      request: {
        method: "GET",
        destination: "",
        headers: new Headers(),
        mode: "cors",
        ...request,
      },
      responded: false,
      respondWith(promise: Promise<Response>) {
        event.responded = true;
        event.response = promise;
      },
    };
    dispatch("fetch", event);
    if (!event.responded) return { handled: false as const };
    return { handled: true as const, response: await (event.response as Promise<Response>) };
  };
  const message = async (data: unknown) => {
    const replies: unknown[] = [];
    const port = { postMessage: (reply: unknown) => replies.push(reply) };
    const event: Record<string, unknown> = {
      data,
      ports: [port],
      waitUntil(promise: Promise<unknown>) {
        event.promise = promise;
      },
    };
    dispatch("message", event);
    if (event.promise) await event.promise;
    return replies[0];
  };
  return { self, caches, calls, install, activate, fetchEvent, message, claimed, skipped };
}

function appRoutes(overrides: Record<string, RouteHandler> = {}): Record<string, RouteHandler> {
  return {
    "/": () =>
      new Response(
        '<html><script src="/_next/static/chunks/play.js"></script><link rel="stylesheet" href="/_next/static/css/app.css"></html>',
        { status: 200, headers: { "Content-Type": "text/html" } },
      ),
    "/login": () =>
      new Response("<html>login shell</html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      }),
    "/play": () =>
      new Response(
        '<html><script src="/_next/static/chunks/play.js"></script><link rel="stylesheet" href="/_next/static/css/app.css"></html>',
        {
          status: 200,
          headers: { "Content-Type": "text/html" },
        },
      ),
    "/offline": () =>
      new Response("<html>Offline fallback page</html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      }),
    "/_next/static/chunks/play.js": () =>
      new Response("console.log('play')", {
        status: 200,
        headers: { "Content-Type": "application/javascript" },
      }),
    "/_next/static/css/app.css": () =>
      new Response("@font-face{src:url(/_next/static/media/font.woff2)}", {
        status: 200,
        headers: { "Content-Type": "text/css" },
      }),
    "/_next/static/media/font.woff2": () =>
      new Response("font-bytes", { status: 200, headers: { "Content-Type": "font/woff2" } }),
    "/manifest.webmanifest": () =>
      new Response("{}", { status: 200, headers: { "Content-Type": "application/manifest+json" } }),
    "/api/offline/assets": () =>
      new Response(JSON.stringify(["/_next/static/chunks/turbopack-worker-x.js"]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    "/_next/static/chunks/turbopack-worker-x.js": () =>
      new Response("self.onmessage=()=>{}", {
        status: 200,
        headers: { "Content-Type": "application/javascript" },
      }),
    "*": () =>
      new Response("<html>shell route</html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      }),
    ...overrides,
  };
}

describe("service worker (#997)", () => {
  it("exposes versioned caches and a read-only API allowlist without online/ws routes", async () => {
    const worker = await loadWorker(appRoutes());
    const helpers = worker.self as unknown as {
      __riftboundOffline: {
        VERSION: string;
        CACHE_NAMES: Record<string, string>;
        SHELL_ROUTES: string[];
        API_ALLOWLIST: string[];
        isCacheableApi: (url: URL) => boolean;
      };
    };
    const info = helpers.__riftboundOffline;
    expect(info.VERSION).toBe("v3");
    expect(info.CACHE_NAMES.shell).toBe("riftbound-shell-v3");
    expect(info.CACHE_NAMES.api).toBe("riftbound-api-v3");
    expect(info.SHELL_ROUTES).toEqual(
      expect.arrayContaining(["/play", "/practice", "/cards", "/decks/new", "/offline"]),
    );
    expect(info.API_ALLOWLIST).not.toContain("/online");
    expect(info.isCacheableApi(new URL("https://app.test/ws"))).toBe(false);
    expect(info.isCacheableApi(new URL("https://app.test/api/cards"))).toBe(true);
    expect(info.isCacheableApi(new URL("https://app.test/api/other"))).toBe(false);
  });

  it("precaches only public shell routes, static chunks, CSS media and icons on install", async () => {
    const worker = await loadWorker(appRoutes());
    await worker.install();
    // #1307: "/" is protected now; only /login is public shell.
    expect(await worker.caches.has("riftbound-shell-v3", `${ORIGIN}/`)).toBe(false);
    expect(await worker.caches.has("riftbound-shell-v3", `${ORIGIN}/login`)).toBe(true);
    expect(await worker.caches.has("riftbound-shell-v3", `${ORIGIN}/play`)).toBe(false);
    expect(await worker.caches.has("riftbound-shell-v3", `${ORIGIN}/offline`)).toBe(false);
    expect(await worker.caches.has("riftbound-shell-v3", `${ORIGIN}/manifest.webmanifest`)).toBe(
      true,
    );
    expect(
      await worker.caches.has(
        "riftbound-assets-v3",
        `${ORIGIN}/_next/static/chunks/turbopack-worker-x.js`,
      ),
    ).toBe(true);

    await worker.message({ type: "AUTH_STATE", signedIn: true });
    expect(await worker.caches.has("riftbound-shell-v3", `${ORIGIN}/play`)).toBe(true);
    expect(await worker.caches.has("riftbound-shell-v3", `${ORIGIN}/offline`)).toBe(true);
    expect(await worker.caches.has("riftbound-shell-v3", `${ORIGIN}${AUTH_ROOT_PATH}`)).toBe(true);
    expect(
      await worker.caches.has("riftbound-assets-v3", `${ORIGIN}/_next/static/chunks/play.js`),
    ).toBe(true);
    expect(
      await worker.caches.has("riftbound-assets-v3", `${ORIGIN}/_next/static/media/font.woff2`),
    ).toBe(true);
  });

  it("cleans old versioned caches and claims clients on activate", async () => {
    const worker = await loadWorker(appRoutes());
    await worker.caches.open("riftbound-shell-v0");
    await worker.caches.open("riftbound-assets-v0");
    await worker.activate();
    const keys = await worker.caches.keys();
    expect(keys).not.toContain("riftbound-shell-v0");
    expect(keys).not.toContain("riftbound-assets-v0");
    expect(worker.claimed).toEqual([true]);
  });

  it("serves hashed assets cache-first without hitting the network", async () => {
    const routes = appRoutes();
    const worker = await loadWorker(routes);
    await worker.install();
    await worker.message({ type: "AUTH_STATE", signedIn: true });
    routes["/_next/static/chunks/play.js"] = () => new Error("offline");
    const result = await worker.fetchEvent({
      url: `${ORIGIN}/_next/static/chunks/play.js`,
      mode: "no-cors",
    });
    expect(result.handled).toBe(true);
    if (result.handled) expect(await result.response.text()).toBe("console.log('play')");
  });

  it("uses network-first navigation and falls back to the cached route ignoring the query when signed in", async () => {
    const routes = appRoutes({ "/play": () => new Response("<html>old shell</html>") });
    const worker = await loadWorker(routes);
    await worker.install();
    await worker.message({ type: "AUTH_STATE", signedIn: true });
    routes["/play"] = () => new Response("<html>fresh shell</html>");
    const online = await worker.fetchEvent({ url: `${ORIGIN}/play`, mode: "navigate" });
    expect(online.handled).toBe(true);
    if (online.handled) expect(await online.response.text()).toContain("fresh shell");

    routes["*"] = () => new Error("offline");
    const offline = await worker.fetchEvent({
      url: `${ORIGIN}/practice?seed=7&vs=bot`,
      mode: "navigate",
    });
    expect(offline.handled).toBe(true);
    if (offline.handled) expect(await offline.response.text()).toBe("<html>shell route</html>");
  });

  it("redirects a guest offline away from protected routes and clears them on sign-out", async () => {
    const routes = appRoutes();
    const worker = await loadWorker(routes);
    await worker.install();
    await worker.message({ type: "AUTH_STATE", signedIn: true });
    expect(await worker.caches.has("riftbound-shell-v3", `${ORIGIN}/play`)).toBe(true);

    await worker.message({ type: "AUTH_STATE", signedIn: false });
    expect(await worker.caches.has("riftbound-shell-v3", `${ORIGIN}/play`)).toBe(false);
    routes["/play"] = () => new Error("offline");
    routes["*"] = () => new Error("offline");
    const offline = await worker.fetchEvent({ url: `${ORIGIN}/play?seed=7`, mode: "navigate" });
    expect(offline.handled).toBe(true);
    if (!offline.handled) return;
    expect(offline.response.status).toBe(302);
    expect(offline.response.headers.get("location")).toBe(
      `${ORIGIN}/login?next=${encodeURIComponent("/play?seed=7")}`,
    );
  });

  it("clears the signed-in root HTML and RSC on sign-out and sends a guest offline root to login", async () => {
    const rootRoute: RouteHandler = () =>
      new Response("<html>Workspace Player One player@riftbound.gg shell-account</html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      });
    const routes = appRoutes({ "/": rootRoute });
    const worker = await loadWorker(routes);
    await worker.install();
    await worker.message({ type: "AUTH_STATE", signedIn: true });
    const rsc = await worker.fetchEvent({
      url: `${ORIGIN}/?_rsc=abc`,
      mode: "cors",
      headers: new Headers({ RSC: "1" }),
    });
    expect(rsc.handled).toBe(true);

    await worker.message({ type: "AUTH_STATE", signedIn: false });
    routes["/"] = () => new Error("offline");
    routes["*"] = () => new Error("offline");
    const offline = await worker.fetchEvent({ url: `${ORIGIN}/`, mode: "navigate" });
    expect(offline.handled).toBe(true);
    if (!offline.handled) return;
    expect(offline.response.status).toBe(302);
    expect(offline.response.headers.get("location")).toBe(
      `${ORIGIN}/login?next=${encodeURIComponent("/")}`,
    );

    const shell = await worker.caches.open("riftbound-shell-v3");
    for (const response of shell.entries.values()) {
      const text = await response.clone().text();
      expect(text).not.toContain("player@riftbound.gg");
      expect(text).not.toContain("shell-account");
    }
  });

  it("serves the signed-in root shell offline after a guest install", async () => {
    let sessionActive = false;
    const rootRoute: RouteHandler = () =>
      sessionActive
        ? new Response("<html>Workspace Player One player@riftbound.gg shell-account</html>", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          })
        : new Response("not signed in", { status: 307 });
    const routes = appRoutes({ "/": rootRoute });
    const worker = await loadWorker(routes);
    await worker.install();
    sessionActive = true;
    await worker.message({ type: "AUTH_STATE", signedIn: true });
    routes["/"] = () => new Error("offline");
    routes["*"] = () => new Error("offline");
    const offline = await worker.fetchEvent({ url: `${ORIGIN}/`, mode: "navigate" });
    expect(offline.handled).toBe(true);
    if (!offline.handled) return;
    const html = await offline.response.text();
    expect(html).toContain("Workspace Player One");
    expect(html).not.toContain("not signed in");
  });

  it("serves the cached login shell offline for a guest and never a protected cache", async () => {
    const routes = appRoutes({
      "/api/offline/pack": () =>
        new Response(JSON.stringify({ deckIds: ["secret-deck"], imageUrls: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    });
    const worker = await loadWorker(routes);
    await worker.install();
    await worker.message({ type: "AUTH_STATE", signedIn: true });
    await worker.message({
      type: "CACHE_URLS",
      requestId: 1,
      urls: [`${ORIGIN}/api/offline/pack`],
    });
    expect(worker.caches.caches.has("riftbound-api-v3")).toBe(true);

    await worker.message({ type: "AUTH_STATE", signedIn: false });
    expect(worker.caches.caches.has("riftbound-api-v3")).toBe(false);
    expect(worker.caches.caches.has("riftbound-images-v3")).toBe(false);
    routes["/api/offline/pack"] = () => new Error("offline");
    routes["*"] = () => new Error("offline");
    const pack = await worker.fetchEvent({ url: `${ORIGIN}/api/offline/pack` });
    expect(pack.handled).toBe(true);
    if (pack.handled) {
      expect(pack.response.status).toBe(401);
      expect(await pack.response.text()).not.toContain("secret-deck");
    }
    const login = await worker.fetchEvent({ url: `${ORIGIN}/login`, mode: "navigate" });
    expect(login.handled).toBe(true);
    if (login.handled) expect(await login.response.text()).toContain("login shell");
  });

  it("falls back to the offline page for an uncached navigation while offline", async () => {
    const routes = appRoutes();
    const worker = await loadWorker(routes);
    await worker.install();
    await worker.message({ type: "AUTH_STATE", signedIn: true });
    routes["*"] = () => new Error("offline");
    const result = await worker.fetchEvent({
      url: `${ORIGIN}/decks/some-uncached-id`,
      mode: "navigate",
    });
    expect(result.handled).toBe(true);
    if (result.handled) {
      const html = await result.response.text();
      expect(html).toContain("You're offline");
      expect(html).toContain('data-testid="offline-page"');
    }

    // Guest offline on a protected path redirects to login; if even the login
    // shell is not cached, the neutral notice offers sign-in only (#1307).
    await worker.message({ type: "AUTH_STATE", signedIn: false });
    const guestProtected = await worker.fetchEvent({
      url: `${ORIGIN}/login/unknown`,
      mode: "navigate",
    });
    expect(guestProtected.handled).toBe(true);
    if (guestProtected.handled) {
      expect(guestProtected.response.status).toBe(302);
      expect(guestProtected.response.headers.get("location")).toBe(
        `${ORIGIN}/login?next=${encodeURIComponent("/login/unknown")}`,
      );
    }
    const shellCache = await worker.caches.open("riftbound-shell-v3");
    await shellCache.delete(`${ORIGIN}/login`);
    routes["/login"] = () => new Error("offline");
    const guest = await worker.fetchEvent({ url: `${ORIGIN}/login`, mode: "navigate" });
    expect(guest.handled).toBe(true);
    if (guest.handled) {
      const html = await guest.response.text();
      expect(html).toContain("You're offline");
      expect(html).toContain("Connect to the internet to sign in.");
      expect(html).not.toContain("/play");
      expect(html).not.toContain("shell-account");
    }
  });

  it("precaches the S9 nav routes and /cosmetics for the signed-in shell and serves them offline", async () => {
    const routesToCache = ["/you", "/stats", "/leaderboard", "/cosmetics", "/decks/import"];
    const overrides: Record<string, RouteHandler> = {};
    for (const route of routesToCache) {
      overrides[route] = () =>
        new Response(`<html><aside data-testid="site-sidebar">${route}</aside></html>`, {
          status: 200,
          headers: { "Content-Type": "text/html" },
        });
    }
    const routes = appRoutes(overrides);
    const worker = await loadWorker(routes);
    await worker.install();
    await worker.message({ type: "AUTH_STATE", signedIn: true });
    for (const route of routesToCache) {
      expect(await worker.caches.has("riftbound-shell-v3", `${ORIGIN}${route}`)).toBe(true);
    }
    for (const route of routesToCache) {
      routes[route] = () => new Error("offline");
    }
    routes["*"] = () => new Error("offline");
    for (const route of routesToCache) {
      const result = await worker.fetchEvent({ url: `${ORIGIN}${route}`, mode: "navigate" });
      expect(result.handled).toBe(true);
      if (!result.handled) continue;
      const html = await result.response.text();
      expect(html).toContain(route);
      expect(html).toContain("site-sidebar");
      expect(html).not.toContain("You're offline");
    }
    const withQuery = await worker.fetchEvent({
      url: `${ORIGIN}/you?mode=ranked&period=month`,
      mode: "navigate",
    });
    expect(withQuery.handled).toBe(true);
    if (withQuery.handled) {
      const html = await withQuery.response.text();
      expect(html).toContain("/you");
      expect(html).toContain("site-sidebar");
    }
  });

  it("never serves the cached S9 routes to a guest offline and clears them on sign-out", async () => {
    const routesToCache = ["/you", "/stats", "/leaderboard", "/cosmetics", "/decks/import"];
    const routes = appRoutes();
    const worker = await loadWorker(routes);
    await worker.install();
    routes["*"] = () => new Error("offline");
    for (const route of routesToCache) {
      const guest = await worker.fetchEvent({ url: `${ORIGIN}${route}`, mode: "navigate" });
      expect(guest.handled).toBe(true);
      if (!guest.handled) continue;
      expect(guest.response.status).toBe(302);
      expect(guest.response.headers.get("location")).toBe(
        `${ORIGIN}/login?next=${encodeURIComponent(route)}`,
      );
    }
    routes["*"] = () =>
      new Response("<html>protected shell</html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      });
    await worker.message({ type: "AUTH_STATE", signedIn: true });
    for (const route of routesToCache) {
      expect(await worker.caches.has("riftbound-shell-v3", `${ORIGIN}${route}`)).toBe(true);
    }
    await worker.message({ type: "AUTH_STATE", signedIn: false });
    routes["*"] = () => new Error("offline");
    for (const route of routesToCache) {
      expect(await worker.caches.has("riftbound-shell-v3", `${ORIGIN}${route}`)).toBe(false);
      const guest = await worker.fetchEvent({ url: `${ORIGIN}${route}`, mode: "navigate" });
      expect(guest.handled).toBe(true);
      if (!guest.handled) continue;
      expect(guest.response.status).toBe(302);
      expect(guest.response.headers.get("location")).toBe(
        `${ORIGIN}/login?next=${encodeURIComponent(route)}`,
      );
    }
  });

  it("caches only allowlisted catalog GETs, never mutations or websocket routes", async () => {
    const routes = appRoutes({
      "/api/cards": () =>
        new Response(JSON.stringify({ total: 1, entries: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      "/api/other": () => new Response("other", { status: 200 }),
    });
    const worker = await loadWorker(routes);
    await worker.install();
    await worker.message({ type: "AUTH_STATE", signedIn: true });
    const online = await worker.fetchEvent({ url: `${ORIGIN}/api/cards?offset=0` });
    expect(online.handled).toBe(true);
    routes["/api/cards"] = () => new Error("offline");
    const offline = await worker.fetchEvent({ url: `${ORIGIN}/api/cards?offset=0` });
    expect(offline.handled).toBe(true);
    if (offline.handled) expect(await offline.response.json()).toEqual({ total: 1, entries: [] });

    await worker.message({ type: "AUTH_STATE", signedIn: false });
    const guestOffline = await worker.fetchEvent({ url: `${ORIGIN}/api/cards?offset=0` });
    expect(guestOffline.handled).toBe(true);
    if (guestOffline.handled) {
      expect(guestOffline.response.status).toBe(401);
      expect(await guestOffline.response.json()).toMatchObject({ error: "unauthorized" });
    }

    const post = await worker.fetchEvent({ url: `${ORIGIN}/api/cards`, method: "POST" });
    expect(post.handled).toBe(false);
    const other = await worker.fetchEvent({ url: `${ORIGIN}/api/other` });
    expect(other.handled).toBe(false);
    const ws = await worker.fetchEvent({ url: "https://app.test/ws", mode: "websocket" });
    expect(ws.handled).toBe(false);
  });

  it("never stores a shared replay page, signed in or not (#1471)", async () => {
    const worker = await loadWorker(
      appRoutes({ "/replay/abc?from=p2": () => new Response("<html>replay</html>") }),
    );
    await worker.message({ type: "AUTH_STATE", signedIn: true });
    const online = await worker.fetchEvent({
      url: `${ORIGIN}/replay/abc?from=p2`,
      mode: "navigate",
    });
    expect(online.handled).toBe(true);
    for (const cache of worker.caches.caches.values()) {
      expect([...cache.entries.keys()].filter((key) => key.includes("/replay/"))).toEqual([]);
    }
  });

  it("caches card art and serves /_next/image from the cached art offline", async () => {
    const remote = "https://images.rifthunt.com/cards/large/front/x.webp";
    const routes = appRoutes({
      "/_next/image": () =>
        new Response("art-bytes", { status: 200, headers: { "Content-Type": "image/webp" } }),
    });
    const worker = await loadWorker(routes);
    const reply = (await worker.message({
      type: "CACHE_URLS",
      requestId: 1,
      urls: [remote],
    })) as { cached: number };
    expect(reply.cached).toBe(1);
    const canonical = `${ORIGIN}/_next/image?url=${encodeURIComponent(remote)}&w=744&q=90`;
    expect(await worker.caches.has("riftbound-images-v3", canonical)).toBe(true);

    routes["/_next/image"] = () => new Error("offline");
    const optimizer = `${ORIGIN}/_next/image?url=${encodeURIComponent(remote)}&w=192&q=90`;
    const offline = await worker.fetchEvent({ url: optimizer, destination: "image" });
    expect(offline.handled).toBe(true);
    if (offline.handled) expect(await offline.response.text()).toBe("art-bytes");
  });

  it("caches the authenticated offline pack via CACHE_URLS despite private no-store", async () => {
    const routes = appRoutes({
      "/api/offline/catalog": () =>
        new Response("[]", {
          status: 200,
          headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" },
        }),
      "/api/offline/pack": () =>
        new Response(JSON.stringify({ deckIds: ["deadbeef"], imageUrls: [] }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "private, no-store",
          },
        }),
    });
    const worker = await loadWorker(routes);
    await worker.install();
    await worker.message({ type: "AUTH_STATE", signedIn: true });
    const packUrl = `${ORIGIN}/api/offline/pack?p1=deadbeef`;
    const reply = (await worker.message({
      type: "CACHE_URLS",
      requestId: 7,
      urls: [`${ORIGIN}/api/offline/catalog`, packUrl],
    })) as { cached: number; failed: string[] };
    expect(reply).toEqual({ requestId: 7, cached: 2, failed: [] });
    expect(await worker.caches.has("riftbound-api-v3", packUrl)).toBe(true);

    routes["/api/offline/pack"] = () => new Error("offline");
    const cached = await worker.fetchEvent({ url: packUrl });
    expect(cached.handled).toBe(true);
    if (cached.handled) {
      expect(cached.response.headers.get("cache-control")).toBe("private, no-store");
      expect(await cached.response.json()).toEqual({ deckIds: ["deadbeef"], imageUrls: [] });
    }
  });

  it("answers SKIP_WAITING, CACHE_URLS and CLEAR_OFFLINE_PACK messages", async () => {
    const routes = appRoutes({
      "/api/offline/catalog": () => new Response("[]", { status: 200 }),
      "/_next/image": () =>
        new Response("remote-art", { status: 200, headers: { "Content-Type": "image/webp" } }),
    });
    const worker = await loadWorker(routes);
    await worker.install();
    const cachedReply = (await worker.message({
      type: "CACHE_URLS",
      requestId: 1,
      urls: [
        `${ORIGIN}/api/offline/catalog`,
        "https://images.rifthunt.com/cards/art.webp",
        `${ORIGIN}/api/private`,
      ],
    })) as { requestId: number; cached: number; failed: string[] };
    expect(cachedReply.requestId).toBe(1);
    expect(cachedReply.cached).toBe(2);
    expect(cachedReply.failed).toEqual([`${ORIGIN}/api/private`]);
    expect(await worker.caches.has("riftbound-api-v3", `${ORIGIN}/api/offline/catalog`)).toBe(true);
    expect(
      await worker.caches.has(
        "riftbound-images-v3",
        `${ORIGIN}/_next/image?url=${encodeURIComponent("https://images.rifthunt.com/cards/art.webp")}&w=744&q=90`,
      ),
    ).toBe(true);

    const cleared = (await worker.message({ type: "CLEAR_OFFLINE_PACK", requestId: 2 })) as {
      cleared: boolean;
    };
    expect(cleared.cleared).toBe(true);
    expect(worker.caches.caches.has("riftbound-api-v3")).toBe(false);
    expect(worker.caches.caches.has("riftbound-images-v3")).toBe(false);

    await worker.message({ type: "SKIP_WAITING" });
    expect(worker.skipped).toEqual([true]);
  });
});
