/**
 * Acesso beta (#1209): Leaderboard, Stats/You-stats e Ranked ficam restritos
 * às contas já cadastradas antes da divulgação do site. A regra é pura e
 * compartilhada entre o app Next (páginas, APIs, proxy) e o servidor online
 * (WSS + /ranked/me): allowlist explícita `BETA_ALLOWLIST_EMAILS` (vírgula,
 * case-insensitive) e/ou corte por `created_at` em `BETA_ACCESS_CUTOFF`
 * (ISO-8601; contas criadas antes do instante são beta).
 *
 * Sem dados de e-mail hardcoded no repositório. Sem `created_at` válido e fora
 * da allowlist a conta não é beta (fail closed).
 */

export const BETA_ALLOWLIST_ENV = "BETA_ALLOWLIST_EMAILS";
export const BETA_CUTOFF_ENV = "BETA_ACCESS_CUTOFF";

/** Corte padrão (momento do deploy da divulgação); sobrescreva por env no deploy. */
export const DEFAULT_BETA_ACCESS_CUTOFF = "2026-12-22T00:00:00.000Z";

/** Código/mensagem compartilhados pela API HTTP, proxy e servidor online. */
export const BETA_REQUIRED_ERROR = "beta_required";
export const BETA_REQUIRED_MESSAGE = "This feature is coming soon.";

export type BetaEnv = Readonly<Record<string, string | undefined>>;

export interface BetaAccountInput {
  readonly email?: string | null | undefined;
  readonly createdAt?: string | Date | null | undefined;
}

/** Lista de e-mails da allowlist; vazia/inválida nunca libera ninguém. */
export function parseBetaAllowlist(raw: string | undefined): ReadonlySet<string> {
  const entries = (raw ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== "");
  return new Set(entries);
}

/** Instante de corte em ms; env ausente/inválida cai no corte padrão. */
export function parseBetaAccessCutoff(raw: string | undefined): number {
  const trimmed = raw?.trim() ?? "";
  const parsed = trimmed === "" ? Number.NaN : Date.parse(trimmed);
  if (Number.isFinite(parsed)) return parsed;
  return Date.parse(DEFAULT_BETA_ACCESS_CUTOFF);
}

/** A conta tem acesso às features beta? Allowlist primeiro; depois `created_at` < corte. */
export function isBetaAccount(account: BetaAccountInput, env: BetaEnv = process.env): boolean {
  const email = account.email?.trim().toLowerCase();
  if (
    email !== undefined &&
    email !== "" &&
    parseBetaAllowlist(env[BETA_ALLOWLIST_ENV]).has(email)
  ) {
    return true;
  }
  if (account.createdAt === null || account.createdAt === undefined) return false;
  const createdAtMs =
    account.createdAt instanceof Date ? account.createdAt.getTime() : Date.parse(account.createdAt);
  if (!Number.isFinite(createdAtMs)) return false;
  return createdAtMs < parseBetaAccessCutoff(env[BETA_CUTOFF_ENV]);
}
