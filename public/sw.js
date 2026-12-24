/* Riftbound Trainer service worker (#997/#1042/#1121/#1124).
 *
 * Versioned caches:
 * - shell: public app route (/login only, #1307), manifest/icons and
 *   (only after an AUTH_STATE signedIn message) the authenticated app routes plus
 *   a separate internal key for the signed-in root HTML
 * - assets: immutable /_next/static hashed files (cache-first)
 * - images: card art (same-origin /_next/image and remote art origins)
 * - api: read-only catalog GET endpoints only (never mutations, never /ws)
 *
 * Navigations are network-first, with a cached route (ignoring the query) and the
 * /offline page as fallbacks. A protected route is NEVER served offline unless the
 * signed-in marker is set; a guest is redirected to /login?next=<route>. The marker
 * is set/cleared by the page (OfflineProvider) purely to avoid serving cached
 * protected shells; server auth remains the real boundary. `/` renders a different
 * HTML per session, so the guest landing is precached without cookies and the
 * signed-in root is cached under the internal auth key, cleared on sign-out. A new
 * version installs as "waiting"; the page asks before reloading so HTML and hashed
 * JS never come from different builds.
 */

const VERSION = "v3";
const SHELL_CACHE = `riftbound-shell-${VERSION}`;
const ASSET_CACHE = `riftbound-assets-${VERSION}`;
const IMAGE_CACHE = `riftbound-images-${VERSION}`;
const API_CACHE = `riftbound-api-${VERSION}`;
const CURRENT_CACHES = [SHELL_CACHE, ASSET_CACHE, IMAGE_CACHE, API_CACHE];

const PUBLIC_SHELL_ROUTES = ["/login"];
const PROTECTED_SHELL_ROUTES = [
  "/play",
  "/cards",
  "/decks",
  "/decks/new",
  "/decks/import",
  "/practice",
  "/tutorial",
  "/online",
  "/offline",
  "/account",
  "/you",
  "/stats",
  "/leaderboard",
  "/cosmetics",
];
const SHELL_ROUTES = [...PUBLIC_SHELL_ROUTES, ...PROTECTED_SHELL_ROUTES];
const AUTH_MARKER_PATH = "/__auth__";
const AUTH_ROOT_PATH = "/__auth_shell__";
const SHELL_STATIC = [
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];
const API_ALLOWLIST = [
  "/api/cards",
  "/api/cards/details",
  "/api/decks/catalog",
  "/api/offline/catalog",
  "/api/offline/pack",
];

function isCacheableApi(url) {
  return API_ALLOWLIST.includes(url.pathname);
}

function isPublicAppPath(pathname) {
  return pathname === "/login";
}

function isAuthDependentPublicPath(pathname) {
  return pathname === "/";
}

function authMarkerKey() {
  return `${self.location.origin}${AUTH_MARKER_PATH}`;
}

function authRootKey() {
  return `${self.location.origin}${AUTH_ROOT_PATH}`;
}

async function readAuthMarker() {
  try {
    const shell = await caches.open(SHELL_CACHE);
    const response = await shell.match(authMarkerKey());
    if (!response) return false;
    return (await response.text()) === "1";
  } catch {
    return false;
  }
}

async function cacheRoute(shell, assets, route, seen, options = {}) {
  try {
    const init = { cache: "no-store" };
    if (options.credentials) init.credentials = options.credentials;
    const response = await fetch(route, init);
    if (!response.ok || response.redirected) return;
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("text/html")) return;
    if (options.shouldStore && !(await options.shouldStore())) return;
    await shell.put(options.key ?? route, response.clone());
    const html = await response.text();
    for (const ref of extractStaticRefs(html)) await cacheStaticUrl(ref, assets, seen);
  } catch {
    // Each route is best-effort: an uncached route can still be fetched later.
  }
}

let protectedShellPromise = null;
let protectedShellEpoch = -1;
let authEpoch = 0;

async function precacheProtectedShell(epoch) {
  const shell = await caches.open(SHELL_CACHE);
  const assets = await caches.open(ASSET_CACHE);
  const seen = new Set();
  const current = async () => epoch === authEpoch && (await readAuthMarker());
  await cacheRoute(shell, assets, "/", seen, { key: authRootKey(), shouldStore: current });
  for (const route of PROTECTED_SHELL_ROUTES) {
    await cacheRoute(shell, assets, route, seen, { shouldStore: current });
  }
  if (await current()) await precacheOfflineAssets(assets, seen);
}

/** Singleton: AUTH_STATE and CACHE_URLS can request the same protected shell concurrently. */
function ensureProtectedShell(epoch = authEpoch) {
  if (protectedShellPromise === null || protectedShellEpoch !== epoch) {
    protectedShellEpoch = epoch;
    protectedShellPromise = precacheProtectedShell(epoch).finally(() => {
      if (protectedShellEpoch === epoch) {
        protectedShellPromise = null;
        protectedShellEpoch = -1;
      }
    });
  }
  return protectedShellPromise;
}

