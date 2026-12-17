import { findCatalogCard, type CatalogCard } from "@/lib/sim/cards";
import type { PreviewCard } from "./CardPreview";

/** #725: the printed card of this name from the catalog (chain, decisions, setup, log). */
export function catalogPreview(name: string): PreviewCard | null {
  const card = findCatalogCard(name);
  if (card === undefined) return null;
  const type = CATALOG_TYPE_NAMES[card.type];
  return {
    name: card.name,
    typeLine: card.supertype === "champion" ? `Champion ${type}` : type,
    imageUrl: card.imageUrl,
    rulesText: card.rulesText,
    landscape: card.type === "battlefield",
  };
}

const CATALOG_TYPE_NAMES: Readonly<Record<CatalogCard["type"], string>> = {
  unit: "Unit",
  gear: "Gear",
  spell: "Spell",
  rune: "Rune",
  battlefield: "Battlefield",
  legend: "Legend",
};
