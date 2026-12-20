import { requireApiUser } from "@/lib/auth/guard";
import { getCardCatalog } from "@/lib/sim/cards";

/** Full card catalog for the offline pack (#997); read-only and cacheable by the service worker. */
export async function GET(): Promise<Response> {
  const auth = await requireApiUser();
  if (auth.response !== null) return auth.response;
  return Response.json(getCardCatalog(), {
    headers: { "Cache-Control": "public, max-age=300" },
  });
}
