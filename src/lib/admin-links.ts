/**
 * Entradas de menu que só o admin recebe (#1362). Ficam no servidor e descem
 * como dado: para os outros, nem o rótulo nem a rota chegam ao navegador.
 */
import "server-only";
import { isAdminEmail } from "./admin";

export interface AdminLink {
  readonly href: string;
  readonly label: string;
}

export const LIVE_MATCHES_PATH = "/admin/personas";

export function adminLinksFor(email: string | null | undefined): readonly AdminLink[] {
  return isAdminEmail(email) ? [{ href: LIVE_MATCHES_PATH, label: "Personas" }] : [];
}