async function clearProtectedShell() {
  try {
    const requests = await (await caches.open(SHELL_CACHE)).keys();
    const shell = await caches.open(SHELL_CACHE);
    for (const request of requests) {
      const url = new URL(
        typeof request === "string" ? request : request.url,
        self.location.origin,
      );
      if (url.origin !== self.location.origin) continue;
      if (isPublicAppPath(url.pathname)) continue;
      if (SHELL_STATIC.includes(url.pathname)) continue;
      await shell.delete(request);
    }
    // #1307: sign-out closes the offline pack too: cached API responses (catalog,
    // pack, matches) and art disallowed for the next visitor.
    await Promise.all([caches.delete(API_CACHE), caches.delete(IMAGE_CACHE)]);
  } catch {
    // Best effort.
  }
}

async function writeAuthState(signedIn) {
  const wasSignedIn = await readAuthMarker();
  if (!signedIn || !wasSignedIn) authEpoch += 1;
  const epoch = authEpoch;
  try {
    const shell = await caches.open(SHELL_CACHE);
    await shell.put(authMarkerKey(), new Response(signedIn ? "1" : "0"));
  } catch {
    // Storage unavailable: keep the fail-closed default (guest).
  }
  if (signedIn) {
    if (!wasSignedIn) await ensureProtectedShell(epoch);
  } else {
    await clearProtectedShell();
  }
}

function isStaticAsset(url) {
  return url.pathname.startsWith("/_next/static/");
}

function isImageRequest(request, url) {
  if (request.destination === "image") return true;
  if (url.pathname === "/_next/image") return true;
  return url.hostname === "images.rifthunt.com";
}

function extractStaticRefs(text) {
  const refs = new Set();
  for (const match of text.matchAll(/["'(](\/_next\/static\/[^"')\s]+)["')]/g)) {
    refs.add(match[1].replaceAll("&amp;", "&"));
  }
  return [...refs];
}

function extractCssRefs(css) {
  const refs = new Set();
  for (const match of css.matchAll(/url\((['"]?)([^)'"]+)\1\)/g)) {
    const ref = match[2];
    if (ref.startsWith("/_next/static/")) refs.add(ref);
  }
  return [...refs];
}

async function cacheResponse(cache, key, response) {
  if (!response) return;
  if (response.ok || response.type === "opaque") {
    try {
      await cache.put(key, response.clone());
    } catch {
      // Quota or an invalid response: the page still works online.
    }
  }
}

async function cacheStaticUrl(url, assets, seen) {
  if (seen.has(url)) return;
  seen.add(url);
  try {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) return;
    await cacheResponse(assets, url, response);
    if (url.endsWith(".css") || response.headers.get("content-type")?.includes("css")) {
      const text = await response.clone().text();
      for (const ref of extractCssRefs(text)) await cacheStaticUrl(ref, assets, seen);
    }
  } catch {
    // A missing chunk does not fail the install; it is fetched on demand later.
  }
}

async function precacheOfflineAssets(assets, seen) {
  // The endpoint is protected (#1307): guest install gets 401 and skips; the
  // signed-in shell calls again after AUTH_STATE true to get every lazy chunk.
  try {
    const response = await fetch("/api/offline/assets", { cache: "no-store" });
    if (response.ok) {
      const files = await response.json();
      if (Array.isArray(files)) {
        for (const file of files) {
          if (typeof file === "string" && file.startsWith("/_next/static/")) {
            await cacheStaticUrl(file, assets, seen);
          }
        }
      }
    }
  } catch {
    // Best effort: the shell HTML references still cover the first visit.
  }
}

async function precacheShell() {
  const shell = await caches.open(SHELL_CACHE);
  const assets = await caches.open(ASSET_CACHE);
  const seen = new Set();
  // #1307: "/" is protected now; drop any guest root left by older workers.
  try {
    await shell.delete(`${self.location.origin}/`);
  } catch {
    // Best effort.
  }
  for (const route of PUBLIC_SHELL_ROUTES) {
    await cacheRoute(shell, assets, route, seen, { credentials: "omit" });
  }
  if (await readAuthMarker()) await ensureProtectedShell();
  for (const path of SHELL_STATIC) {
    try {
      const response = await fetch(path, { cache: "no-store" });
      if (response.ok) await shell.put(path, response.clone());
    } catch {
      // Ignored: the icon or manifest is requested online when needed.
    }
  }
  await precacheOfflineAssets(assets, seen);
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheShell());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith("riftbound-") && !CURRENT_CACHES.includes(name))
          .map((name) => caches.delete(name)),
      );
      if (self.registration?.navigationPreload) {
        try {
          await self.registration.navigationPreload.disable();
        } catch {
          // Not supported.
        }
      }
      await self.clients.claim();
    })(),
  );
});

