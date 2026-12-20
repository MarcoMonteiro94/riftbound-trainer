import { requireApiUser } from "@/lib/auth/guard";
import { getCardCatalog, deckCatalogPage, parseDeckCatalogQuery } from "@/lib/sim/cards";

/** One filtered page of deck-builder candidates (the editor asks per legend and filter). */
export async function GET(request: Request): Promise<Response> {
  const auth = await requireApiUser();
  if (auth.response !== null) return auth.response;
  const url = new URL(request.url);
  const query = parseDeckCatalogQuery(url.searchParams);
  return Response.json(deckCatalogPage(getCardCatalog(), query));
}
