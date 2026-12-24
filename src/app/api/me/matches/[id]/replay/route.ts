/**
 * GET /api/me/matches/[id]/replay (#1364): quem jogou a partida e, pelo link
 * (#1471), qualquer conta logada com o id exato; `?from=p1|p2` é o assento de
 * quem compartilhou. Partida só entre personas é só do admin. Inexistente,
 * malformada, restrita ou sem replay devolvem o mesmo 404.
 * A resposta traz o replay (nomes, o de persona lido de `personas` na hora, listas e jogadas),
 * nunca conta, e-mail ou marca de persona.
 */
import { isAdminEmail } from "@/lib/admin";
import { requireApiBetaUser } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { getMatchReplay } from "@/lib/db/match-replays";
import { readWithDeadline } from "@/lib/db/read";
import { isMatchId } from "@/lib/me-stats";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requireApiBetaUser();
  if (auth.response !== null) return auth.response;
  const user = auth.user;

  const { id } = await context.params;
  if (!isMatchId(id)) return json({ error: "not_found" }, 404);

  const from = new URL(request.url).searchParams.get("from");

  try {
    const replay = await readWithDeadline(
      () =>
        getMatchReplay(getDb(), {
          matchId: id,
          accountId: user.id,
          admin: isAdminEmail(user.email),
          ...(from === "p1" || from === "p2" ? { from } : {}),
        }),
      { label: "Match replay" },
    );
    if (replay === null) return json({ error: "not_found" }, 404);
    return json(replay, 200);
  } catch (error) {
    console.error("match_replay_query_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return json({ error: "internal_error" }, 500);
  }
}
