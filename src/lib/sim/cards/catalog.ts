/**
 * The versioned card catalog (`data/catalog.json`), validated once on load.
 * Refresh it with `pnpm cards:import`; nothing here touches the network.
 */

import { catalogSchema, type CatalogCard } from "./catalog-schema";
import catalogJson from "./data/catalog.json";

export const CARD_CATALOG: readonly CatalogCard[] = catalogSchema.parse(catalogJson);

const BY_NAME: ReadonlyMap<string, CatalogCard> = new Map(
  CARD_CATALOG.map((card) => [card.name, card]),
);

/** The catalog entry with this canonical name, if any. */
export function findCatalogCard(name: string): CatalogCard | undefined {
  return BY_NAME.get(name);
}
