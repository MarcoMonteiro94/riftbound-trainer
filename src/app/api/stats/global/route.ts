/**
 * GET /api/stats/global?period=7d|30d|season|all&mode=all|casual|ranked&season=YYYY-MM
 * (S8, #1102).
 *
 * Rota protegida pela sessão (#1042): sem usuário validado devolve 401 e nunca
 * aceita accountId/userId da query. A resposta é só de agregados públicos
 * (sem conta/UUID/e-mail/deckId/lista de cartas) e usa cache curto privado
 * com `Vary: Cookie`, sem misturar respostas de usuários.
 */
import { isAdminEmail } from "@/lib/admin";
import { requireApiBetaUser } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { getGlobalStats } from "@/lib/db/global-stats";
import { readWithDeadline } from "@/lib/db/read";
import { GLOBAL_STATS_CACHE_CONTROL, parseGlobalStatsQueryParams } from "@/lib/stats/global";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

function json(body: unknown, status: number, headers: Record<string, string> = noStore) {
  return Response.json(body, { status, headers });
}

export async function GET(request: Request): Promise<Response> {
  const auth = await requireApiBetaUser();
  if (auth.response !== null) return auth.response;

  const url = new URL(request.url);
  const parsed = parseGlobalStatsQueryParams(url.searchParams);
  if (!parsed.ok) {
    return json({ error: "invalid_request", message: parsed.error }, 400);
  }
  const rawPeopleOnly = url.searchParams.get("peopleOnly");
  const peopleOnly =
    isAdminEmail(auth.user.email) && (rawPeopleOnly === "1" || rawPeopleOnly === "true");

  try {
    const payload = await readWithDeadline(
      () =>
        peopleOnly
          ? getGlobalStats(getDb(), parsed.value, { peopleOnly: true })
          : getGlobalStats(getDb(), parsed.value),
      { label: "Global stats" },
    );
    return json(payload, 200, {
      "Cache-Control": GLOBAL_STATS_CACHE_CONTROL,
      Vary: "Cookie",
    });
  } catch (error) {
    console.error("global_stats_query_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return json({ error: "internal_error" }, 500);
  }
}
