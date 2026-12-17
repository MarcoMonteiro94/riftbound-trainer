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

export interface DeckImportPreview {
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

export function previewDeckImport(
  text: string,
  catalog: readonly CatalogCard[] = getCardCatalog(),
): DeckImportPreview {
  const { list, warnings } = parseDeckText(text, catalog);
  const ready = list.legend !== "" && list.champion !== "";
  return {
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
