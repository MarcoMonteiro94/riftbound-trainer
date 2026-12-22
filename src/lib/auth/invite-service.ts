/**
 * Operações dos convites (#1320): criar, listar, consultar, aceitar e cancelar.
 * O acesso ao Auth admin entra por um `InviteAdminClient` injetado (o módulo
 * com a chave secreta é `server-only`); o banco entra pelo `db` do chamador.
 * Resultados de aceite não distinguem inexistente/vencido/usado/cancelado.
 */
import {
  createAccountInvite,
  findAccountInviteByTokenHash,
  listAccountInvites,
  lockAccountInviteById,
  lockAccountInviteByTokenHash,
  markAccountInviteCanceled,
  markAccountInviteJoined,
  setAccountInviteEmail,
  setAccountInviteUser,
  type AccountInviteRecord,
  type InvitesDb,
  type InvitesTx,
} from "@/lib/db/invites";
import { hashInviteToken, generateInviteToken } from "./invite-crypto";
import { InviteAdminError, type InviteAdminClient } from "./invite-admin-types";
import type { InviteLimiters } from "./invite-rate-limit";
import {
  inviteExpiresAt,
  inviteStatus,
  isInviteAcceptable,
  isInviteToken,
  type InviteStatus,
} from "./invites";

/** A transação do Drizzle é passada aos helpers do repositório com o tipo base. */
const fromTx = (tx: InvitesTx): InvitesDb => tx as unknown as InvitesDb;

function hasSignedIn(lastSignInAt: string | null): boolean {
  return typeof lastSignInAt === "string" && lastSignInAt.trim() !== "";
}

export async function createInviteForAdmin(
  db: InvitesDb,
  input: {
    readonly createdBy: string;
    readonly label: string | null;
    readonly now?: Date | undefined;
  },
): Promise<{ readonly invite: AccountInviteRecord; readonly token: string }> {
  const now = input.now ?? new Date();
  const token = generateInviteToken();
  const invite = await createAccountInvite(db, {
    tokenHash: hashInviteToken(token),
    label: input.label,
    createdBy: input.createdBy,
    expiresAt: inviteExpiresAt(now),
    now,
  });
  return { invite, token };
}

export async function listInvitesForAdmin(db: InvitesDb): Promise<readonly AccountInviteRecord[]> {
  return listAccountInvites(db);
}

/** Leitura do GET `/invite/<token>`: não muda nada e só aceita convite aguardando. */
export async function findOpenInvite(
  db: InvitesDb,
  token: string,
  now: Date,
): Promise<AccountInviteRecord | null> {
  if (!isInviteToken(token)) return null;
  const invite = await findAccountInviteByTokenHash(db, hashInviteToken(token));
  if (invite === null || !isInviteAcceptable(invite, now)) return null;
  return invite;
}

export type AcceptInviteResult =
  | { readonly status: "ok"; readonly email: string }
  | { readonly status: "invalid" }
  | { readonly status: "rate_limited" }
  | { readonly status: "email_taken" }
  | { readonly status: "unavailable" };

/**
 * Envio do formulário do convite: cria ou corrige o usuário do Auth e marca o
 * convite com o e-mail/usuário. A linha é travada no banco (`FOR UPDATE`) por
 * toda a chamada admin, então dois envios simultâneos criam no máximo um
 * usuário; o segundo vê o mesmo usuário (correção idempotente) ou o convite já
 * consumido. E-mail que já tem conta não cria outro nem consome o convite.
 */
