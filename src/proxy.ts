/**
 * Refresh de sessão do Supabase Auth (#1003). Só toca em requests com cookie
 * de sessão; renova o token e reescreve os cookies httpOnly na resposta. A
 * validação continua sendo refeita no servidor com `getUser` (nunca confiamos
 * no cookie sem verificar).
 */
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { readSupabasePublicConfig } from "@/lib/auth/config";
import { fetchWithTimeout } from "@/lib/auth/fetch";

export async function proxy(request: NextRequest) {
  const hasSessionCookie = request.cookies
    .getAll()
    .some(({ name }) => name.startsWith("sb-") && name.includes("-auth-token"));
  const config = hasSessionCookie ? readSupabasePublicConfig() : null;
  if (config === null) return NextResponse.next();

  let response = NextResponse.next({ request });
  const secure = process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_E2E !== "1";
  const supabase = createServerClient(config.url, config.anonKey, {
    global: { fetch: fetchWithTimeout() },
    cookieOptions: { httpOnly: true, sameSite: "lax", path: "/", secure },
    cookies: {
      getAll() {
        return request.cookies.getAll().map(({ name, value }) => ({ name, value }));
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, {
            ...options,
            httpOnly: true,
            sameSite: "lax",
            path: "/",
            secure,
          });
        }
      },
    },
  });
  try {
    await supabase.auth.getUser();
  } catch {
    // Invalid/offline session: the server components reject the cookie anyway.
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:png|jpg|jpeg|svg|gif|webp|ico|ogg|mp3|woff2?)$).*)",
  ],
};
