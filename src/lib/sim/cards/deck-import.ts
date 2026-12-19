/**
 * Pré-visualização da importação de uma lista em texto (F6, #141): junta
 * `parseDeckText` (avisos por linha) e `validateDeck` (legalidade) para a tela
 * mostrar tudo antes de salvar. Puro; não salva nada. Também o nome do arquivo
 * do export.
 */

import { getCardCatalog } from "./catalog";
import type { CatalogCard } from "./catalog-schema";
import { deckCounts, type DeckCounts } from "./deck-editor";
import { validateDeck, type DeckIssue, type DeckList } from "./deck-list";
import { parseDeckText, type DeckTextWarning } from "./deck-text";
import { unsupportedCards, type UnsupportedCard } from "./rules-support";

export type ImportSectionId =
  "legend" | "champion" | "mainDeck" | "runes" | "battlefields" | "sideboard";

/** Uma carta reconhecida da lista, já casada com o catálogo (nome canônico). */
export interface ImportCardRow {
  readonly name: string;
  readonly count: number;
  readonly imageUrl: string | null;
  /** Arte horizontal (Battlefield). */
  readonly landscape: boolean;
  readonly state: "recognized";
}

export interface ImportCardSection {
  readonly id: ImportSectionId;
  readonly label: string;
  readonly rows: readonly ImportCardRow[];
}

/** Uma linha do texto que não virou carta: nome desconhecido ou ambíguo. */
export interface ImportUnrecognized {
  readonly line: number;
  readonly text: string;
  readonly reason: "unknown" | "ambiguous";
  /** Inglês, a mensagem do aviso (já começa com "Line N:"). */
  readonly message: string;
}

export interface DeckImportPreview {
  /** As cartas lidas, por seção, na ordem da lista; seções vazias ficam de fora (#734). */
  readonly cards: readonly ImportCardSection[];
  /** As linhas que não casaram com nenhuma carta, para destacar na prévia (#734). */
  readonly unrecognized: readonly ImportUnrecognized[];
  readonly list: DeckList;
  /** Avisos por linha do texto (a mensagem já começa com "Line N:"). */
  readonly warnings: readonly DeckTextWarning[];
  /** Os avisos que apontam uma linha: é o que a tela chama de "lines skipped" (#714). */
  readonly lineWarnings: readonly DeckTextWarning[];
  /** Avisos sobre a lista toda (sem Legend, campeão inferido...): não são linhas ignoradas. */
  readonly listNotes: readonly DeckTextWarning[];
  /** Problemas de legalidade; só existem quando há Legend e Chosen Champion. */
  readonly issues: readonly DeckIssue[];
  readonly counts: DeckCounts;
  /** Cartas sem script de regras, para avisar antes de salvar (não bloqueia). */
  readonly unsupported: readonly UnsupportedCard[];
  /** Há Legend e Chosen Champion: dá para salvar (ilegal vira rascunho). */
  readonly ready: boolean;
  /** O texto é só espaço: nada a mostrar. */
  readonly empty: boolean;
}

const norm = (name: string) => name.toLocaleLowerCase("en-US");

function importCards(
  list: DeckList,
  catalog: readonly CatalogCard[],
): readonly ImportCardSection[] {
  const byName = new Map(catalog.map((card) => [norm(card.name), card]));
  const row = (name: string, count: number): ImportCardRow => {
    const card = byName.get(norm(name));
    return {
      name,
      count,
      imageUrl: card?.imageUrl ?? null,
      landscape: card?.type === "battlefield",
      state: "recognized",
    };
  };
  const battlefields = new Map<string, number>();
  for (const name of list.battlefields) battlefields.set(name, (battlefields.get(name) ?? 0) + 1);
  const sections: ImportCardSection[] = [
    { id: "legend", label: "Legend", rows: list.legend === "" ? [] : [row(list.legend, 1)] },
    {
      id: "champion",
      label: "Chosen Champion",
      rows: list.champion === "" ? [] : [row(list.champion, 1)],
    },
    { id: "mainDeck", label: "Main Deck", rows: list.mainDeck.map((e) => row(e.name, e.count)) },
    { id: "runes", label: "Runes", rows: list.runes.map((e) => row(e.name, e.count)) },
    {
      id: "battlefields",
      label: "Battlefields",
      rows: [...battlefields].map(([name, count]) => row(name, count)),
    },
    {
      id: "sideboard",
      label: "Sideboard",
      rows: (list.sideboard ?? []).map((e) => row(e.name, e.count)),
    },
  ];
  return sections.filter((section) => section.rows.length > 0);
}

export function previewDeckImport(
  text: string,
  catalog: readonly CatalogCard[] = getCardCatalog(),
): DeckImportPreview {
  const { list, warnings } = parseDeckText(text, catalog);
  const ready = list.legend !== "" && list.champion !== "";
  return {
    cards: importCards(list, catalog),
    unrecognized: warnings.flatMap((w) =>
      w.line !== null && w.reason !== undefined
        ? [{ line: w.line, text: w.text ?? "", reason: w.reason, message: w.message }]
        : [],
    ),
    list,
    warnings,
    lineWarnings: warnings.filter((w) => w.line !== null),
    listNotes: warnings.filter((w) => w.line === null),
    issues: ready ? validateDeck(list, catalog) : [],
    counts: deckCounts(list),
    unsupported: unsupportedCards(list, catalog),
    ready,
    empty: text.trim() === "",
  };
}

/** `Annie – Dark Child` → `annie-dark-child.txt`; nunca vazio nem com caminho. */
export function deckFileName(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug === "" ? "deck" : slug}.txt`;
}
