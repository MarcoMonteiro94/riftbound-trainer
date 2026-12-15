import { getCardCatalog, catalogPage, parseCatalogFilters, parsePageWindow } from "@/lib/sim/cards";

/** One filtered page of the card catalog for `/cards` (never the whole catalog). */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const params = url.searchParams;
  const filters = parseCatalogFilters(params);
  const { offset, limit } = parsePageWindow(params, 24);
  const page = catalogPage(getCardCatalog(), filters, offset, limit);
  return Response.json(page);
}
