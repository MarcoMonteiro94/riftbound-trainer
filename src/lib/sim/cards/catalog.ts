/**
 * The versioned card catalog (`data/catalog.json`), validated on first use so
 * importing this module (or `toCardDefinition`) does not parse the snapshot.
 * Refresh it with `pnpm cards:import`; nothing here touches the network.
 */

import { catalogSchema, type CatalogCard } from "./catalog-schema";
import catalogJson from "./data/catalog.json";

let catalog: readonly CatalogCard[] | undefined;
let byName: ReadonlyMap<string, CatalogCard> | undefined;

/** Every card of the catalog, sorted by canonical name. */
export function getCardCatalog(): readonly CatalogCard[] {
  catalog ??= catalogSchema.parse(catalogJson);
  return catalog;
}

/** The catalog entry with this canonical name, if any. */
export function findCatalogCard(name: string): CatalogCard | undefined {
  byName ??= new Map(getCardCatalog().map((card) => [card.name, card]));
  return byName.get(name);
}

let tokenPrints: ReadonlyMap<string, CatalogCard> | undefined;

/**
 * The print that shows a token with this name (#642): the token entry of that
 * name or, since most token prints are double-faced ("Recruit // Buff"), the
 * first token entry whose front face carries the name. Undefined for a token
 * with no print (Sand Soldier, Tentacle, Shadow Clone).
 */
export function findTokenPrint(name: string): CatalogCard | undefined {
  if (!tokenPrints) {
    const map = new Map<string, CatalogCard>();
    for (const card of getCardCatalog()) {
      if (card.supertype !== "token") continue;
      const front = card.name.split(" // ")[0]!;
      const current = map.get(front);
      // The single-faced print wins over a double-faced one.
      if (!current || card.name === front) map.set(front, card);
    }
    tokenPrints = map;
  }
  return tokenPrints.get(name);
}
