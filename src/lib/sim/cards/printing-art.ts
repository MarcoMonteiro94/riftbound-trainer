/**
 * Arte oficial por impressão (F8 #1019): resolve a URL de cada `CardPrint`
 * (RiftHunt, mesma fonte do catálogo; fallback para a arte principal), agrupa
 * as impressões que repetem a mesma arte e valida o override cosmético do deck
 * (`cardName → riftbound_id`). Puro: sem rede, relógio ou DOM.
 */

import type { CardPrint, CatalogCard } from "./catalog-schema";
import { printNumber } from "./card-detail";
import { setLabel } from "./set-names";
import type { DeckList } from "./deck-list";

/** Override cosmético do deck: nome canônico da carta → `riftbound_id` escolhido. */
export type CardArtMap = Readonly<Record<string, string>>;

export interface PrintArtOption {
  readonly printId: string;
  readonly label: string;
  /** Rótulo curto da impressão ("Default" / "Alt art" / "Overnumbered" / "Signature" / "Promo"). */
  readonly badge: string;
  readonly artUrl: string | null;
  readonly set: string;
  readonly setLabel: string;
  readonly number: string;
  readonly rarity: string | null;
  readonly artist: string | null;
  readonly finishes: readonly string[];
  readonly printCount: number;
  readonly isDefault: boolean;
  /** Ids das impressões desta mesma arte (a primeira é a representante). */
  readonly printIds: readonly string[];
}

export interface CardArtChoices {
  readonly default: PrintArtOption;
  readonly alternates: readonly PrintArtOption[];
}

const finishLabel = (print: CardPrint): string => {
  if (print.alternateArt) return "Alternate art";
  if (print.overnumbered) return "Overnumbered";
  if (print.signature) return "Signature";
  return "Alternate art";
};

const badgeOf = (print: CardPrint): string => {
  if (print.alternateArt) return "Alt art";
  if (print.overnumbered) return "Overnumbered";
  if (print.signature) return "Signature";
  if ((print.rarity ?? "").toLowerCase() === "promo") return "Promo";
  return "Alt art";
};

const finishesOf = (print: CardPrint): string[] => [
  ...(print.alternateArt ? ["Alternate Art"] : []),
  ...(print.overnumbered ? ["Overnumbered"] : []),
  ...(print.signature ? ["Signature"] : []),
];

const finishOf = (print: CardPrint): string =>
  print.alternateArt
    ? "alternate"
    : print.overnumbered
      ? "overnumbered"
      : print.signature
        ? "signature"
        : "base";

const artBasename = (url: string | undefined): string => {
  if (url === undefined) return "";
  const path = url.split("?")[0] ?? url;
  return path.slice(path.lastIndexOf("/") + 1);
};

/**
 * Duas impressões repetem a mesma arte quando têm o mesmo acabamento, o mesmo
 * arquivo oficial e o mesmo artista (ou artista ausente). A promo da Vi tem o
 * mesmo arquivo-base mas artista diferente, então é outra arte.
 */
const sameArtAsDefault = (print: CardPrint, lead: CardPrint): boolean =>
  finishOf(print) === finishOf(lead) &&
  artBasename(print.artUrl) === artBasename(lead.artUrl) &&
  (print.artist === undefined || lead.artist === undefined || print.artist === lead.artist);

/**
 * Chave de arte distinta: agrupa reprints da mesma arte pelo artista; sem
 * artista, pelo arquivo oficial (e, em alt art, pelo set para não esconder
 * artes alternativas de sets diferentes).
 */
const artKey = (print: CardPrint): string => {
  const finish = finishOf(print);
  if (print.artist !== undefined) return `${finish}|artist:${print.artist}`;
  if (finish === "base") return `${finish}|file:${artBasename(print.artUrl)}`;
  return `${finish}|set:${print.set}|${artBasename(print.artUrl)}`;
};

/** URL oficial da arte de uma impressão; cai para a arte principal da carta. */
export function printArtUrl(
  card: Pick<CatalogCard, "imageUrl">,
  print: CardPrint | undefined,
): string | null {
  return print?.artUrl ?? card.imageUrl ?? null;
}

/** URL da arte de um `riftbound_id` oficial da carta, ou null se a impressão não existe. */
export function artUrlForPrintId(
  card: Pick<CatalogCard, "imageUrl" | "prints">,
  printId: string,
): string | null {
  const print = card.prints.find((entry) => entry.riftbound_id === printId);
  return print === undefined ? null : printArtUrl(card, print);
}

