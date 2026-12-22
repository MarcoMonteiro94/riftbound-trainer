/**
 * GET /api/leaderboard?season=YYYY-MM&limit=50 (S4, #1048).
 *
 * Rota protegida pela sessão (#1042): sem usuário validado devolve 401, nunca
 * aceita accountId/userId da query. A resposta é a projeção pública do
 * ranking (sem UUID/e-mail) mais a posição do próprio usuário via sessão.
 */
import { isAdminEmail } from "@/lib/admin";
import { requireApiBetaUser } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { getRankedLeaderboard } from "@/lib/db/leaderboard";
import { readWithDeadline } from "@/lib/db/read";
import {
  LEADERBOARD_CACHE_CONTROL,
  currentSeason,
  parseLeaderboardQueryParams,
} from "@/lib/leaderboard";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

function json(body: unknown, status: number, headers: Record<string, string> = noStore) {
  return Response.json(body, { status, headers });
}

export async function GET(request: Request): Promise<Response> {
  const auth = await requireApiBetaUser();
  if (auth.response !== null) return auth.response;
  const user = auth.user;

  const url = new URL(request.url);
  const parsed = parseLeaderboardQueryParams(url.searchParams);
  if (!parsed.ok) {
    return json({ error: "invalid_request", message: parsed.error }, 400);
  }
  const rawPeopleOnly = url.searchParams.get("peopleOnly");
  const peopleOnly =
    isAdminEmail(user.email) && (rawPeopleOnly === "1" || rawPeopleOnly === "true");

  try {
    const payload = await readWithDeadline(
      () =>
        getRankedLeaderboard(getDb(), {
          season: parsed.value.season,
          currentSeason: currentSeason(),
          limit: parsed.value.limit,
          viewerAccountId: user.id,
          ...(peopleOnly ? { peopleOnly: true } : {}),
        }),
      { label: "Leaderboard" },
    );
    return json(payload, 200, {
      "Cache-Control": LEADERBOARD_CACHE_CONTROL,
      Vary: "Cookie",
    });
  } catch (error) {
    console.error("leaderboard_query_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return json({ error: "internal_error" }, 500);
  }
}