function offlineFallbackHtml(signedIn) {
  if (!signedIn) {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0f171c"><title>Offline · Riftbound Trainer</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f171c;color:#e9e5da;font-family:system-ui,sans-serif;padding:24px}main{max-width:32rem;box-sizing:border-box}h1{color:#d6a446;font-size:1.75rem}a{color:#e9c170}</style></head><body><main data-testid="offline-page"><h1>You're offline</h1><p>Connect to the internet to sign in.</p><p><a href="/login">Sign in</a></p></main></body></html>`;
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0f171c"><title>Offline · Riftbound Trainer</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f171c;color:#e9e5da;font-family:system-ui,sans-serif;padding:24px}main{max-width:32rem;box-sizing:border-box}h1{color:#d6a446;font-size:1.75rem}a{color:#e9c170}</style></head><body><main data-testid="offline-page"><h1>You're offline</h1><p>This page isn't saved on this device yet. Open Play to practice against the bot, or reconnect and try again.</p><p><a href="/play">Open Play</a> · <a href="/cards">Card library</a> · <a href="/decks">Decks</a></p></main></body></html>`;
}

async function cachedRouteFor(request, url) {
  const shell = await caches.open(SHELL_CACHE);
  const byPath = await shell.match(`${url.origin}${url.pathname}`);
  // `/practice` is query-driven on the client: always serve the canonical
  // no-query shell offline so hydration is deterministic (#997).
  if (url.pathname === "/practice" && byPath) return byPath;
  const exact = await shell.match(request);
  if (exact) return exact;
  if (byPath) return byPath;
  const anywhere = await caches.match(request, { ignoreSearch: true });
  if (anywhere) return anywhere;
  return null;
}

async function navigationStrategy(request, url) {
  const isRsc = request.headers.get("RSC") === "1" || url.searchParams.has("_rsc");
  const protectedPage = !isPublicAppPath(url.pathname);
  const authDependentPublic = isAuthDependentPublicPath(url.pathname);
  try {
    const response = await fetch(request);
    if (response.redirected) {
      // Guest hit a protected route online: the server sent us to /login. Return
      // the redirect so the browser URL changes instead of caching/rendering it.
      if (!isRsc) return Response.redirect(response.url, 302);
      return response;
    }
    // #1471: a shared replay page is never stored.
    const sharedReplay = url.pathname.startsWith("/replay/");
    const storable = response.ok && !authDependentPublic && !sharedReplay;
    if (storable && (!protectedPage || (await readAuthMarker()))) {
      const shell = await caches.open(SHELL_CACHE);
      if (isRsc) {
        await cacheResponse(shell, request, response);
      } else {
        const key = url.search
          ? `${url.origin}${url.pathname}${url.search}`
          : `${url.origin}${url.pathname}`;
        await cacheResponse(shell, key, response);
      }
    }
    return response;
  } catch {
    const shell = await caches.open(SHELL_CACHE);
    if (isRsc) {
      if (authDependentPublic) {
        return new Response("Offline", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }
      const cached = await shell.match(request);
      if (cached) return cached;
      return new Response("Offline", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    const signedIn = await readAuthMarker();
    if (protectedPage && !signedIn) {
      const next = `${url.pathname}${url.search}`;
      return Response.redirect(`${url.origin}/login?next=${encodeURIComponent(next)}`, 302);
    }
    if (authDependentPublic && signedIn) {
      const cached = await shell.match(authRootKey());
      if (cached) return cached;
    }
    const route = await cachedRouteFor(request, url);
    if (route) return route;
    return new Response(offlineFallbackHtml(signedIn), {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  await cacheResponse(cache, request, response);
  return response;
}

async function networkFirstAllowlisted(request) {
  const signedIn = await readAuthMarker();
  const unauthorized = () =>
    new Response(JSON.stringify({ error: "unauthorized", message: "Sign in to continue." }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  if (!signedIn) {
    // #1307: fail closed without even opening/creating the API cache; a guest
    // offline or with a stale response never gets a cached API payload.
    try {
      return await fetch(request);
    } catch {
      return unauthorized();
    }
  }
  const cache = await caches.open(API_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cacheResponse(cache, request, response);
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    return unauthorized();
  }
}

function remoteImageUrlFor(request, url) {
  if (url.pathname !== "/_next/image") return null;
  const raw = url.searchParams.get("url");
  if (!raw) return null;
  try {
    return new URL(raw, self.location.origin).href;
  } catch {
    return null;
  }
}

function canonicalArtUrl(remote) {
  return `${self.location.origin}/_next/image?url=${encodeURIComponent(remote)}&w=744&q=90`;
}

async function imageStrategy(request, url) {
  const cache = await caches.open(IMAGE_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const remote = remoteImageUrlFor(request, url);
  if (remote) {
    const source = await cache.match(canonicalArtUrl(remote));
    if (source) return source;
  }
  try {
    const response = await fetch(request);
    await cacheResponse(cache, request, response);
    return response;
  } catch {
    return new Response("", { status: 504, statusText: "Offline image" });
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  if (url.pathname === "/ws" || url.pathname.startsWith("/ws/")) return;
  if (url.pathname.startsWith("/api/")) {
    if (isCacheableApi(url)) event.respondWith(networkFirstAllowlisted(request));
    return;
  }
  const isRsc = request.headers.get("RSC") === "1" || url.searchParams.has("_rsc");
  if (request.mode === "navigate" || isRsc) {
    event.respondWith(navigationStrategy(request, url));
    return;
  }
  if (isImageRequest(request, url)) {
    event.respondWith(imageStrategy(request, url));
    return;
  }
  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request, ASSET_CACHE));
    return;
  }
  if (
    url.origin === self.location.origin &&
    (url.pathname === "/manifest.webmanifest" || url.pathname.startsWith("/icons/"))
  ) {
    event.respondWith(cacheFirst(request, SHELL_CACHE));
  }
});

async function cachePackUrls(urls) {
  const shell = await caches.open(SHELL_CACHE);
  const assets = await caches.open(ASSET_CACHE);
  const images = await caches.open(IMAGE_CACHE);
  const api = await caches.open(API_CACHE);
  let cached = 0;
  const failed = [];
  const staticSeen = new Set();
  for (const raw of urls) {
    let url;
    try {
      url = new URL(raw, self.location.origin);
    } catch {
      failed.push(raw);
      continue;
    }
    try {
      if (url.pathname.startsWith("/api/")) {
        if (!isCacheableApi(url)) {
          failed.push(raw);
          continue;
        }
        const response = await fetch(url.href, { cache: "no-store" });
        if (!response.ok) throw new Error(String(response.status));
        await api.put(url.href, response.clone());
        cached += 1;
      } else if (isStaticAsset(url)) {
        await cacheStaticUrl(url.href, assets, staticSeen);
        cached += 1;
      } else if (url.origin !== self.location.origin && url.pathname !== "/_next/image") {
        const artUrl = canonicalArtUrl(url.href);
        const response = await fetch(artUrl, { cache: "no-store" });
        if (!response.ok) throw new Error(String(response.status));
        await images.put(artUrl, response.clone());
        cached += 1;
      } else if (url.origin === self.location.origin && !url.pathname.startsWith("/_next/image")) {
        const response = await fetch(url.href, { cache: "no-store" });
        if (!response.ok) throw new Error(String(response.status));
        await shell.put(`${url.origin}${url.pathname}`, response.clone());
        cached += 1;
      } else {
        continue;
      }
    } catch {
      failed.push(raw);
    }
  }
  return { cached, failed };
}

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "SKIP_WAITING") {
    event.waitUntil(self.skipWaiting());
    return;
  }
  if (data.type === "AUTH_STATE") {
    event.waitUntil(
      writeAuthState(data.signedIn === true).then(() => {
        const port = event.ports?.[0];
        if (port) port.postMessage({ signedIn: data.signedIn === true });
      }),
    );
    return;
  }
  if (data.type === "CACHE_URLS") {
    event.waitUntil(
      (async () => {
        if (await readAuthMarker()) await ensureProtectedShell();
        const result = await cachePackUrls(Array.isArray(data.urls) ? data.urls : []);
        const port = event.ports?.[0];
        if (port) port.postMessage({ requestId: data.requestId, ...result });
      })(),
    );
    return;
  }
  if (data.type === "CLEAR_OFFLINE_PACK") {
    event.waitUntil(
      (async () => {
        await Promise.all([caches.delete(API_CACHE), caches.delete(IMAGE_CACHE)]);
        const port = event.ports?.[0];
        if (port) port.postMessage({ requestId: data.requestId, cleared: true });
      })(),
    );
  }
});

self.__riftboundOffline = {
  VERSION,
  CACHE_NAMES: { shell: SHELL_CACHE, assets: ASSET_CACHE, images: IMAGE_CACHE, api: API_CACHE },
  SHELL_ROUTES,
  PUBLIC_SHELL_ROUTES,
  PROTECTED_SHELL_ROUTES,
  AUTH_MARKER_PATH,
  AUTH_ROOT_PATH,
  SHELL_STATIC,
  API_ALLOWLIST,
  isPublicAppPath,
  isAuthDependentPublicPath,
  isCacheableApi,
  isImageRequest,
  extractStaticRefs,
  extractCssRefs,
};
