/**
 * Invariantes que continuam valendo quando as regras mudam (#1313): os
 * filtros de operação de `effect-filters.ts` não podem mudar nenhuma leitura
 * do estado, e `markReadOnly` não pode mudar o que é lido. Seis partidas
 * deterministas (3 de torneio e 3 de `catalogDeck`) são amostradas a cada 10
 * passos; qualquer operação nova fora de um filtro aparece na comparação com
 * a lista completa de efeitos.
 */

import { describe, expect, it } from "vitest";
import { botInput, botRng, randomBot } from "@/lib/sim/ai";
import {
  STARTER_DECKS,
  TOURNAMENT_DECKS,
  catalogDeck,
  catalogMatch,
  deckableLegendNames,
  starterDeckConfig,
  starterDefinitions,
  tournamentDeckConfig,
  tournamentDeckDefinitions,
  type StarterDeck,
  type TournamentDeck,
} from "@/lib/sim/cards";
import {
  additionalCostEffects,
  allEffects,
  applyIntent,
  chainItemId,
  createGame,
  DEFAULT_RULES,
  getMight,
  keywordCostEffects,
  keywordsOf,
  legalIntents,
  printedCost,
  SEATS,
  tagsOf,
  totalCost,
  type CardDefinitionMap,
  type CardInstanceId,
  type ChainItem,
  type ContinuousEffect,
  type GameConfigInput,
  type GameState,
} from "@/lib/sim/engine";
import { COST_EFFECTS, type EffectOpFilter } from "@/lib/sim/engine/effect-filters";
import * as effectFilters from "@/lib/sim/engine/effect-filters";
import { markReadOnly } from "@/lib/sim/engine/readable";

const PROVIDERS = DEFAULT_RULES.effectProviders;
const TRUSTED = { trusted: true } as const;
const SAMPLE_EVERY = 10;
const MAX_STEPS = 400;

function isEffectFilter(value: unknown): value is EffectOpFilter {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as { accepts?: unknown; key?: unknown };
  return typeof candidate.accepts === "function" && typeof candidate.key === "string";
}

const FILTERS: readonly [string, EffectOpFilter][] = Object.entries(effectFilters)
  .filter((entry): entry is [string, EffectOpFilter] => isEffectFilter(entry[1]))
  .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

interface SampleGame {
  readonly name: string;
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
  readonly botSeed: number;
}

function sampleGames(): SampleGame[] {
  const games: SampleGame[] = [];
  for (let index = 0; index < 3; index += 1) {
    const tournament = TOURNAMENT_DECKS[
      index % TOURNAMENT_DECKS.length
    ]! as unknown as TournamentDeck;
    const starter = STARTER_DECKS[index % STARTER_DECKS.length]! as unknown as StarterDeck;
    const seed = 8100 + index;
    const defs = {
      ...starterDefinitions(),
      ...tournamentDeckDefinitions(tournament),
    } as CardDefinitionMap;
    games.push({
      name: `tournament-${index}`,
      botSeed: seed,
      defs,
      config: {
        mode: "duel",
        format: "constructed",
        seed,
        players: {
          p1: tournamentDeckConfig(tournament),
          p2: starterDeckConfig(starter),
        },
      } as GameConfigInput,
    });
  }
  const legends = deckableLegendNames();
  for (let index = 0; index < 3; index += 1) {
    const seed = 8200 + index;
    const first = catalogDeck(legends[(index * 2) % legends.length]!, seed);
    const second = catalogDeck(legends[(index * 2 + 1) % legends.length]!, seed + 1);
    const { config, defs } = catalogMatch(seed, first, second);
    games.push({ name: `catalogDeck-${index}`, botSeed: seed, defs, config });
  }
  return games;
}

function boardCardIds(state: GameState): CardInstanceId[] {
  const ids = new Set<CardInstanceId>();
  for (const seat of SEATS) {
    for (const id of state.players[seat].base) ids.add(id);
    for (const id of state.players[seat].legendZone) ids.add(id);
  }
  for (const field of state.battlefields) {
    ids.add(field.card);
    for (const id of field.units) ids.add(id);
    for (const id of field.gear) ids.add(id);
  }
  return [...ids];
}

function expectFiltersMatchFull(state: GameState, defs: CardDefinitionMap, label: string): void {
  const full = allEffects(state, defs, PROVIDERS);
  for (const [name, filter] of FILTERS) {
    const filtered = allEffects(state, defs, PROVIDERS, filter);
    const expected = full.filter((effect) => filter.accepts(effect.op.kind));
    expect(filtered, `${label}: filtro ${name}`).toEqual(expected);
  }
}

