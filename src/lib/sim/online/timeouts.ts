/**
 * Timeouts do servidor online (F7 D6, seção 5.2/9 de docs/online-architecture.md).
 *
 * `chooseTimeoutIntent` é determinística e devolve sempre uma intenção legal
 * de `legalIntents` (nunca `concede`), ou `null` quando a partida acabou ou só
 * resta conceder. Relógio e timers são do `RoomManager` (I2/I6), não daqui.
 */

import {
  DEFAULT_RULES,
  legalIntents,
  type CardDefinitionMap,
  type EngineRules,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";

export interface TimeoutPolicy {
  /** Deadline per action point of a connected seat. */
  readonly actionTimeoutMs: number;
  /** Grace period after a seat disconnects before it concedes. */
  readonly disconnectGraceMs: number;
}

export const DEFAULT_TIMEOUT_POLICY: TimeoutPolicy = {
  actionTimeoutMs: 120_000,
  disconnectGraceMs: 90_000,
};

/**
 * The deterministic intent the server applies when `seat`'s action clock
 * expires. Order: `passPriority` > `passFocus` > `endTurn` > empty `mulligan`
 * > `chooseTurnOrder` ("first" if legal) > `startGame` > `chooseBattlefield`
 * (first legal index) > `decide` (first legal candidate) > first remaining
 * legal candidate. Never `concede`; `null` once the game is over or no
 * non-concede intent is legal.
 */
export function chooseTimeoutIntent(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules = DEFAULT_RULES,
): IntentInput | null {
  if (state.status.kind === "finished") return null;
  const legal = legalIntents(state, seat, defs, rules).filter(
    (intent) => intent.type !== "concede",
  );
  if (legal.length === 0) return null;

  const passPriority = legal.find((intent) => intent.type === "passPriority");
  if (passPriority !== undefined) return passPriority;

  const passFocus = legal.find((intent) => intent.type === "passFocus");
  if (passFocus !== undefined) return passFocus;

  const endTurn = legal.find((intent) => intent.type === "endTurn");
  if (endTurn !== undefined) return endTurn;

  const keepHand = legal.find(
    (intent) => intent.type === "mulligan" && intent.cardIds.length === 0,
  );
  if (keepHand !== undefined) return keepHand;

  const chooseTurnOrder =
    legal.find((intent) => intent.type === "chooseTurnOrder" && intent.order === "first") ??
    legal.find((intent) => intent.type === "chooseTurnOrder");
  if (chooseTurnOrder !== undefined) return chooseTurnOrder;

  const startGame = legal.find((intent) => intent.type === "startGame");
  if (startGame !== undefined) return startGame;

  const battlefields = legal.filter((intent) => intent.type === "chooseBattlefield");
  if (battlefields.length > 0) {
    return battlefields.reduce((best, candidate) =>
      candidate.index < best.index ? candidate : best,
    );
  }

  const decide = legal.find((intent) => intent.type === "decide");
  if (decide !== undefined) return decide;

  return legal[0]!;
}
