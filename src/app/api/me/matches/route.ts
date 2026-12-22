/**
 * GET /api/me/matches (S6, #1100): histórico paginado do usuário da sessão,
 * keyset estável por `finished_at` + `match_id`, filtros `mode`, `period`/
 * `season` (UTC) e `limit` (default 20). Protegido por `getSessionUser()`;
 * `accountId`/`userId` na query são ignorados. `Cache-Control: no-store`.
 */
import { requireApiBetaUser } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { readWithDeadline } from "@/lib/db/read";
import { listUserMatches } from "@/lib/db/user-stats";
import { parseUserMatchesQueryParams } from "@/lib/me-stats";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export async function GET(request: Request): Promise<Response> {
  const auth = await requireApiBetaUser();
  if (auth.response !== null) return auth.response;
  const user = auth.user;

  const parsed = parseUserMatchesQueryParams(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return json({ error: "invalid_request", message: parsed.error }, 400);
  }

  try {
    const payload = await readWithDeadline(
      () =>
        listUserMatches(getDb(), {
          accountId: user.id,
          mode: parsed.value.mode,
          range: parsed.value.range,
          season: parsed.value.season,
          legend: parsed.value.legend,
          cursor: parsed.value.cursor,
          limit: parsed.value.limit,
        }),
      { label: "User matches" },
    );
    return json(payload, 200);
  } catch (error) {
    console.error("user_matches_query_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return json({ error: "internal_error" }, 500);
  }
}
