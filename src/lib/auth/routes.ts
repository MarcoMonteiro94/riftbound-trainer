/**
 * Política de rotas por sessão (#1042/#1307). Negar por padrão: o allowlist
 * público é mínimo e só existe para o login, o callback OAuth, o health check
 * e os arquivos que o navegador precisa para instalar/entrar.
 *
 * Público sem sessão: `/login`, `/auth/callback`, `/readyz`, `/version`
 * (só o id da publicação, #1459), `/sw.js`,
 * `/manifest.webmanifest`, `/robots.txt`, `/favicon.ico`, `/icon.svg`,
 * `/apple-icon`, `/icons/*` e `/invite/<token>` (formato exato do token,
 * #1320; `/invite` e subcaminhos continuam fechados). Todo o resto exige
 * sessão Supabase válida:
 * página vai para `/login?next=...`, API e arquivo respondem 401.
 * Funções puras, usadas pelo `src/proxy.ts`, pelos guards server-side e pelos
 * testes.
 */

const PUBLIC_EXACT = new Set([
  "/login",
  "/auth/callback",
  "/readyz",
  "/version",
  "/sw.js",
  "/manifest.webmanifest",
  "/robots.txt",
  "/favicon.ico",
  "/icon.svg",
  "/apple-icon",
]);
const PUBLIC_ICON_PATTERN = /^\/icons\/[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** `/invite/<token>` exato: token base64url de 32 bytes (43 chars), sem barra final. */
const PUBLIC_INVITE_PATTERN = /^\/invite\/[A-Za-z0-9_-]{43}$/;

/** Caminho público sem sessão (lista fechada; qualquer rota nova nasce fechada). */
export function isPublicPath(pathname: string): boolean {
  if (PUBLIC_EXACT.has(pathname)) return true;
  if (PUBLIC_INVITE_PATTERN.test(pathname)) return true;
  // Only flat asset names under /icons: never traversal, encoded dots/slashes or nested paths.
  return PUBLIC_ICON_PATTERN.test(pathname);
}

/** Rotas de página públicas (sem sessão). Qualquer outra página é protegida. */
export function isPublicPagePath(pathname: string): boolean {
  return isPublicPath(pathname);
}

export function isApiPathname(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

/** Nenhuma API é pública: todas exigem sessão (#1307). */
export function isPublicApiPath(pathname: string): boolean {
  void pathname;
  return false;
}

export function isProtectedPagePath(pathname: string): boolean {
  return !isPublicPagePath(pathname);
}

export function isProtectedApiPath(pathname: string): boolean {
  return isApiPathname(pathname);
}

/**
 * Arquivos estáticos e qualquer caminho com extensão são tratados como
 * recurso (401 para visitante, sem redirect). Inclui `/audio/*` e
 * `/cosmetics/*`, que antes escapavam pelo matcher do proxy.
 */
export function isFileLikePath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  if (isApiPathname(lower)) return true;
  if (lower === "/audio" || lower.startsWith("/audio/")) return true;
  if (lower.startsWith("/cosmetics/") && lower.length > "/cosmetics/".length) return true;
  if (lower === "/_next" || lower.startsWith("/_next/")) return true;
  const last = lower.split("/").pop() ?? "";
  return last.includes(".");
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

/**
 * Área do admin (#1362): para quem não é admin estes caminhos respondem como uma
 * rota que não existe.
 */
export function isAdminOnlyPath(pathname: string): boolean {
  return matchesRoute(pathname, "/admin") || matchesRoute(pathname, "/api/admin");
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

function isLoginPath(value: string): boolean {
  return (
    value === "/login" ||
    value === "/login/" ||
    value.startsWith("/login?") ||
    value.startsWith("/login#")
  );
}

function isAuthPath(value: string): boolean {
  return value === "/auth" || value === "/auth/" || value.startsWith("/auth/");
}

/**
 * Destino do login: só manda de volta para área protegida. Um `next` que
 * apontaria para `/login` ou `/auth/*` cai no fallback (evita loop).
 */
export function safeLoginNext(raw: unknown, fallback = "/"): string {
  const value = safeInternalPath(raw, fallback);
  if (isLoginPath(value)) return fallback;
  if (isAuthPath(value)) return fallback;
  return value;
}

/** `/login?next=<pathname + query original>` para um visitante sem sessão. */
export function loginRedirectPath(pathWithQuery: string): string {
  const next = safeInternalPath(pathWithQuery, "/");
  if (isLoginPath(next) || next === "/") return "/login";
  if (isAuthPath(next)) return "/login";
  return `/login?next=${encodeURIComponent(next)}`;
}

/** Query string da request preservada no `next` (só path interno). */
export function requestPathWithQuery(pathname: string, search: string): string {
  const safePath = safeInternalPath(pathname, "/");
  const safeSearch = search.startsWith("?") ? search : search === "" ? "" : `?${search}`;
  return `${safePath}${safeSearch}`;
}
