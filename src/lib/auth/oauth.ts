/**
 * Helpers server-side do Google OAuth via Supabase Auth (#1024): checagem do
 * provider em `/auth/v1/settings`, URL de callback com `next` seguro e URL de
 * erro para `/login`. Sem client secret: o app só fala com o GoTrue público.
 */
import { resolveSiteOrigin, type SiteOriginInput } from "@/lib/site-origin";
import type { SupabasePublicConfig } from "./config";
import type { OAuthCallbackErrorCode } from "./errors";
import { safeLoginNext } from "./routes";
import type { GoogleOAuthStatus } from "./types";

export const GOOGLE_SETTINGS_TIMEOUT_MS = 3000;

interface SettingsPayload {
  readonly external?: unknown;
}

/**
 * `GET /auth/v1/settings` diz se o provider Google está habilitado no projeto
 * Supabase. Qualquer falha vira `unavailable` (o app nunca chuta que está
 * ativo); um `google: false` explícito vira `disabled`.
 */
export async function googleProviderStatus(
  config: SupabasePublicConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<GoogleOAuthStatus> {
  try {
    const response = await fetchImpl(`${config.url}/auth/v1/settings`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        apikey: config.anonKey,
        Authorization: `Bearer ${config.anonKey}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(GOOGLE_SETTINGS_TIMEOUT_MS),
    });
    if (!response.ok) return "unavailable";
    const body = (await response.json()) as SettingsPayload | null;
    const external = body?.external;
    if (typeof external !== "object" || external === null) return "unavailable";
    const google = (external as { google?: unknown }).google;
    if (google === true) return "enabled";
    if (google === false) return "disabled";
    return "unavailable";
  } catch {
    return "unavailable";
  }
}

/** `<origem>/auth/callback?next=<caminho interno seguro>` para `redirectTo`. */
export function googleCallbackUrl(origin: string | URL, next: unknown): string {
  const url = new URL("/auth/callback", origin);
  url.searchParams.set("next", safeLoginNext(next, "/"));
  return url.toString();
}

/** `/login?authError=<código>&next=<caminho seguro>` sem ecoar erro cru do provider. */
export function oauthLoginErrorUrl(
  base: string | URL,
  code: OAuthCallbackErrorCode,
  next: unknown,
): URL {
  const url = new URL("/login", base);
  url.searchParams.set("authError", code);
  const safe = safeLoginNext(next, "/");
  if (safe !== "/") url.searchParams.set("next", safe);
  return url;
}

/** Origem pública para redirects de Auth (SITE_URL ou headers do request). */
export function authRequestOrigin(input: SiteOriginInput): string {
  return resolveSiteOrigin(input).origin;
}
