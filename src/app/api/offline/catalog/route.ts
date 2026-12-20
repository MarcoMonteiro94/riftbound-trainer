import { getCardCatalog } from "@/lib/sim/cards";

/** Full card catalog for the offline pack (#997); read-only and cacheable by the service worker. */
export async function GET(): Promise<Response> {
  return Response.json(getCardCatalog(), {
    headers: { "Cache-Control": "public, max-age=300" },
  });
}
