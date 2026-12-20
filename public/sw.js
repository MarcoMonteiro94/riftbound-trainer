/* Riftbound Trainer service worker (#997).
 *
 * Versioned caches:
 * - shell: precached app routes, manifest and icons (plus navigations visited online)
 * - assets: immutable /_next/static hashed files (cache-first)
 * - images: card art (same-origin /_next/image and remote art origins)
 * - api: read-only catalog GET endpoints only (never mutations, never /ws)
 *
 * Navigations are network-first, with a cached route (ignoring the query) and the
 * /offline page as fallbacks. A new version installs as "waiting"; the page asks
 * before reloading so HTML and hashed JS never come from different builds.
 */

const VERSION = "v1";
const SHELL_CACHE = `riftbound-shell-${VERSION}`;
const ASSET_CACHE = `riftbound-assets-${VERSION}`;
const IMAGE_CACHE = `riftbound-images-${VERSION}`;
const API_CACHE = `riftbound-api-${VERSION}`;
const CURRENT_CACHES = [SHELL_CACHE, ASSET_CACHE, IMAGE_CACHE, API_CACHE];

const SHELL_ROUTES = [
  "/",
  "/play",
  "/cards",
  "/decks",
  "/decks/new",
  "/practice",
  "/tutorial",
  "/online",
  "/offline",
];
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

async function precacheShell() {
  const shell = await caches.open(SHELL_CACHE);
  const assets = await caches.open(ASSET_CACHE);
  const seen = new Set();
  for (const route of SHELL_ROUTES) {
    try {
      const response = await fetch(route, { cache: "no-store" });
      if (!response.ok) continue;
      await shell.put(route, response.clone());
      const html = await response.text();
      for (const ref of extractStaticRefs(html)) await cacheStaticUrl(ref, assets, seen);
    } catch {
      // Each route is best-effort: an uncached route can still be fetched later.
    }
  }
  for (const path of SHELL_STATIC) {
    try {
      const response = await fetch(path, { cache: "no-store" });
      if (response.ok) await shell.put(path, response.clone());
    } catch {
      // Ignored: the icon or manifest is requested online when needed.
    }
  }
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

function offlineFallbackHtml() {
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
  try {
    const response = await fetch(request);
    if (response.ok) {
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
      const cached = await shell.match(request);
      if (cached) return cached;
      return new Response("Offline", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    const route = await cachedRouteFor(request, url);
    if (route) return route;
    return new Response(offlineFallbackHtml(), {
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
  const cache = await caches.open(API_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cacheResponse(cache, request, response);
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    return new Response(JSON.stringify({ error: "offline" }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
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
  if (data.type === "CACHE_URLS") {
    event.waitUntil(
      cachePackUrls(Array.isArray(data.urls) ? data.urls : []).then((result) => {
        const port = event.ports?.[0];
        if (port) port.postMessage({ requestId: data.requestId, ...result });
      }),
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
  SHELL_STATIC,
  API_ALLOWLIST,
  isCacheableApi,
  isImageRequest,
  extractStaticRefs,
  extractCssRefs,
};
