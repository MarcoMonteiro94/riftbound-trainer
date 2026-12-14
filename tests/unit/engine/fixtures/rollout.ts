/**
 * Partidas `randomBot` × `randomBot` e os estados fixos do benchmark do
 * `legalIntents` (#126). Tudo determinista: o mesmo seed dá a mesma partida.
 */

import { botRng } from "@/lib/sim/ai";
import {
  applyIntent,
  createGame,
  legalIntents,
  nextInt,
  SEATS,
  type CardDefinitionMap,
  type GameConfigInput,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DECK_DEFS, duelConfigF2 } from "@/lib/sim/client/fixtures/decks";
import { SCRIPTED_DEFS, scriptedDuelConfig } from "@/lib/sim/client/fixtures/scripted-decks";

export interface RolloutStep {
  readonly state: GameState;
  /** O assento que age (o único com um intent além de `concede`). */
  readonly seat: Seat;
  /** `legalIntents` do assento que age. */
  readonly legal: readonly IntentInput[];
  /** O intent que o bot escolheu. */
  readonly pick: IntentInput;
}

/**
 * Joga uma partida com `randomBot` nos dois assentos e chama `onStep` a cada
 * passo, com o estado antes do intent. Para em `maxSteps` ou no fim do jogo.
 */
export function playRandom(
  config: GameConfigInput,
  defs: CardDefinitionMap,
  botSeed: number,
  maxSteps: number,
  onStep: (step: RolloutStep) => void,
  /** `legalIntents` com o caminho rápido (o padrão é o normal). */
  trusted = false,
): GameState {
  let state = createGame(config, defs);
  for (let i = 0; i < maxSteps && state.status.kind !== "finished"; i++) {
    const legal = SEATS.map((seat) => ({
      seat,
      intents: legalIntents(state, seat, defs, undefined, { trusted }),
    }));
    const acting = legal.find(({ intents }) => intents.some((it) => it.type !== "concede"))!;
    // Como o `randomBot`: um intent legal uniforme, sem `concede` enquanto houver outro.
    const options = acting.intents.filter((intent) => intent.type !== "concede");
    const pool = options.length > 0 ? options : acting.intents;
    const rng = botRng(botSeed, acting.seat, state.seq);
    const pick = pool[nextInt(rng, pool.length).value]!;
    onStep({ state, seat: acting.seat, legal: acting.intents, pick });
    state = applyIntent(state, pick, defs).state;
  }
  return state;
}

export const ROLLOUT_STATE_NAMES = [
  "turn start",
  "main, full hand",
  "showdown",
  "pending decision",
] as const;
export type RolloutStateName = (typeof ROLLOUT_STATE_NAMES)[number];

export interface RolloutState {
  readonly name: RolloutStateName;
  readonly state: GameState;
  readonly seat: Seat;
}

/** Os estados fixos do benchmark, achados numa partida scriptada de seed fixo. */
export function rolloutStates(): { defs: CardDefinitionMap; states: RolloutState[] } {
  const defs = SCRIPTED_DEFS;
  const found = new Map<RolloutStateName, RolloutState>();
  let bestLegal = -1;
  for (const seed of [11, 12, 13, 14, 15, 16]) {
    const onStep = ({ state, seat, legal }: RolloutStep) => {
      const mine = state.players[seat];
      const quiet = state.chain.items.length === 0 && state.showdown === null;
      const set = (name: RolloutStateName) => {
        if (!found.has(name)) found.set(name, { name, state, seat });
      };
      if (state.pendingDecision !== null) set("pending decision");
      else if (state.showdown !== null) set("showdown");
      else if (state.turn.phase === "main" && quiet && state.turn.turnPlayer === seat) {
        if (state.turn.number >= 3) set("turn start");
        // A mão cheia com mais intents legais: o pior caso para o `legalIntents`.
        if (mine.hand.length >= 5 && legal.length > bestLegal) {
          bestLegal = legal.length;
          found.set("main, full hand", { name: "main, full hand", state, seat });
        }
      }
    };
    playRandom(scriptedDuelConfig(seed), defs, seed, 400, onStep, true);
  }
  return { defs, states: ROLLOUT_STATE_NAMES.map((name) => found.get(name)!) };
}

export { DECK_DEFS, duelConfigF2 };
