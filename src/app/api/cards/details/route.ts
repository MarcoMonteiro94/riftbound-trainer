import { catalogCardsByNames, getCardCatalog } from "@/lib/sim/cards";

/** Full catalog cards for a handful of names (the deck editor's Legend/Champion slot art). */
export async function GET(request: Request): Promise<Response> {
  const names = new URL(request.url).searchParams.getAll("name").slice(0, 10);
  return Response.json(catalogCardsByNames(getCardCatalog(), names));
}
