/**
 * Erro das personas (#1318): a habilidade 0..100 e a prática com o deck viram
 * a chance de uma jogada errada (uma jogada pela heurística com ruído alto, no
 * lugar do planejador de turno). Deck novo começa com mais erro, que cai com
 * as partidas jogadas com ele; é isso que faz a persona piorar e se recuperar.
 *
 * Puro: o sorteio do erro é determinístico (ver `planner-player.ts`).
 */

import type { Persona } from "./catalog";

/** Amplitude máxima do ruído da heurística (a mesma da escala dos níveis). */
export const MAX_PERSONA_NOISE = 20;
/** Chance de erro por jogada da habilidade 0 (a 100 fica em 0). */
export const SKILL_MAX_ERROR = 0.6;
/** Chance de erro a mais no primeiro jogo com um deck novo. */
export const PRACTICE_MAX_ERROR = 0.2;
/** Partidas com o deck até a prática não atrapalhar mais. */
export const PRACTICE_GAMES = 30;
/** Teto: mesmo a pior persona acerta a maioria das jogadas óbvias. */
export const MAX_ERROR_RATE = 0.9;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function personaSkillErrorRate(persona: Persona): number {
  return ((100 - clamp(persona.skill, 0, 100)) / 100) * SKILL_MAX_ERROR;
}

/** Erro a mais por falta de prática; cai em linha até zero em `PRACTICE_GAMES`. */
export function personaPracticeError(deckGames: number): number {
  const games = Number.isFinite(deckGames) ? Math.max(0, deckGames) : 0;
  return PRACTICE_MAX_ERROR * Math.max(0, 1 - games / PRACTICE_GAMES);
}

/** Chance de erro por jogada: habilidade + prática com o deck. */
export function personaErrorRate(persona: Persona, practiceGames: number): number {
  return Math.min(
    MAX_ERROR_RATE,
    personaSkillErrorRate(persona) + personaPracticeError(practiceGames),
  );
}
