/**
 * GET /api/stats/meta?period=7d|30d|season|all&mode=all|casual|ranked&season=YYYY-MM
 * (#1289).
 *
 * Mesma sessão + gate beta (#1042/#1209), validação, cache curto privado com
 * `Vary: Cookie` e deadline de leitura de `/api/stats/global`. Só agregados do
 * contrato do meta: sem conta, UUID, e-mail, nome de jogador ou nome de deck.
 */
import { isAdminEmail } from "@/lib/admin";
import { requireApiBetaUser } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { getMetaOverview } from "@/lib/db/meta-stats";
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
          ? getMetaOverview(getDb(), parsed.value, Date.now(), { peopleOnly: true })
          : getMetaOverview(getDb(), parsed.value),
      { label: "Meta stats" },
    );
    return json(payload, 200, {
      "Cache-Control": GLOBAL_STATS_CACHE_CONTROL,
      Vary: "Cookie",
    });
  } catch (error) {
    console.error("meta_stats_query_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return json({ error: "internal_error" }, 500);
  }
}
