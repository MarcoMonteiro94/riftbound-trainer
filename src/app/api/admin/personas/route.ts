/**
 * `GET /api/admin/personas` (#1362): só o admin. O proxy já responde 404 para os
 * outros; a rota confere de novo no servidor antes de tocar no banco.
 */
import { after } from "next/server";
import { isAdminEmail } from "@/lib/admin";
import { requireApiUser } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { listLiveTableRows, listRecentPersonaMatches } from "@/lib/db/persona-matches";
import { readWithDeadline } from "@/lib/db/read";
import type { LiveMatchesPayload } from "@/lib/live-matches";
import { createLiveTableReader } from "@/server/admin/live-tables";

export const dynamic = "force-dynamic";

const tables = createLiveTableReader();
const headers = { "cache-control": "no-store" };

export async function GET(): Promise<Response> {
  const auth = await requireApiUser();
  if (auth.response !== null) return auth.response;
  if (!isAdminEmail(auth.user.email)) return new Response(null, { status: 404, headers });
  try {
    const [rows, recent] = await readWithDeadline(
      () => Promise.all([listLiveTableRows(getDb()), listRecentPersonaMatches(getDb())]),
      { label: "Live matches" },
    );
    const payload: LiveMatchesPayload = { live: tables.read(rows), recent };
    after(() => tables.warm(rows));
    return Response.json(payload, { headers });
  } catch (error) {
    console.error("live_matches_read_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return Response.json({ error: "unavailable" }, { status: 503, headers });
  }
}
