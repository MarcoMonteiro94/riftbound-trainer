import { getCardCatalog } from "./catalog";

/** Nome canônico da Legend → URL da arte. */
export type LegendArt = Readonly<Record<string, string>>;

/** Só isto vai para o cliente, no lugar do catálogo inteiro. */
export function legendArt(): LegendArt {
  return Object.fromEntries(
    getCardCatalog()
      .filter((card) => card.type === "legend")
      .flatMap((card) => (card.imageUrl ? [[card.name, card.imageUrl]] : [])),
  );
}
