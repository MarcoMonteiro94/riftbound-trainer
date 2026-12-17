/**
 * Único vocabulário de suporte de regras na UI (#668): biblioteca, filtro,
 * lista de decks e editor usam estes textos.
 */
export const SUPPORT_READY = "Trainer-ready";
export const SUPPORT_MISSING = "No rules script";
export const SUPPORT_DECK_MISSING = "Not trainer-ready";

export function deckSupportSummary(unsupportedMain: number, mainSize: number): string {
  return unsupportedMain > 0
    ? `${unsupportedMain} of ${mainSize} cards not trainer-ready`
    : SUPPORT_READY;
}
