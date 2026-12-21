/**
 * GET /api/me/stats (S6, #1100): resumo pessoal all-time (W/L e taxa por
 * modo, streak atual, standing Ranked da temporada UTC corrente e top decks
 * por snapshot). Protegido pela sessão (#1042): a conta vem só de
 * `getSessionUser()`, nunca de query/body. `Cache-Control: no-store`.
 */
import { requireApiBetaUser } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { readWithDeadline } from "@/lib/db/read";
import { getUserStats } from "@/lib/db/user-stats";
import { defaultSeason } from "@/lib/stats";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export async function GET(): Promise<Response> {
  const auth = await requireApiBetaUser();
  if (auth.response !== null) return auth.response;
  const user = auth.user;

  try {
    const payload = await readWithDeadline(
      () =>
        getUserStats(getDb(), {
          accountId: user.id,
          season: defaultSeason(),
        }),
      { label: "User stats" },
    );
    return json(payload, 200);
  } catch (error) {
    console.error("user_stats_query_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return json({ error: "internal_error" }, 500);
  }
}
