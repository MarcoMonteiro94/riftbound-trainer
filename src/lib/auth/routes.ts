/**
 * Política de rotas por sessão (#1042). O allowlist público é mínimo:
 * landing (`/`), login/callback, assets/manifest/service worker e health.
 * Todo o resto (jogo, decks, cartas, online, cosméticos, tutorial, offline,
 * dev e APIs) exige sessão Supabase válida. Funções puras, usadas pelo
 * `src/proxy.ts`, pelos guards server-side e pelos testes.
 */

const PUBLIC_PAGE_EXACT = new Set(["/", "/login", "/health", "/readyz"]);
const PUBLIC_PAGE_PREFIXES = ["/auth/"] as const;
const PUBLIC_METADATA_EXACT = new Set([
  "/manifest.webmanifest",
  "/sw.js",
  "/robots.txt",
  "/sitemap.xml",
  "/favicon.ico",
  "/icon.svg",
  "/opengraph-image",
  "/twitter-image",
  "/apple-icon",
]);
const PUBLIC_METADATA_PREFIXES = ["/icons/"] as const;

const PUBLIC_API_EXACT = new Set(["/api/offline/assets", "/api/health", "/health", "/readyz"]);
const PUBLIC_API_PREFIXES = ["/api/auth/"] as const;

function matchesPrefix(pathname: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => pathname.startsWith(prefix));
}

/** Rotas de página públicas (sem sessão). Qualquer outra página é protegida. */
export function isPublicPagePath(pathname: string): boolean {
  if (PUBLIC_PAGE_EXACT.has(pathname)) return true;
  if (matchesPrefix(pathname, PUBLIC_PAGE_PREFIXES)) return true;
  if (PUBLIC_METADATA_EXACT.has(pathname)) return true;
  if (matchesPrefix(pathname, PUBLIC_METADATA_PREFIXES)) return true;
  return false;
}

export function isApiPathname(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

/** APIs públicas: assets estáticos, health e callbacks de auth. O resto exige sessão. */
export function isPublicApiPath(pathname: string): boolean {
  if (PUBLIC_API_EXACT.has(pathname)) return true;
  if (matchesPrefix(pathname, PUBLIC_API_PREFIXES)) return true;
  return false;
}

export function isProtectedPagePath(pathname: string): boolean {
  return !isPublicPagePath(pathname);
}

export function isProtectedApiPath(pathname: string): boolean {
  return isApiPathname(pathname) && !isPublicApiPath(pathname);
}

/** Rotas de página restritas a contas beta (#1209): Stats, Leaderboard e You. */
const BETA_PAGE_ROUTES = ["/stats", "/leaderboard", "/you"] as const;
/** APIs restritas a contas beta (#1209). */
const BETA_API_ROUTES = ["/api/leaderboard", "/api/stats", "/api/me"] as const;

function matchesRoute(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

export function isBetaGatedPagePath(pathname: string): boolean {
  return BETA_PAGE_ROUTES.some((route) => matchesRoute(pathname, route));
}

export function isBetaGatedApiPath(pathname: string): boolean {
  return BETA_API_ROUTES.some((route) => matchesRoute(pathname, route));
}

export const UNAUTHORIZED_MESSAGE = "Sign in to continue.";

const CONTROL_OR_BACKSLASH = /[\\\u0000-\u001f\u007f]/;

/** Só aceita caminho interno do site (uma única `/`, sem esquema ou controle). */
export function safeInternalPath(raw: unknown, fallback = "/"): string {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim();
  if (value === "" || value.length > 512) return fallback;
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  if (CONTROL_OR_BACKSLASH.test(value)) return fallback;
  if (/^\/[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) return fallback;
  return value;
}

/**
 * Destino do login: só manda de volta para área protegida. Um `next` que
 * apontaria para `/login` ou `/auth/*` cai no fallback (evita loop).
 */
export function safeLoginNext(raw: unknown, fallback = "/"): string {
  const value = safeInternalPath(raw, fallback);
  if (value === "/login" || value.startsWith("/login?") || value.startsWith("/login#")) {
    return fallback;
  }
  if (value === "/auth" || value.startsWith("/auth/")) return fallback;
  return value;
}

/** `/login?next=<pathname + query original>` para um visitante sem sessão. */
export function loginRedirectPath(pathWithQuery: string): string {
  const next = safeInternalPath(pathWithQuery, "/");
  if (
    next === "/login" ||
    next.startsWith("/login?") ||
    next === "/" ||
    next.startsWith("/auth/")
  ) {
    return "/login";
  }
  return `/login?next=${encodeURIComponent(next)}`;
}

/** Query string da request preservada no `next` (só path interno). */
export function requestPathWithQuery(pathname: string, search: string): string {
  const safePath = safeInternalPath(pathname, "/");
  const safeSearch = search.startsWith("?") ? search : search === "" ? "" : `?${search}`;
  return `${safePath}${safeSearch}`;
}
