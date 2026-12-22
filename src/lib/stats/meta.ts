/**
 * Apoio puro às rotas do meta (#1289): catálogo de Legends do jogo para o
 * `legend` de `/api/stats/meta/legend` (fora do catálogo = 404 unknown_legend).
 */
import { getCardCatalog } from "@/lib/sim/cards/catalog";

export const META_UNKNOWN_LEGEND_ERROR = "Unknown legend.";

let legendNames: ReadonlySet<string> | undefined;

/** Canonical names of every Legend in the card catalog (loaded once). */
export function catalogLegends(): ReadonlySet<string> {
  legendNames ??= new Set(
    getCardCatalog()
      .filter((card) => card.type === "legend")
      .map((card) => card.name),
  );
  return legendNames;
}

export function isCatalogLegend(name: string): boolean {
  return catalogLegends().has(name);
}
