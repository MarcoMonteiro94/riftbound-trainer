/**
 * GET /api/me/matches/[id] (S6, #1100): detalhe participante-only. A conta da
 * sessão precisa ter jogado a partida; inexistente, malformada ou de outra
 * conta devolve o mesmo 404 sem distinguir os casos. A resposta traz só
 * metadados/resumo dos decks (e ratings before/after quando Ranked), nunca
 * deck list, mãos, log, intents, e-mail ou account UUID.
 */
import { requireApiBetaUser } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { readWithDeadline } from "@/lib/db/read";
import { getUserMatchDetail } from "@/lib/db/user-stats";
import { isMatchId } from "@/lib/me-stats";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requireApiBetaUser();
  if (auth.response !== null) return auth.response;
  const user = auth.user;

  const { id } = await context.params;
  if (!isMatchId(id)) return json({ error: "not_found" }, 404);

  try {
    const detail = await readWithDeadline(
      () => getUserMatchDetail(getDb(), { accountId: user.id, matchId: id }),
      { label: "User match detail" },
    );
    if (detail === null) return json({ error: "not_found" }, 404);
    return json(detail, 200);
  } catch (error) {
    console.error("user_match_detail_query_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return json({ error: "internal_error" }, 500);
  }
}
