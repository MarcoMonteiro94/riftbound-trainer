import { findCatalogCard, type CatalogCard } from "@/lib/sim/cards";

export const UNSCRIPTED_CARD = "Unscripted Probe";

/** Synthetic catalog entry without a card script, for the unsupported-card UI paths. */
export function unsupportedCatalogCard(): CatalogCard {
  const base = findCatalogCard("Unlicensed Armory")!;
  return { ...base, name: UNSCRIPTED_CARD };
}
