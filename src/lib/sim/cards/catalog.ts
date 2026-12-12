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
