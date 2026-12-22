/**
 * Efeitos do primeiro login OAuth (#1320), fora do caminho de erro do login:
 * completa o nome do profile com o nome do Google quando ainda não havia um
 * escolhido e marca o convite daquele usuário como Joined. Falha de banco não
 * impede o login; nunca loga e-mail/token.
 */
import "server-only";
import { getDb } from "@/lib/db";
import { getProfile, updateDisplayName } from "@/lib/db/profiles";
import { markInviteJoinedOnLogin } from "./invite-service";
import { googleDisplayNameFromMetadata, isMissingDisplayName } from "./profile-name";

export interface OAuthLoginUser {
  readonly id: string;
  readonly email?: string | null | undefined;
  readonly user_metadata?: unknown;
}

async function fillProfileName(user: OAuthLoginUser): Promise<void> {
  const googleName = googleDisplayNameFromMetadata(user.user_metadata);
  if (googleName === null) return;
  const db = getDb();
  const profile = await getProfile(db, user.id);
  // O trigger de signup cria o profile (vazio/prefixo do e-mail); se não há
  // linha (ex.: mock E2E sem auth.users), não inventa profile.
  if (profile === null) return;
  if (!isMissingDisplayName(profile.displayName, user.email ?? null)) return;
  await updateDisplayName(db, user.id, googleName);
}

export async function completeOAuthLogin(
  user: OAuthLoginUser,
  now: Date = new Date(),
): Promise<void> {
  let db: ReturnType<typeof getDb>;
  try {
    db = getDb();
  } catch {
    return;
  }
  let joined = null;
  try {
    joined = await markInviteJoinedOnLogin(db, { userId: user.id, now });
  } catch (error) {
    console.error("invite_join_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
  }
  // Só o primeiro login de um convidado completa o nome; contas antigas
  // mantêm o nome público que já escolheram/ têm.
  if (joined !== null) {
    try {
      await fillProfileName(user);
    } catch (error) {
      console.error("oauth_profile_name_failed", {
        name: error instanceof Error ? error.name : "unknown",
      });
    }
  }
}
