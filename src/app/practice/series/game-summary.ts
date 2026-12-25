/**
 * O que a janela entre jogos diz sobre o jogo que acabou (#1488), igual para a
 * série online e a contra o bot (#1498).
 */

import { findCatalogCard } from "@/lib/sim/cards";
import type { LogEntry } from "@/lib/sim/client";
import type { CardDefinitionMap, GameState } from "@/lib/sim/engine";
import { endReason } from "../match-lifecycle";

export function gameReason(
  state: GameState,
  log: readonly LogEntry[],
  outcome: "won" | "lost" | "draw",
  opponentName: string,
): string {
  const conceded = state.status.kind === "finished" && state.status.reason === "concede";
  if (conceded) {
    if (outcome !== "won") return "You conceded.";
    return opponentName === "Bot" ? "Bot conceded." : "Your opponent conceded.";
  }
  if (state.status.kind === "finished" && endReason(state, log) === "Victory Score reached") {
    return `${outcome === "won" ? "You" : opponentName} reached ${state.victoryScore} points.`;
  }
  return `${endReason(state, log)}.`;
}

export function gameBattlefields(state: GameState, defs: CardDefinitionMap) {
  return state.battlefields.flatMap((battlefield) => {
    const id = state.cards[battlefield.card]?.defId;
    const name = id === undefined ? undefined : defs[id]?.name;
    return name === undefined ? [] : [{ name, imageUrl: findCatalogCard(name)?.imageUrl ?? null }];
  });
}
