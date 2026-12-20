/**
 * Repositório de `profiles` (F8, #1003). Recebe o `db` para rodar em teste.
 * `premium` só muda por admin/service_role (SQL/MCP); o app lê o flag e, no
 * máximo, o próprio usuário edita `display_name`.
 */
import { eq, sql } from "drizzle-orm";
import type { CardbackId, PlaymatId } from "@/lib/cosmetics";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { profiles } from "./schema";

export type ProfilesDb = PostgresJsDatabase<Record<string, unknown>>;

export interface Profile {
  readonly id: string;
  readonly displayName: string | null;
  readonly premium: boolean;
  readonly playmatId: PlaymatId;
  readonly cardbackId: CardbackId;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

const toProfile = (row: typeof profiles.$inferSelect): Profile => ({
  id: row.id,
  displayName: row.displayName,
  premium: row.premium,
  playmatId: row.playmatId as PlaymatId,
  cardbackId: row.cardbackId as CardbackId,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

export async function getProfile(db: ProfilesDb, userId: string): Promise<Profile | null> {
  const [row] = await db.select().from(profiles).where(eq(profiles.id, userId));
  return row ? toProfile(row) : null;
}

/** Cria o profile se ainda não existir (fallback para contas antigas). */
export async function ensureProfile(
  db: ProfilesDb,
  userId: string,
  displayName: string | null = null,
): Promise<Profile> {
  await db.insert(profiles).values({ id: userId, displayName }).onConflictDoNothing();
  const profile = await getProfile(db, userId);
  if (!profile) throw new Error("Profile could not be created");
  return profile;
}

export async function updateDisplayName(
  db: ProfilesDb,
  userId: string,
  displayName: string | null,
): Promise<Profile | null> {
  const [row] = await db
    .update(profiles)
    .set({ displayName, updatedAt: sql`now()` })
    .where(eq(profiles.id, userId))
    .returning();
  return row ? toProfile(row) : null;
}

/** Grava os cosméticos da conta (playmat/cardback); o servidor checa premium antes. */
export async function updateCosmetics(
  db: ProfilesDb,
  userId: string,
  cosmetics: { readonly playmat: PlaymatId; readonly cardback: CardbackId },
): Promise<Profile | null> {
  const [row] = await db
    .update(profiles)
    .set({ playmatId: cosmetics.playmat, cardbackId: cosmetics.cardback, updatedAt: sql`now()` })
    .where(eq(profiles.id, userId))
    .returning();
  return row ? toProfile(row) : null;
}

/** Uso administrativo (service role/DB admin): concede ou remove o premium. */
export async function setPremium(
  db: ProfilesDb,
  userId: string,
  premium: boolean,
): Promise<Profile | null> {
  const [row] = await db
    .update(profiles)
    .set({ premium, updatedAt: sql`now()` })
    .where(eq(profiles.id, userId))
    .returning();
  return row ? toProfile(row) : null;
}
