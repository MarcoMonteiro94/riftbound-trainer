/** GET /api/session (#1301): a mesa do Play pergunta se a sessão ainda vale. 204 ou 401. */

import { requireApiUser } from "@/lib/auth/guard";

export const dynamic = "force-dynamic";

export async function GET() {
  const { response } = await requireApiUser();
  return response ?? new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}
