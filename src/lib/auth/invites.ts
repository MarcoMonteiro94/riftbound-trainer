/**
 * Regras puras dos convites por link (#1320): formato do token, validade,
 * situação, apelido e e-mail. Sem React, banco, relógio implícito ou segredos.
 */

export const INVITE_TOKEN_BYTES = 32;
/** base64url de 32 bytes, sem padding: 43 caracteres. */
export const INVITE_TOKEN_LENGTH = 43;
export const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
/** Caminho público exato `/invite/<token>`; `/invite` e subcaminhos ficam fechados. */
export const INVITE_PATH_PATTERN = /^\/invite\/([A-Za-z0-9_-]{43})$/;
export const INVITE_TTL_DAYS = 7;
export const INVITE_TTL_MS = INVITE_TTL_DAYS * 24 * 60 * 60 * 1000;
export const INVITE_LABEL_MAX = 80;
export const INVITE_EMAIL_MAX = 254;

export type InviteStatus = "waiting" | "joined" | "expired" | "canceled";

export const INVITE_STATUS_LABELS: Readonly<Record<InviteStatus, string>> = {
  waiting: "Waiting",
  joined: "Joined",
  expired: "Expired",
  canceled: "Canceled",
};

export interface InviteState {
  readonly expiresAt: Date;
  readonly joinedAt: Date | null;
  readonly canceledAt: Date | null;
}

export function isInviteToken(value: unknown): value is string {
  return typeof value === "string" && INVITE_TOKEN_PATTERN.test(value);
}

/** Executa `/invite/<token>` apenas com o formato exato do token. */
export function inviteTokenFromPath(pathname: string): string | null {
  const match = INVITE_PATH_PATTERN.exec(pathname);
  return match?.[1] ?? null;
}

export function isInvitePath(pathname: string): boolean {
  return inviteTokenFromPath(pathname) !== null;
}

export function invitePath(token: string): string {
  return `/invite/${token}`;
}

/** Vencimento: 7 dias depois da criação (instante explícito). */
export function inviteExpiresAt(createdAt: Date): Date {
  return new Date(createdAt.getTime() + INVITE_TTL_MS);
}

/** Situação derivada: cancelado > entrou > vencido > aguardando. */
export function inviteStatus(invite: InviteState, now: Date): InviteStatus {
  if (invite.canceledAt !== null) return "canceled";
  if (invite.joinedAt !== null) return "joined";
  if (invite.expiresAt.getTime() <= now.getTime()) return "expired";
  return "waiting";
}

/** Só um convite aguardando e dentro da validade pode ser usado. */
export function isInviteAcceptable(invite: InviteState, now: Date): boolean {
  return inviteStatus(invite, now) === "waiting";
}

export type LabelParseResult =
  | { readonly ok: true; readonly value: string | null }
  | { readonly ok: false; readonly message: string };

/** Apelido opcional "For whom?": vazio vira null; até 80 caracteres. */
export function parseInviteLabel(raw: unknown): LabelParseResult {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== "string") {
    return { ok: false, message: "Enter a name with 80 characters or fewer." };
  }
  const trimmed = raw.trim();
  if (trimmed === "") return { ok: true, value: null };
  if (trimmed.length > INVITE_LABEL_MAX) {
    return { ok: false, message: "Enter a name with 80 characters or fewer." };
  }
  return { ok: true, value: trimmed };
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Normaliza o e-mail do Google digitado no convite; devolve null se inválido. */
export function normalizeInviteEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.length < 3 || trimmed.length > INVITE_EMAIL_MAX) return null;
  if (!EMAIL_PATTERN.test(trimmed)) return null;
  return trimmed;
}

/** Payload público da lista/admin: nunca inclui token/hash nem id do usuário. */
export interface InviteListItem {
  readonly id: string;
  readonly label: string | null;
  readonly status: InviteStatus;
  readonly expiresAt: string;
  readonly createdAt: string;
}

export interface InviteRecordLike extends InviteState {
  readonly id: string;
  readonly label: string | null;
  readonly createdAt: Date;
}

export function toInviteListItem(record: InviteRecordLike, now: Date): InviteListItem {
  return {
    id: record.id,
    label: record.label,
    status: inviteStatus(record, now),
    expiresAt: record.expiresAt.toISOString(),
    createdAt: record.createdAt.toISOString(),
  };
}