function optionOf(
  card: CatalogCard,
  print: CardPrint,
  prints: readonly CardPrint[],
  isDefault: boolean,
  lead: CardPrint,
): PrintArtOption {
  const groupKey = artKey(print);
  const group = isDefault
    ? prints.filter((entry) => sameArtAsDefault(entry, lead))
    : prints.filter((entry) => !sameArtAsDefault(entry, lead) && artKey(entry) === groupKey);
  return {
    printId: print.riftbound_id,
    label: isDefault ? "Default printing" : finishLabel(print),
    badge: isDefault ? "Default" : badgeOf(print),
    artUrl: printArtUrl(card, print),
    set: print.set,
    setLabel: setLabel(print.set),
    number: printNumber(print),
    rarity: print.rarity ?? null,
    artist: print.artist ?? null,
    finishes: finishesOf(print),
    printCount: group.length,
    isDefault,
    printIds: group.map((entry) => entry.riftbound_id),
  };
}

/**
 * As opções de arte do seletor: a impressão principal (#884, `prints[0]`)
 * sempre presente e uma entrada por arte oficial distinta das demais.
 */
export function cardArtChoices(card: CatalogCard): CardArtChoices {
  const [lead, ...rest] = card.prints;
  if (lead === undefined) throw new Error(`Card ${card.name} has no printings`);
  const defaultOption = optionOf(card, lead, card.prints, true, lead);
  const seen = new Set<string>();
  const alternates: PrintArtOption[] = [];
  for (const print of rest) {
    if (sameArtAsDefault(print, lead)) continue;
    const key = artKey(print);
    if (seen.has(key)) continue;
    seen.add(key);
    alternates.push(optionOf(card, print, card.prints, false, lead));
  }
  return { default: defaultOption, alternates };
}

/** Todas as artes distintas da carta (default + alternativas). */
export function cardArtOptions(card: CatalogCard): readonly PrintArtOption[] {
  const choices = cardArtChoices(card);
  return [choices.default, ...choices.alternates];
}

/** A carta tem mais de uma arte oficial distinta? */
export function hasAlternateArt(card: CatalogCard): boolean {
  return cardArtChoices(card).alternates.length > 0;
}

/** Todos os nomes citados no deck (Legend, Champion, Main, Runes e Battlefields). */
export function deckCardNames(list: DeckList): string[] {
  return [
    ...new Set([
      list.legend,
      list.champion,
      ...list.mainDeck.map((entry) => entry.name),
      ...(list.sideboard ?? []).map((entry) => entry.name),
      ...list.runes.map((entry) => entry.name),
      ...list.battlefields,
    ]),
  ].filter((name) => name !== "");
}

export type CardArtsValidation =
  | { readonly ok: true; readonly cardArts: CardArtMap; readonly changed: boolean }
  | { readonly ok: false; readonly error: string };

/**
 * Valida o mapa de alt art contra o deck e as impressões oficiais do catálogo.
 * Entradas da impressão principal são removidas (default = sem override).
 */
export function validateCardArts(
  input: unknown,
  list: DeckList,
  catalog: readonly CatalogCard[],
): CardArtsValidation {
  if (input === undefined || input === null) return { ok: true, cardArts: {}, changed: false };
  if (typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "Invalid alternate art selection." };
  }
  const byName = new Map(catalog.map((card) => [card.name, card]));
  const inDeck = new Set(deckCardNames(list));
  const clean: Record<string, string> = {};
  let changed = false;
  for (const [name, raw] of Object.entries(input as Record<string, unknown>)) {
    if (typeof raw !== "string" || raw.length === 0) {
      return { ok: false, error: `Invalid alternate art selection for ${name}.` };
    }
    if (!inDeck.has(name)) {
      return { ok: false, error: `${name} is not in this deck.` };
    }
    const card = byName.get(name);
    if (card === undefined) {
      return { ok: false, error: `${name} is missing from the catalog.` };
    }
    const lead = card.prints[0];
    if (lead === undefined) {
      return { ok: false, error: `${name} has no official printings.` };
    }
    if (raw === lead.riftbound_id) {
      changed = true;
      continue;
    }
    const print = card.prints.find((entry) => entry.riftbound_id === raw);
    if (print === undefined) {
      return { ok: false, error: `${raw} is not an official printing of ${name}.` };
    }
    if (sameArtAsDefault(print, lead)) {
      changed = true;
      continue;
    }
    clean[name] = raw;
  }
  return { ok: true, cardArts: clean, changed };
}

/**
 * Alt art resolvida para a mesa: `cardName → URL oficial`. Só aceita
 * impressões oficiais da carta; qualquer id inválido é ignorado.
 */
export function resolveCardArtMap(
  cardArts: CardArtMap | undefined,
  catalog: readonly CatalogCard[],
): Readonly<Record<string, string>> {
  if (cardArts === undefined) return {};
  const byName = new Map(catalog.map((card) => [card.name, card]));
  const resolved: Record<string, string> = {};
  for (const [name, printId] of Object.entries(cardArts)) {
    const card = byName.get(name);
    if (card === undefined) continue;
    const url = artUrlForPrintId(card, printId);
    if (url !== null) resolved[name] = url;
  }
  return resolved;
}
