/**
 * Quem enfrenta pessoas (#1501). Contra pessoa todas as personas jogam com o mesmo jogador
 * sem erro (`strongPersonaPlayer`), então a força medida de persona + deck é a do deck.
 *
 * `DECK_STRENGTH` é a % de vitórias de cada deck de torneio com esse jogador nos dois lados,
 * contra os outros 7 decks (336 partidas por deck, seed 1501, IC95% de ±5,4 pontos). É
 * provisória: refazer com `pnpm personas:deck-strength` quando a heurística ou os decks mudarem.
 */

import type { Persona } from "./catalog";

export const DECK_STRENGTH: Readonly<Record<string, number>> = Object.freeze({
  "kennen-heart-of-the-tempest": 58.6,
  "sett-the-boss": 57.7,
  "fiora-grand-duelist": 54.8,
  "azir-emperor-of-the-sands": 54.2,
  "irelia-blade-dancer": 48.5,
  "reksai-void-burrower": 48.5,
  "diana-scorn-of-the-moon": 39.3,
  "nasus-curator-of-the-sands": 38.4,
});

/** Quantos decks formam o grupo que enfrenta pessoas. */
export const STRONG_DECKS = 4;

export function deckStrength(deckId: string): number {
  return DECK_STRENGTH[deckId] ?? 0;
}

/**
 * Entre as `available`, as que jogam um dos `STRONG_DECKS` decks mais fortes de quem está no
 * `field`. Sem nenhuma do grupo, as do deck mais forte que sobrar: a pessoa nunca fica sem
 * adversário.
 */
export function strongestPersonas(
  available: readonly Persona[],
  deckOf: (persona: Persona) => string,
  field: readonly Persona[],
): readonly Persona[] {
  const decks = [...new Set(field.map(deckOf))].sort((a, b) => deckStrength(b) - deckStrength(a));
  const group = new Set(decks.slice(0, STRONG_DECKS));
  const strong = available.filter((persona) => group.has(deckOf(persona)));
  if (strong.length > 0) return strong;
  for (const deck of decks.slice(STRONG_DECKS)) {
    const next = available.filter((persona) => deckOf(persona) === deck);
    if (next.length > 0) return next;
  }
  return available;
}
