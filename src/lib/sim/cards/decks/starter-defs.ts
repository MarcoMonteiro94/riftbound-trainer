/**
 * O que o client e o bot consomem para jogar os dois decks iniciais com as
 * cartas de verdade (#106): configuração da partida, definições (com os
 * scripts já aplicados por `toCardDefinition`) e as regras do engine.
 */

import { DEFAULT_RULES } from "@/lib/sim/engine";
import type { CardDefinitionMap, EngineRules, GameConfigInput } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import type { ScriptMap } from "@/lib/sim/scripts";
import { starterConfig, starterDefinitionMap, STARTER_DECKS } from "./starters";

/** Definição de toda carta distinta dos dois decks (mais os tokens), por id. */
export function starterDefinitions(): CardDefinitionMap {
  return starterDefinitionMap();
}

/** Os scripts das cartas dos dois decks, por nome canônico. */
export function starterScripts(): ScriptMap {
  const scripts: Record<string, ScriptMap[string]> = {};
  for (const deck of STARTER_DECKS) {
    const names = [
      deck.legend,
      deck.champion,
      ...deck.mainDeck.map((entry) => entry.name),
      ...deck.runes.map((entry) => entry.name),
      ...deck.battlefields,
    ];
    for (const name of names) {
      if (Object.hasOwn(CARD_SCRIPTS, name)) scripts[name] = CARD_SCRIPTS[name]!;
    }
  }
  return scripts;
}

export interface StarterMatchSetup {
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
  readonly rules: EngineRules;
}

/** Annie × Garen pronta para `createGame`/`playMatch`/`replay` com a `seed`. */
export function starterMatchSetup(seed: number): StarterMatchSetup {
  return { config: starterConfig(seed), defs: starterDefinitions(), rules: DEFAULT_RULES };
}