export async function acceptInvite(
  db: InvitesDb,
  admin: InviteAdminClient | null,
  input: {
    readonly token: string;
    readonly email: string;
    readonly ip: string;
    readonly now: Date;
    readonly limiters: InviteLimiters;
  },
): Promise<AcceptInviteResult> {
  if (!isInviteToken(input.token)) return { status: "invalid" };
  if (admin === null) return { status: "unavailable" };
  const tokenHash = hashInviteToken(input.token);
  const nowMs = input.now.getTime();
  if (!input.limiters.perIp.allow(input.ip, nowMs)) return { status: "rate_limited" };
  if (!input.limiters.perInvite.allow(tokenHash, nowMs)) return { status: "rate_limited" };

  try {
    return await db.transaction(async (tx) => {
      const writer = fromTx(tx);
      const invite = await lockAccountInviteByTokenHash(writer, tokenHash);
      if (invite === null || !isInviteAcceptable(invite, input.now)) {
        return { status: "invalid" } as const;
      }

      if (invite.userId !== null) {
        const userId = invite.userId;
        let identity;
        try {
          identity = await admin.getUserById(userId);
        } catch (error) {
          if (error instanceof InviteAdminError && error.kind === "user_not_found") {
            // Apagado pelo painel do Supabase: recria e aponta o convite ao novo id.
            try {
              const created = await admin.createUser({
                email: input.email,
                emailConfirm: true,
              });
              await setAccountInviteUser(writer, {
                id: invite.id,
                userId: created.userId,
                email: input.email,
                now: input.now,
              });
              return { status: "ok", email: input.email } as const;
            } catch (createError) {
              if (createError instanceof InviteAdminError && createError.kind === "email_taken") {
                return { status: "email_taken" } as const;
              }
              return { status: "unavailable" } as const;
            }
          }
          return { status: "unavailable" } as const;
        }
        if (hasSignedIn(identity.lastSignInAt)) {
          await markAccountInviteJoined(writer, { userId, now: input.now });
          return { status: "invalid" } as const;
        }
        try {
          await admin.updateUserEmail({
            userId,
            email: input.email,
            emailConfirm: true,
          });
        } catch (error) {
          if (error instanceof InviteAdminError && error.kind === "email_taken") {
            return { status: "email_taken" } as const;
          }
          return { status: "unavailable" } as const;
        }
        await setAccountInviteEmail(writer, {
          id: invite.id,
          email: input.email,
          now: input.now,
        });
        return { status: "ok", email: input.email } as const;
      }

      let createdId: string;
      try {
        const created = await admin.createUser({
          email: input.email,
          emailConfirm: true,
        });
        createdId = created.userId;
      } catch (error) {
        if (error instanceof InviteAdminError && error.kind === "email_taken") {
          return { status: "email_taken" } as const;
        }
        return { status: "unavailable" } as const;
      }
      await setAccountInviteUser(writer, {
        id: invite.id,
        userId: createdId,
        email: input.email,
        now: input.now,
      });
      return { status: "ok", email: input.email } as const;
    });
  } catch (error) {
    console.error("invite_accept_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return { status: "unavailable" };
  }
}

export type CancelInviteResult =
  | { readonly status: "ok"; readonly invite: AccountInviteRecord }
  | { readonly status: "not_found" }
  | { readonly status: "not_waiting" }
  | { readonly status: "unavailable" };

/**
 * Cancela um convite ainda aguardando. Se o usuário do Auth já foi criado e
 * ainda não entrou, remove esse usuário antes de marcar Canceled; quem já
 * entrou nunca é removido (e o convite nem chega a Waiting).
 */
export async function cancelInviteForAdmin(
  db: InvitesDb,
  admin: InviteAdminClient | null,
  input: { readonly id: string; readonly now: Date },
): Promise<CancelInviteResult> {
  if (admin === null) return { status: "unavailable" };
  try {
    return await db.transaction(async (tx) => {
      const writer = fromTx(tx);
      const invite = await lockAccountInviteById(writer, input.id);
      if (invite === null) return { status: "not_found" } as const;
      if (inviteStatus(invite, input.now) !== "waiting") {
        return { status: "not_waiting" } as const;
      }
      if (invite.userId !== null) {
        let identity: { readonly lastSignInAt: string | null } | null = null;
        try {
          identity = await admin.getUserById(invite.userId);
        } catch (error) {
          if (!(error instanceof InviteAdminError && error.kind === "user_not_found")) {
            return { status: "unavailable" } as const;
          }
        }
        if (identity !== null) {
          if (hasSignedIn(identity.lastSignInAt)) {
            await markAccountInviteJoined(writer, { userId: invite.userId, now: input.now });
            return { status: "not_waiting" } as const;
          }
          try {
            await admin.deleteUser(invite.userId);
          } catch (error) {
            if (!(error instanceof InviteAdminError && error.kind === "user_not_found")) {
              return { status: "unavailable" } as const;
            }
          }
        }
      }
      const canceled = await markAccountInviteCanceled(writer, {
        id: invite.id,
        now: input.now,
      });
      return { status: "ok", invite: canceled } as const;
    });
  } catch (error) {
    console.error("invite_cancel_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return { status: "unavailable" };
  }
}

/** Primeiro login pelo callback: o convite daquele usuário vira Joined. */
export async function markInviteJoinedOnLogin(
  db: InvitesDb,
  input: { readonly userId: string; readonly now: Date },
): Promise<AccountInviteRecord | null> {
  return markAccountInviteJoined(db, input);
}

export function inviteStatusAt(invite: AccountInviteRecord, now: Date): InviteStatus {
  return inviteStatus(invite, now);
}
