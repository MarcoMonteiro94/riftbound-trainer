/**
 * Gate beta server-side (#1209): decide se o usuário validado da sessão pode
 * ver/usa Leaderboard, Stats/You-stats e Ranked. A regra pura fica em
 * `src/lib/beta-access.ts` (compartilhada com o servidor online).
 */
import "server-only";
import { isBetaAccount } from "@/lib/beta-access";
import type { SessionUser } from "./server";

export function canUseBetaFeatures(user: Pick<SessionUser, "email" | "createdAt"> | null): boolean {
  if (user === null) return false;
  return isBetaAccount({ email: user.email, createdAt: user.createdAt }, process.env);
}
