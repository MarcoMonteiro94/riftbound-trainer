import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { readWithDeadline } from "@/lib/db/read";

export const dynamic = "force-dynamic";

/**
 * Readiness do app na Vercel (#1062): confirma o banco com um `select 1` sob o
 * mesmo deadline das páginas e nunca devolve detalhes do erro. 503 quando o
 * pooler está lento/fora; o corpo é sempre JSON curto e completo.
 */
export async function GET(): Promise<Response> {
  try {
    await readWithDeadline(() => getDb().execute(sql`select 1`), {
      label: "Database readiness",
    });
    return Response.json({ ok: true, ready: true }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json(
      { ok: false, ready: false },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