function expectMarkedReadsEqualPlain(
  state: GameState,
  defs: CardDefinitionMap,
  label: string,
): void {
  const plain = structuredClone(state) as GameState;
  const marked = markReadOnly(structuredClone(state) as GameState);
  expect(
    Object.isFrozen(marked),
    `${label}: markReadOnly deve exercitar o caminho não congelado`,
  ).toBe(false);
  const read = (current: GameState) => ({
    full: allEffects(current, defs, PROVIDERS),
    filtered: Object.fromEntries(
      FILTERS.map(([name, filter]) => [name, allEffects(current, defs, PROVIDERS, filter)]),
    ),
    legal: SEATS.map((seat) => legalIntents(current, seat, defs, DEFAULT_RULES, TRUSTED)),
  });
  expect(read(marked), `${label}: estado marcado x cópia sem marca`).toEqual(read(plain));
}

function cardCostWith(
  state: GameState,
  defs: CardDefinitionMap,
  id: CardInstanceId,
  def: NonNullable<CardDefinitionMap[string]>,
  effects: readonly ContinuousEffect[],
): ReturnType<typeof totalCost> {
  const card = state.cards[id]!;
  const item: ChainItem = {
    id: chainItemId("filter-check"),
    kind: "card",
    controller: card.controller,
    status: "pending",
    sourceId: id,
    payload: {
      type: def.type === "spell" ? "playSpell" : def.type === "gear" ? "playGear" : "playUnit",
    },
  };
  const baseCost = printedCost(def);
  const pool = [
    ...effects,
    ...keywordCostEffects(state, item, defs, PROVIDERS, effects),
    ...additionalCostEffects(state, item, defs, PROVIDERS),
  ];
  return totalCost(state, item, { baseCost }, pool, { defs, providers: PROVIDERS });
}

function expectBoardReadsMatchFull(state: GameState, defs: CardDefinitionMap, label: string): void {
  const full = allEffects(state, defs, PROVIDERS);
  const filtered = allEffects(state, defs, PROVIDERS, COST_EFFECTS);
  for (const id of boardCardIds(state)) {
    const card = state.cards[id];
    if (card === undefined) continue;
    const def = defs[card.defId];
    if (def === undefined) continue;
    expect(getMight(state, defs, id, PROVIDERS), `${label}: Might de ${id}`).toBe(
      getMight(state, defs, id, PROVIDERS, full),
    );
    expect(keywordsOf(state, defs, id, PROVIDERS), `${label}: keywords de ${id}`).toEqual(
      keywordsOf(state, defs, id, PROVIDERS, full),
    );
    expect(tagsOf(state, defs, id, PROVIDERS), `${label}: tags de ${id}`).toEqual(
      tagsOf(state, defs, id, PROVIDERS, full),
    );
    expect(cardCostWith(state, defs, id, def, filtered), `${label}: custo de ${id}`).toEqual(
      cardCostWith(state, defs, id, def, full),
    );
  }
}

function expectTrustedLegalMatchesNormal(
  state: GameState,
  defs: CardDefinitionMap,
  label: string,
): void {
  const copy = structuredClone(state) as GameState;
  for (const seat of SEATS) {
    const trusted = legalIntents(copy, seat, defs, DEFAULT_RULES, TRUSTED);
    const normal = legalIntents(copy, seat, defs, DEFAULT_RULES);
    expect(trusted, `${label}: legalIntents trusted de ${seat}`).toEqual(normal);
  }
}

function checkState(state: GameState, game: SampleGame, step: number): void {
  const label = `${game.name} passo ${step}`;
  expectFiltersMatchFull(state, game.defs, label);
  expectBoardReadsMatchFull(state, game.defs, label);
  expectMarkedReadsEqualPlain(state, game.defs, label);
  expectTrustedLegalMatchesNormal(state, game.defs, label);
}

describe("invariantes dos filtros de efeitos e markReadOnly (#1313)", () => {
  it("6 partidas deterministas amostradas a cada 10 passos preservam todas as leituras", () => {
    expect(FILTERS.length).toBeGreaterThan(0);
    for (const game of sampleGames()) {
      let state = createGame(game.config, game.defs, DEFAULT_RULES);
      let steps = 0;
      checkState(state, game, 0);
      while (state.status.kind !== "finished" && steps < MAX_STEPS) {
        let seat: (typeof SEATS)[number] | undefined;
        let legal: ReturnType<typeof legalIntents> | undefined;
        for (const candidate of SEATS) {
          const list = legalIntents(state, candidate, game.defs, DEFAULT_RULES, TRUSTED);
          if (list.some((intent) => intent.type !== "concede")) {
            seat = candidate;
            legal = list;
            break;
          }
        }
        if (seat === undefined || legal === undefined) break;
        const input = botInput(state, seat, game.defs, {
          rng: botRng(game.botSeed, seat, state.seq),
          legal,
          rules: DEFAULT_RULES,
        });
        const choice = randomBot.choose(input);
        state = applyIntent(state, choice, game.defs, DEFAULT_RULES, TRUSTED).state;
        steps += 1;
        if (steps % SAMPLE_EVERY === 0) checkState(state, game, steps);
      }
      if (steps > 0 && steps % SAMPLE_EVERY !== 0) checkState(state, game, steps);
      expect(steps, `${game.name}: nenhum passo jogado`).toBeGreaterThan(0);
    }
  }, 30_000);
});
