/**
 * Sessão Supabase no servidor (#1003): cliente `@supabase/ssr` com cookies
 * httpOnly e `getUser` validado contra o Auth a cada request. Nunca confia no
 * cookie sem verificar, nunca usa service role e nunca loga token.
 */
import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cache } from "react";
import { readSupabasePublicConfig } from "./config";
import { applyCookiePersistence, SESSION_ONLY_COOKIE, SESSION_ONLY_COOKIE_VALUE } from "./cookies";
import { fetchWithTimeout } from "./fetch";
import { displayNameFromMetadata } from "./user-metadata";

export interface SessionUser {
  readonly id: string;
  readonly email: string | null;
  readonly displayName: string | null;
  /** `auth.users.created_at` validado pelo GoTrue; usado pelo gate beta (#1209). */
  readonly createdAt: string | null;
}

const cookieSecure = () =>
  process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_E2E !== "1";

export interface ServerSupabaseOptions {
  /** `false` grava cookies de sessão (sem `maxAge`/`expires`); padrão persistente. */
  readonly persistent?: boolean | undefined;
}

export async function createServerSupabase(options: ServerSupabaseOptions = {}) {
  const config = readSupabasePublicConfig();
  if (!config) throw new Error("Supabase Auth is not configured");
  const cookieStore = await cookies();
  const secure = cookieSecure();
  const persistent = options.persistent ?? true;
  return createServerClient(config.url, config.anonKey, {
    global: { fetch: fetchWithTimeout() },
    cookieOptions: { httpOnly: true, sameSite: "lax", path: "/", secure },
    // O callback lê `sb_flow_id` para casar o code verifier daquele fluxo PKCE
    // (e remover o cookie do verifier ao trocar o código).
    auth: { experimental: { appendPkceFlowIdToRedirects: true } },
    cookies: {
      getAll() {
        return cookieStore.getAll().map(({ name, value }) => ({ name, value }));
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, {
              ...applyCookiePersistence(options, persistent),
              httpOnly: true,
              sameSite: "lax",
              path: "/",
              secure,
            });
          }
        } catch {
          // Server Components cannot write cookies; the session still validates.
        }
      },
    },
  });
}

/**
 * Grava/remove o marcador de sessão usado pelo proxy: `persistent=false` grava
 * um cookie de sessão sem `maxAge`; `true` apaga o marcador antigo.
 */
export async function markSessionPersistence(persistent: boolean): Promise<void> {
  const cookieStore = await cookies();
  if (persistent) {
    cookieStore.delete(SESSION_ONLY_COOKIE);
    return;
  }
  cookieStore.set(SESSION_ONLY_COOKIE, SESSION_ONLY_COOKIE_VALUE, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: cookieSecure(),
  });
}

/** Usuário autenticado validado no servidor, ou `null` (guest/erro/sem config). */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  if (readSupabasePublicConfig() === null) return null;
  try {
    const supabase = await createServerSupabase();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    const user = data.user;
    const displayName = displayNameFromMetadata(user.user_metadata ?? {});
    const createdAt = typeof user.created_at === "string" ? user.created_at : null;
    return { id: user.id, email: user.email ?? null, displayName, createdAt };
  } catch {
    return null;
  }
});

/** Access token da sessão atual (para o handshake autenticado do WS online). */
export const getSessionAccessToken = cache(async (): Promise<string | null> => {
  if (readSupabasePublicConfig() === null) return null;
  try {
    const supabase = await createServerSupabase();
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.access_token) return null;
    return data.session.access_token;
  } catch {
    return null;
  }
});

/** Dono dos decks desta request: id do usuário logado ou `null` (guest/global). */
export async function getOwnerId(): Promise<string | null> {
  const user = await getSessionUser();
  return user?.id ?? null;
}

/** Remove os cookies de sessão do Supabase (fallback do logout). */
export async function clearSupabaseAuthCookies(): Promise<void> {
  try {
    const cookieStore = await cookies();
    for (const { name } of cookieStore.getAll()) {
      if (name.startsWith("sb-") && name.includes("-auth-token")) cookieStore.delete(name);
    }
    cookieStore.delete(SESSION_ONLY_COOKIE);
  } catch {
    // Outside a request scope (tests): nothing to clear.
  }
}
