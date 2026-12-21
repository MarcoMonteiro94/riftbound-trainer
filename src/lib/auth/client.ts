/**
 * Helpers de cliente para sessão expirada (#1169). As APIs protegidas
 * respondem `401 {"error":"unauthorized"}` quando a sessão expira depois do
 * SSR; o fetch client-side não passa pelo proxy, então as telas precisam
 * mandar o usuário ao login preservando path+query num `next` interno seguro.
 */
import { loginRedirectPath, requestPathWithQuery } from "./routes";

export interface PageLocation {
  readonly pathname: string;
  readonly search: string;
}

function currentLocation(override?: PageLocation): PageLocation {
  if (override !== undefined) return override;
  if (typeof window === "undefined") return { pathname: "/", search: "" };
  return { pathname: window.location.pathname, search: window.location.search };
}

/** `/login?next=<path+query atual>` com `next` interno validado. */
export function loginPathForPage(location?: PageLocation): string {
  const current = currentLocation(location);
  return loginRedirectPath(requestPathWithQuery(current.pathname, current.search));
}

/** `401` das APIs de sessão (expiração/revogação), nunca erro transitório. */
export function isUnauthorizedError(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    "status" in error &&
    (error as { status?: unknown }).status === 401
  );
}

/** Substitui a rota atual pelo login para o retry/back não repetir o 401. */
export function redirectToLogin(location?: PageLocation): void {
  if (typeof window === "undefined") return;
  window.location.replace(loginPathForPage(location));
}
