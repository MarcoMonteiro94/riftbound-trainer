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

export interface LegendLook {
  readonly art?: string;
  /** Primeiro Domain da Legend, para a cor do lado dela na mesa. */
  readonly domain?: string;
}

/** Nome da Legend → arte e Domain: o que a mesa sabe do oponente encontrado (#1302). */
export function legendLooks(): Readonly<Record<string, LegendLook>> {
  return Object.fromEntries(
    getCardCatalog()
      .filter((card) => card.type === "legend")
      .map((card) => [
        card.name,
        {
          ...(card.imageUrl ? { art: card.imageUrl } : {}),
          ...(card.domains[0] ? { domain: card.domains[0] } : {}),
        },
      ]),
  );
}
