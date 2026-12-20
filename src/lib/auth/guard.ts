/**
 * Guards server-side (#1042): páginas redirecionam para `/login?next=...`;
 * route handlers devolvem 401 JSON sem sessão; server actions falham fechado.
 * O `src/proxy.ts` aplica a política a toda request — estes helpers são a
 * segunda camada (defense in depth) para páginas e APIs.
 */
import "server-only";
import { redirect } from "next/navigation";
import { loginRedirectPath, UNAUTHORIZED_MESSAGE } from "./routes";
import { getSessionUser, type SessionUser } from "./server";

export { UNAUTHORIZED_MESSAGE };

export async function requirePageUser(nextPath = "/"): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect(loginRedirectPath(nextPath));
  return user;
}

export function unauthorizedJson(): Response {
  return Response.json(
    { error: "unauthorized", message: UNAUTHORIZED_MESSAGE },
    { status: 401, headers: { "cache-control": "no-store" } },
  );
}

export type ApiAuthResult =
  | { readonly user: SessionUser; readonly response: null }
  | { readonly user: null; readonly response: Response };

export async function requireApiUser(): Promise<ApiAuthResult> {
  const user = await getSessionUser();
  if (!user) return { user: null, response: unauthorizedJson() };
  return { user, response: null };
}
