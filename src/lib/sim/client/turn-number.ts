/**
 * A numeração de turnos que o jogador lê (#759, #773): quantos turnos o Turn Player já
 * começou, não o contador global (que conta os dois assentos). Painel, chip, log e tela de
 * fim de jogo usam o mesmo número: "Turn 4 · You" e "Turn 4 · Bot" são dois turnos.
 */

import type { GameEvent, GameState, Seat } from "@/lib/sim/engine";

/** O turno do Turn Player; sem `turnsStarted` (estado parcial) cai no número global. */
export function playerTurnNumber(turn: GameState["turn"]): number {
  return turn.turnsStarted?.[turn.turnPlayer] ?? turn.number;
}

/**
 * O número por jogador de cada `turnStarted` de `events` (na ordem), dado o estado depois
 * deles: o último evento de um assento leva a contagem atual do assento, os anteriores
 * contam para trás. Sem `turnsStarted`, o número global do evento.
 */
export function playerTurnNumbers(
  events: readonly GameEvent[],
  turn: GameState["turn"],
): ReadonlyMap<GameEvent, number> {
  const started = events.filter((event) => event.kind === "turnStarted");
  const remaining: Record<Seat, number> = { p1: 0, p2: 0 };
  for (const event of started) remaining[event.turnPlayer] += 1;
  const numbers = new Map<GameEvent, number>();
  for (const event of started) {
    const total = turn.turnsStarted?.[event.turnPlayer];
    const own = total === undefined ? 0 : total - remaining[event.turnPlayer] + 1;
    // A state that does not count these events (a stale view) falls back to the global number.
    numbers.set(event, own >= 1 ? own : event.number);
    remaining[event.turnPlayer] -= 1;
  }
  return numbers;
}
