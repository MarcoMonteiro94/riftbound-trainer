import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { completeOAuthLogin } from "@/lib/auth/callback-effects";
import { readSupabasePublicConfig } from "@/lib/auth/config";
import { isSessionOnlyHint, SESSION_ONLY_COOKIE } from "@/lib/auth/cookies";
import { classifyOAuthCallbackError, type OAuthCallbackErrorCode } from "@/lib/auth/errors";
import { authRequestOrigin, oauthLoginErrorUrl } from "@/lib/auth/oauth";
import { safeLoginNext } from "@/lib/auth/routes";
import { createServerSupabase } from "@/lib/auth/server";

/** `sb_flow_id` aceito pelo auth-js (PKCE por fluxo); qualquer outra coisa falha fechado. */
const FLOW_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

function noStoreRedirect(target: URL): NextResponse {
  const response = NextResponse.redirect(target);
  response.headers.set("cache-control", "no-store");
  return response;
}

function requestOrigin(request: NextRequest): string {
  return authRequestOrigin({
    configured: process.env.SITE_URL ?? process.env.NEXT_PUBLIC_SITE_URL,
    host:
      request.headers.get("x-forwarded-host") ??
      request.headers.get("host") ??
      request.nextUrl.host,
    proto: request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol.replace(/:$/, ""),
    port: process.env.PORT,
  });
}

/**
 * Callback GET do OAuth PKCE (#1024): troca o `code` pela sessão Supabase
 * (`exchangeCodeForSession` grava os cookies httpOnly), revalida o layout e
 * redireciona só para um `next` interno seguro. Erros (provider desabilitado,
 * cancelado, código ausente/expirado) viram `/login?authError=<codigo>` sem
 * ecoar texto cru do provider.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const params = request.nextUrl.searchParams;
  const next = safeLoginNext(params.get("next"), "/");
  const code = params.get("code") ?? "";
  const flowIdRaw = params.get("sb_flow_id");
  const origin = requestOrigin(request);

  const callbackError = classifyOAuthCallbackError({
    code,
    error: params.get("error"),
    errorCode: params.get("error_code"),
    errorDescription: params.get("error_description"),
  });
  if (callbackError !== null) {
    return noStoreRedirect(oauthLoginErrorUrl(origin, callbackError, next));
  }
  if (flowIdRaw !== null && !FLOW_ID_PATTERN.test(flowIdRaw)) {
    return noStoreRedirect(oauthLoginErrorUrl(origin, "failed", next));
  }
  if (readSupabasePublicConfig() === null) {
    return noStoreRedirect(oauthLoginErrorUrl(origin, "accounts_unavailable", next));
  }

  let exchangeError: OAuthCallbackErrorCode | null = null;
  let exchangedUser: {
    readonly id: string;
    readonly email?: string | null;
    readonly user_metadata?: unknown;
  } | null = null;
  const persistent = !isSessionOnlyHint(request.cookies.get(SESSION_ONLY_COOKIE)?.value);
  try {
    const supabase = await createServerSupabase({ persistent });
    const { data, error } = await supabase.auth.exchangeCodeForSession(
      code,
      flowIdRaw === null ? undefined : { flowId: flowIdRaw },
    );
    if (error || !data.session) {
      exchangeError =
        classifyOAuthCallbackError({ error: error?.message, errorCode: error?.code }) ?? "failed";
    } else {
      exchangedUser = data.user ?? data.session.user ?? null;
    }
  } catch {
    exchangeError = "failed";
  }
  if (exchangeError !== null) {
    return noStoreRedirect(oauthLoginErrorUrl(origin, exchangeError, next));
  }
  if (exchangedUser !== null) {
    await completeOAuthLogin(exchangedUser);
  }

  revalidatePath("/", "layout");
  return noStoreRedirect(new URL(next, origin));
}
