/**
 * GET /api/stats/meta/legend?legend=&period=7d|30d|season|all&mode=all|casual|ranked&season=YYYY-MM
 * (#1289).
 *
 * Mesma sessão + gate beta, validação, cache e deadline de `/api/stats/meta`.
 * `legend` fora do catálogo de cartas (ou ausente) devolve 404 `unknown_legend`.
 */
import { isAdminEmail } from "@/lib/admin";
import { requireApiBetaUser } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { getMetaLegendDetail } from "@/lib/db/meta-stats";
import { readWithDeadline } from "@/lib/db/read";
import { GLOBAL_STATS_CACHE_CONTROL, parseGlobalStatsQueryParams } from "@/lib/stats/global";
import { isCatalogLegend, META_UNKNOWN_LEGEND_ERROR } from "@/lib/stats/meta";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

function json(body: unknown, status: number, headers: Record<string, string> = noStore) {
  return Response.json(body, { status, headers });
}

export async function GET(request: Request): Promise<Response> {
  const auth = await requireApiBetaUser();
  if (auth.response !== null) return auth.response;

  const searchParams = new URL(request.url).searchParams;
  const parsed = parseGlobalStatsQueryParams(searchParams);
  if (!parsed.ok) {
    return json({ error: "invalid_request", message: parsed.error }, 400);
  }

  const legend = searchParams.get("legend");
  if (legend === null || !isCatalogLegend(legend)) {
    return json({ error: "unknown_legend", message: META_UNKNOWN_LEGEND_ERROR }, 404);
  }
  const rawPeopleOnly = searchParams.get("peopleOnly");
  const peopleOnly =
    isAdminEmail(auth.user.email) && (rawPeopleOnly === "1" || rawPeopleOnly === "true");

  try {
    const payload = await readWithDeadline(
      () =>
        peopleOnly
          ? getMetaLegendDetail(getDb(), parsed.value, legend, Date.now(), { peopleOnly: true })
          : getMetaLegendDetail(getDb(), parsed.value, legend),
      { label: "Meta legend stats" },
    );
    return json(payload, 200, {
      "Cache-Control": GLOBAL_STATS_CACHE_CONTROL,
      Vary: "Cookie",
    });
  } catch (error) {
    console.error("meta_legend_stats_query_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return json({ error: "internal_error" }, 500);
  }
}
