/**
 * GET /api/me/stats (S6, #1100; #1310): estatísticas do próprio usuário por
 * temporada UTC e modo, com pontos por partida Ranked, Legends, resumo da
 * temporada anterior e os campos legados que a tela You atual ainda lê.
 * Protegido por `requireApiBetaUser`; a conta vem solo de `getSessionUser()`,
 * nunca de query/body. `Cache-Control: no-store`.
 */
import { requireApiBetaUser } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { readWithDeadline } from "@/lib/db/read";
import { getUserStats } from "@/lib/db/user-stats";
import { parseUserStatsQueryParams } from "@/lib/me-stats";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export async function GET(request: Request): Promise<Response> {
  const auth = await requireApiBetaUser();
  if (auth.response !== null) return auth.response;
  const user = auth.user;

  const parsed = parseUserStatsQueryParams(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return json({ error: "invalid_request", message: parsed.error }, 400);
  }

  try {
    const payload = await readWithDeadline(
      () =>
        getUserStats(getDb(), {
          accountId: user.id,
          mode: parsed.value.mode,
          season: parsed.value.season,
          currentSeason: parsed.value.currentSeason,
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
