import { requireApiUser } from "@/lib/auth/guard";
import { getCardCatalog, libraryPage, parseCatalogFilters, parsePageWindow } from "@/lib/sim/cards";

/** One filtered page of the card library (token variants grouped) for `/cards` (never the whole catalog). */
export async function GET(request: Request): Promise<Response> {
  const auth = await requireApiUser();
  if (auth.response !== null) return auth.response;
  const url = new URL(request.url);
  const params = url.searchParams;
  const filters = parseCatalogFilters(params);
  const { offset, limit } = parsePageWindow(params, 24);
  const page = libraryPage(getCardCatalog(), filters, offset, limit);
  return Response.json(page);
}
