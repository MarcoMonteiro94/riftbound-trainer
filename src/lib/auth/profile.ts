/**
 * Helpers server-side de profile e premium (#1003): `getProfile`/`isPremium`
 * leem o usuário validado no servidor e o profile no banco. Sem sessão, guest
 * não tem profile e não é premium.
 */
import "server-only";
import { cache } from "react";
import { getDb } from "@/lib/db";
import { getProfile as getProfileRow, type Profile } from "@/lib/db/profiles";
import { readWithDeadline } from "@/lib/db/read";
import { getSessionUser, type SessionUser } from "./server";

export type { Profile } from "@/lib/db/profiles";

export interface Viewer {
  readonly user: SessionUser;
  readonly profile: Profile | null;
  readonly premium: boolean;
}

/** Perfil por id memoizado na request (layout + página não repetem a query nem o timeout). */
const loadProfile = cache(async (id: string): Promise<Profile | null> => {
  try {
    return await readWithDeadline(() => getProfileRow(getDb(), id), {
      label: "Profile",
    });
  } catch {
    return null;
  }
});

/** Profile do usuário logado (ou do `userId` explícito, uso interno). */
export async function getProfile(userId?: string): Promise<Profile | null> {
  const id = userId ?? (await getSessionUser())?.id;
  if (id === undefined) return null;
  return loadProfile(id);
}

/** O usuário logado é premium? (flag manual em `profiles.premium`). */
export async function isPremium(): Promise<boolean> {
  return (await getProfile())?.premium === true;
}

/** Estado completo para o shell/menu: usuário, profile e flag premium. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const user = await getSessionUser();
  if (!user) return null;
  const profile = await getProfile(user.id);
  return { user, profile, premium: profile?.premium === true };
});
