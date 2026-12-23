/**
 * `GET /api/admin/personas/evolution` (#1319): o painel já montado. Só o admin;
 * o proxy responde 404 aos outros, e a rota confere de novo antes do banco.
 */
import { isAdminEmail } from "@/lib/admin";
import { buildEvolutionView, LIVE_PLAYER } from "@/app/admin/personas/evolution-view";
import { requireApiUser } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { readWithDeadline } from "@/lib/db/read";
import { legendArt } from "@/lib/sim/cards/legend-art";
import { readPersonaEvolution } from "@/server/online/personas/evolution";

export const dynamic = "force-dynamic";

const headers = { "cache-control": "no-store" };

export async function GET(request: Request): Promise<Response> {
  const auth = await requireApiUser();
  if (auth.response !== null) return auth.response;
  if (!isAdminEmail(auth.user.email)) return new Response(null, { status: 404, headers });
  try {
    const evolution = await readWithDeadline(
      () => readPersonaEvolution(getDb(), { player: LIVE_PLAYER }),
      { label: "Evolution" },
    );
    const ruler = new URL(request.url).searchParams.get("ruler");
    return Response.json(buildEvolutionView(evolution, { art: legendArt(), ruler }), { headers });
  } catch (error) {
    console.error("evolution_read_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return Response.json({ error: "unavailable" }, { status: 503, headers });
  }
}
