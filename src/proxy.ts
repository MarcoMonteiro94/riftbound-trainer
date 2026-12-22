/**
 * Política de sessão e refresh do Supabase Auth (#1003/#1042/#1307). O proxy é
 * a primeira camada e nega por padrão: só o allowlist mínimo (login, callback
 * OAuth, health check, service worker, manifest, robots, ícones) passa sem
 * sessão. Valida o cookie de sessão com `getUser`, renova os cookies httpOnly e
 * manda visitantes de páginas para `/login?next=<pathname+query>`; APIs e
 * arquivos devolvem 401 JSON. Só `_next/static` e `_next/image` ficam fora do
 * matcher.
 */
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isBetaAccount, BETA_REQUIRED_ERROR, BETA_REQUIRED_MESSAGE } from "@/lib/beta-access";
import { COSMETICS_ENABLED } from "@/lib/cosmetics";
import { readSupabasePublicConfig } from "@/lib/auth/config";
import { applyCookiePersistence, isSessionOnlyHint, SESSION_ONLY_COOKIE } from "@/lib/auth/cookies";
import { fetchWithTimeout } from "@/lib/auth/fetch";
import {
  isApiPathname,
  isBetaGatedApiPath,
  isFileLikePath,
  isPublicPath,
  loginRedirectPath,
  requestPathWithQuery,
  safeLoginNext,
  UNAUTHORIZED_MESSAGE,
} from "@/lib/auth/routes";

interface PendingCookie {
  readonly name: string;
  readonly value: string;
  readonly options: Parameters<NextResponse["cookies"]["set"]>[2];
}

function cookieSecure(): boolean {
  return process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_E2E !== "1";
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  // #1280: com a área de cosméticos desligada, a rota leva para a home
  // (página existente) antes de qualquer gate de sessão — sem loop de login.
  if (!COSMETICS_ENABLED && (pathname === "/cosmetics" || pathname === "/cosmetics/")) {
    const response = NextResponse.redirect(new URL("/", request.url));
    response.headers.set("cache-control", "no-store");
    return response;
  }
  const hasSessionCookie = request.cookies
    .getAll()
    .some(({ name }) => name.startsWith("sb-") && name.includes("-auth-token"));
  const persistent = !isSessionOnlyHint(request.cookies.get(SESSION_ONLY_COOKIE)?.value);
  const config = hasSessionCookie ? readSupabasePublicConfig() : null;

  let user: { id: string; email: string | null; createdAt: string | null } | null = null;
  const pendingCookies: PendingCookie[] = [];

  if (config !== null) {
    const supabase = createServerClient(config.url, config.anonKey, {
      global: { fetch: fetchWithTimeout() },
      cookieOptions: { httpOnly: true, sameSite: "lax", path: "/", secure: cookieSecure() },
      cookies: {
        getAll() {
          return request.cookies.getAll().map(({ name, value }) => ({ name, value }));
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
          pendingCookies.length = 0;
          for (const { name, value, options } of cookiesToSet) {
            pendingCookies.push({
              name,
              value,
              options: {
                ...applyCookiePersistence(options, persistent),
                httpOnly: true,
                sameSite: "lax",
                path: "/",
                secure: cookieSecure(),
              },
            });
          }
        },
      },
    });
    try {
      const { data } = await supabase.auth.getUser();
      const account = data.user;
      user = account
        ? {
            id: account.id,
            email: account.email ?? null,
            createdAt: typeof account.created_at === "string" ? account.created_at : null,
          }
        : null;
    } catch {
      // Invalid/offline session: treat as guest; server components validate again.
      user = null;
    }
  }

  const withCookies = <T extends NextResponse>(response: T): T => {
    for (const { name, value, options } of pendingCookies)
      response.cookies.set(name, value, options);
    return response;
  };

  const redirectTo = (location: URL): NextResponse => {
    const response = NextResponse.redirect(location);
    response.headers.set("cache-control", "no-store");
    return withCookies(response);
  };

  const unauthorized = (): NextResponse =>
    withCookies(
      NextResponse.json(
        { error: "unauthorized", message: UNAUTHORIZED_MESSAGE },
        { status: 401, headers: { "cache-control": "no-store" } },
      ),
    );

  if (isPublicPath(pathname)) {
    if (pathname === "/login" && user !== null) {
      const rawNext = request.nextUrl.searchParams.get("next");
      const destination = rawNext === null ? "/" : safeLoginNext(rawNext, "/");
      return redirectTo(new URL(destination, request.url));
    }
    return withCookies(NextResponse.next({ request }));
  }

  if (user === null) {
    if (isApiPathname(pathname) || isFileLikePath(pathname)) return unauthorized();
    const nextPath = requestPathWithQuery(pathname, search);
    return redirectTo(new URL(loginRedirectPath(nextPath), request.url));
  }

  if (isApiPathname(pathname) && isBetaGatedApiPath(pathname)) {
    if (!isBetaAccount({ email: user.email, createdAt: user.createdAt }, process.env)) {
      return withCookies(
        NextResponse.json(
          { error: BETA_REQUIRED_ERROR, message: BETA_REQUIRED_MESSAGE },
          { status: 403, headers: { "cache-control": "no-store" } },
        ),
      );
    }
  }
  return withCookies(NextResponse.next({ request }));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
