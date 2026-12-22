/**
 * Repositório de `account_invites` (#1320). Recebe o `db` (ou a transação)
 * para os testes de integração. Nunca retorna/loga token em claro: só hash.
 */
import { and, desc, eq, isNull } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { accountInvites } from "./schema";

export type InvitesDb = NodePgDatabase<Record<string, unknown>>;
/** A transação do Drizzle executa os mesmos builders; o serviço a converte aqui. */
export type InvitesTx = Parameters<Parameters<InvitesDb["transaction"]>[0]>[0];
export type InviteExecutor = InvitesDb | InvitesTx;

export interface AccountInviteRecord {
  readonly id: string;
  readonly tokenHash: string;
  readonly label: string | null;
  readonly email: string | null;
  readonly userId: string | null;
  readonly createdBy: string;
  readonly expiresAt: Date;
  readonly joinedAt: Date | null;
  readonly canceledAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

type InviteRow = typeof accountInvites.$inferSelect;

function toRecord(row: InviteRow): AccountInviteRecord {
  return {
    id: row.id,
    tokenHash: row.tokenHash,
    label: row.label,
    email: row.email,
    userId: row.userId,
    createdBy: row.createdBy,
    expiresAt: row.expiresAt,
    joinedAt: row.joinedAt,
    canceledAt: row.canceledAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function createAccountInvite(
  db: InviteExecutor,
  input: {
    readonly tokenHash: string;
    readonly label: string | null;
    readonly createdBy: string;
    readonly expiresAt: Date;
    readonly now?: Date | undefined;
  },
): Promise<AccountInviteRecord> {
  const now = input.now ?? new Date();
  const [row] = await db
    .insert(accountInvites)
    .values({
      tokenHash: input.tokenHash,
      label: input.label,
      createdBy: input.createdBy,
      expiresAt: input.expiresAt,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  if (!row) throw new Error("Invite could not be created");
  return toRecord(row);
}

export async function listAccountInvites(
  db: InviteExecutor,
  limit = 100,
): Promise<readonly AccountInviteRecord[]> {
  const rows = await db
    .select()
    .from(accountInvites)
    .orderBy(desc(accountInvites.createdAt), desc(accountInvites.id))
    .limit(limit);
  return rows.map(toRecord);
}

export async function findAccountInviteByTokenHash(
  db: InviteExecutor,
  tokenHash: string,
): Promise<AccountInviteRecord | null> {
  const [row] = await db
    .select()
    .from(accountInvites)
    .where(eq(accountInvites.tokenHash, tokenHash))
    .limit(1);
  return row ? toRecord(row) : null;
}

export async function lockAccountInviteByTokenHash(
  db: InviteExecutor,
  tokenHash: string,
): Promise<AccountInviteRecord | null> {
  const [row] = await db
    .select()
    .from(accountInvites)
    .where(eq(accountInvites.tokenHash, tokenHash))
    .limit(1)
    .for("update");
  return row ? toRecord(row) : null;
}

export async function lockAccountInviteById(
  db: InviteExecutor,
  id: string,
): Promise<AccountInviteRecord | null> {
  const [row] = await db
    .select()
    .from(accountInvites)
    .where(eq(accountInvites.id, id))
    .limit(1)
    .for("update");
  return row ? toRecord(row) : null;
}

export async function setAccountInviteUser(
  db: InviteExecutor,
  input: {
    readonly id: string;
    readonly userId: string;
    readonly email: string;
    readonly now: Date;
  },
): Promise<AccountInviteRecord> {
  const [row] = await db
    .update(accountInvites)
    .set({
      userId: input.userId,
      email: input.email,
      updatedAt: input.now,
    })
    .where(eq(accountInvites.id, input.id))
    .returning();
  if (!row) throw new Error("Invite not found while updating user");
  return toRecord(row);
}

export async function setAccountInviteEmail(
  db: InviteExecutor,
  input: { readonly id: string; readonly email: string; readonly now: Date },
): Promise<AccountInviteRecord> {
  const [row] = await db
    .update(accountInvites)
    .set({ email: input.email, updatedAt: input.now })
    .where(eq(accountInvites.id, input.id))
    .returning();
  if (!row) throw new Error("Invite not found while updating email");
  return toRecord(row);
}

export async function markAccountInviteJoined(
  db: InviteExecutor,
  input: { readonly userId: string; readonly now: Date },
): Promise<AccountInviteRecord | null> {
  const [row] = await db
    .update(accountInvites)
    .set({ joinedAt: input.now, updatedAt: input.now })
    .where(
      and(
        eq(accountInvites.userId, input.userId),
        isNull(accountInvites.joinedAt),
        isNull(accountInvites.canceledAt),
      ),
    )
    .returning();
  return row ? toRecord(row) : null;
}

export async function markAccountInviteCanceled(
  db: InviteExecutor,
  input: { readonly id: string; readonly now: Date },
): Promise<AccountInviteRecord> {
  const [row] = await db
    .update(accountInvites)
    .set({ canceledAt: input.now, updatedAt: input.now })
    .where(eq(accountInvites.id, input.id))
    .returning();
  if (!row) throw new Error("Invite not found while canceling");
  return toRecord(row);
}
