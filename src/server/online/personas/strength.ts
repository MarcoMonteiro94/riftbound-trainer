/**
 * Quem enfrenta pessoas (#1501), pela força medida contra a heurística padrão sem ruído.
 *
 * A tabela (`persona-strength.json`) sai de `pnpm personas:strength`: atualizar é trocar o
 * arquivo. `personas` mede cada persona no deck do catálogo com os pesos do estilo sem ruído;
 * `decks`, os pesos padrão em cada deck, para quem trocou de deck. O arquivo lista os ids, então
 * só o servidor o importa: nunca o código que vai para o navegador.
 */

import { z } from "zod";
import table from "@/lib/sim/ai/data/persona-strength.json";
import type { Persona } from "./catalog";

const score = {
  games: z.number().int().nonnegative(),
  wins: z.number().int().nonnegative(),
  winRate: z.number().min(0).max(1),
  low: z.number().min(0).max(1),
  high: z.number().min(0).max(1),
};

const StrengthTableSchema = z.object({
  version: z.literal(1),
  commit: z.string(),
  measuredAt: z.string(),
  opponent: z.literal("heuristic-clean"),
  personas: z.array(z.object({ id: z.string(), deckId: z.string(), ...score })),
  decks: z.array(z.object({ deckId: z.string(), ...score })),
  strong: z.array(z.string()),
});

export const PERSONA_STRENGTH = StrengthTableSchema.parse(table);

const byPersona = new Map(PERSONA_STRENGTH.personas.map((row) => [row.id, row]));
const byDeck = new Map(PERSONA_STRENGTH.decks.map((row) => [row.deckId, row.winRate]));

/** Quantos decks o grupo que enfrenta pessoas cobre, no mínimo. */
export const STRONG_DECKS = 4;

/** A persona foi medida (com o estilo dela) neste deck? */
export function measuredOnDeck(personaId: string, deckId: string): boolean {
  return byPersona.get(personaId)?.deckId === deckId;
}

/** Taxa medida da persona com o deck. */
export function strengthOf(personaId: string, deckId: string): number {
  const own = byPersona.get(personaId);
  return own?.deckId === deckId ? own.winRate : (byDeck.get(deckId) ?? 0);
}

/**
 * Entre as `available`, as do grupo forte: taxa a partir da melhor do 4º deck mais forte de
 * quem está no `field`, o que cobre 4 decks. Sem nenhuma do grupo, a mais forte que sobrar: a
 * pessoa nunca fica sem adversário.
 */
export function strongestPersonas(
  available: readonly Persona[],
  deckOf: (persona: Persona) => string,
  field: readonly Persona[],
): readonly Persona[] {
  const rate = (persona: Persona): number => strengthOf(persona.id, deckOf(persona));
  const bestOfDeck = new Map<string, number>();
  for (const persona of field) {
    const deckId = deckOf(persona);
    bestOfDeck.set(deckId, Math.max(bestOfDeck.get(deckId) ?? 0, rate(persona)));
  }
  const best = [...bestOfDeck.values()].sort((a, b) => b - a);
  const floor = best[Math.min(STRONG_DECKS, best.length) - 1] ?? 0;
  const strong = available.filter((persona) => rate(persona) >= floor);
  if (strong.length > 0) return strong;
  const next = Math.max(...available.map(rate));
  return available.filter((persona) => rate(persona) === next);
}
