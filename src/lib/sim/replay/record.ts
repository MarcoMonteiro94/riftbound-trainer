/**
 * Monta o registro de um replay. Os hashes intermediários vêm de refazer a
 * partida; quem chama passa `pause` para devolver o loop entre blocos (o
 * servidor e o navegador não podem travar no fim da partida).
 */

import { applyIntent } from "@/lib/sim/engine/apply-intent";
import { createGame } from "@/lib/sim/engine/create-game";
import { hashState, hashValue } from "@/lib/sim/engine/hash";
import type { IntentInput } from "@/lib/sim/engine/intents";
import { DEFAULT_RULES } from "@/lib/sim/engine/rules";
import type { GameConfigInput } from "@/lib/sim/engine/config";
import type { CardDefinitionMap } from "@/lib/sim/engine";
import { REPLAY_FORMAT_VERSION, type MatchReplay, type ReplayCheckpoint } from "./format";

export const REPLAY_CHECKPOINT_EVERY = 25;
/** Jogadas refeitas entre duas pausas: blocos curtos no loop do servidor WS. */
const PAUSE_EVERY = 5;

export interface ReplayRecordInput {
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
  readonly players: MatchReplay["players"];
  readonly deckLists: MatchReplay["deckLists"];
  readonly cosmetics?: MatchReplay["cosmetics"];
  readonly cardArts?: MatchReplay["cardArts"];
  /** Só as jogadas que valeram: Undo remove, Redo devolve. */
  readonly intents: readonly IntentInput[];
  readonly engineVersion: string;
  /** O hash do estado que a partida mostrou; sem ele, o do estado refeito. */
  readonly finalHash?: string;
  readonly pause?: () => Promise<void>;
}

export async function createMatchReplay(input: ReplayRecordInput): Promise<MatchReplay> {
  // Cópias antes da primeira pausa: a sessão pode andar enquanto calculamos.
  const intents = [...input.intents];
  let state = createGame(input.config, input.defs, DEFAULT_RULES);
  const checkpoints: ReplayCheckpoint[] = [{ step: 0, hash: hashState(state) }];
  for (const [index, intent] of intents.entries()) {
    // As jogadas são as canônicas que a própria partida já aceitou.
    state = applyIntent(state, intent, input.defs, DEFAULT_RULES, { trusted: true }).state;
    const step = index + 1;
    if (step % REPLAY_CHECKPOINT_EVERY === 0) {
      checkpoints.push({ step, hash: hashState(state) });
    }
    if (step % PAUSE_EVERY === 0) await input.pause?.();
  }
  return {
    v: REPLAY_FORMAT_VERSION,
    config: input.config as MatchReplay["config"],
    players: input.players,
    deckLists: input.deckLists,
    cosmetics: input.cosmetics ?? null,
    cardArts: input.cardArts ?? null,
    intents,
    defsHash: hashValue(input.defs),
    finalHash: input.finalHash ?? hashState(state),
    engineVersion: input.engineVersion,
    checkpoints,
  };
}
