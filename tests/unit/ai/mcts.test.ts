/**
 * Bot v2 (#129): ISMCTS sobre determinizações. Os testes rápidos usam
 * orçamentos pequenos; a taxa de vitória (500 iterações, 50 partidas) fica em
 * `mcts-arena.test.ts`, que o `legalIntents` atual torna lento demais para o
 * `pnpm test` (ver o cabeçalho de lá).
 */

import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  botInput,
  botRng,
  evaluate,
  heuristicBot,
  mctsBot,
  playMatch,
  poolFromConfig,
  randomBot,
  type Bot,
  type MctsBotOptions,
} from "@/lib/sim/ai";
import {
  DEFAULT_RULES,
  SEATS,
  applyIntent,
  createGame,
  hashState,
  legalIntents,
  projectState,
  replay,
  type CardDefinitionMap,
  type GameConfigInput,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import {
  DECK_A_F2,
  DECK_B_F2,
  DECK_DEFS,
  duelConfigF2,
  withSpells,
} from "@/lib/sim/client/fixtures/decks";
import { SCRIPTED_DEFS, scriptedDuelConfig } from "@/lib/sim/client/fixtures/scripted-decks";

interface Spot {
  readonly state: GameState;
  readonly seat: Seat;
  readonly legal: readonly IntentInput[];
}

const notConcede = (intent: IntentInput) => intent.type !== "concede";

/** Joga `heuristicBot` e guarda cada estado em que o assento tem mais de um intent. */
function spots(config: GameConfigInput, defs: CardDefinitionMap, steps: number): Spot[] {
  let state = createGame(config, defs);
  const out: Spot[] = [];
  for (let n = 0; n < steps && state.status.kind !== "finished"; n++) {
    const legal = { p1: legalIntents(state, "p1", defs), p2: legalIntents(state, "p2", defs) };
    const seat = SEATS.find((s) => legal[s].some(notConcede))!;
    if (legal[seat].filter(notConcede).length > 1) out.push({ state, seat, legal: legal[seat] });
    const input = botInput(state, seat, defs, {
      rng: botRng(1, seat, state.seq),
      legal: legal[seat],
    });
    state = applyIntent(state, heuristicBot.choose(input), defs).state;
  }
  return out;
}

function optionsFor(config: GameConfigInput, defs: CardDefinitionMap, extra = {}): MctsBotOptions {
  return {
    iterations: 4,
    rolloutDepth: 3,
    pool: poolFromConfig(config),
    defs,
    ...extra,
  };
}

/** Decks cujas magias abrem uma escolha de modo (vários intents `decide`). */
const DECISION_CONFIG: GameConfigInput = {
  seed: 4,
  mode: "duel",
  players: {
    p1: withSpells(DECK_A_F2, "a-choose-mode"),
    p2: withSpells(DECK_B_F2, "b-may-draw"),
  },
};

const CONFIG = duelConfigF2(5);
const SPOTS = spots(CONFIG, DECK_DEFS, 60);
const inputOf = (spot: Spot, botSeed = 7, rules = DEFAULT_RULES) =>
  botInput(spot.state, spot.seat, DECK_DEFS, {
    rng: botRng(botSeed, spot.seat, spot.state.seq),
    legal: spot.legal,
    rules,
  });

describe("mctsBot: a legal intent, whatever the budget", () => {
  it("returns a legal non-concession intent with a single iteration", () => {
    expect(SPOTS.length).toBeGreaterThan(5);
    const bot = mctsBot({ ...optionsFor(CONFIG, DECK_DEFS), iterations: 1, rolloutDepth: 0 });
    for (const spot of SPOTS.filter((_, i) => i % 3 === 0)) {
      const input = inputOf(spot);
      const intent = bot.choose(input);
      expect(input.legal).toContain(intent);
      expect(intent.type).not.toBe("concede");
    }
  }, 120_000);

  it("rejects a budget below one iteration", () => {
    expect(() => mctsBot({ ...optionsFor(CONFIG, DECK_DEFS), iterations: 0 })).toThrow(
      /iterations/,
    );
  });

  it("answers a lone legal intent without searching and throws when nothing is legal", () => {
    const bot = mctsBot(optionsFor(CONFIG, DECK_DEFS));
    const spot = SPOTS[0]!;
    const lone: IntentInput = { type: "endTurn", seat: spot.seat };
    expect(bot.choose({ ...inputOf(spot), legal: [lone] })).toBe(lone);
    expect(() => bot.choose({ ...inputOf(spot), legal: [] })).toThrow(/no legal intent/);
  });
});

describe("mctsBot: deterministic", () => {
  it("makes the same choice from the same input, and does not mutate it", () => {
    const bot = mctsBot(optionsFor(CONFIG, DECK_DEFS, { iterations: 6 }));
    for (const spot of SPOTS.filter((_, i) => i % 6 === 0)) {
      const input = inputOf(spot);
      const before = JSON.stringify(input);
      const first = bot.choose(input);
      expect(JSON.stringify(input)).toBe(before);
      expect(bot.choose(inputOf(spot))).toEqual(first);
    }
  }, 120_000);

  it("plays the same whole match twice and the log replays", () => {
    const config = scriptedDuelConfig(3);
    const play = () => {
      const bot = mctsBot(optionsFor(config, SCRIPTED_DEFS, { iterations: 3, rolloutDepth: 2 }));
      return playMatch(
        config,
        SCRIPTED_DEFS,
        { p1: bot, p2: heuristicBot },
        { maxSteps: 30, botSeed: 9 },
      );
    };
    const first = play();
    expect(first.steps).toBe(30);
    expect(play().log).toEqual(first.log);
    expect(hashState(replay(config, first.log, SCRIPTED_DEFS).state)).toBe(hashState(first.state));
  }, 180_000);
});

describe("mctsBot: decisions inside the search", () => {
  it("plays through pending decisions that the simulation itself opens, and the log replays", () => {
    const bot = mctsBot(optionsFor(DECISION_CONFIG, DECK_DEFS, { iterations: 3, rolloutDepth: 4 }));
    const result = playMatch(
      DECISION_CONFIG,
      DECK_DEFS,
      { p1: bot, p2: bot },
      { maxSteps: 120, botSeed: 4 },
    );
    expect(result.log.some((intent) => intent.type === "decide")).toBe(true);
    expect(hashState(replay(DECISION_CONFIG, result.log, DECK_DEFS).state)).toBe(
      hashState(result.state),
    );
  }, 300_000);
});

describe("mctsBot: no cheating", () => {
  /** O mesmo estado com uma carta da mão do oponente trocada por uma do deck dele. */
  function swapOpponentHand(state: GameState, seat: Seat): GameState | null {
    const foe = state.players[seat === "p1" ? "p2" : "p1"];
    for (const handId of foe.hand) {
      const other = foe.mainDeck.find(
        (id) => state.cards[id]!.defId !== state.cards[handId]!.defId,
      );
      if (other === undefined) continue;
      return produce(state, (draft) => {
        const hand = draft.cards[handId]!;
        const deck = draft.cards[other]!;
        [hand.defId, deck.defId] = [deck.defId, hand.defId];
      });
    }
    return null;
  }

  it("picks the same intent when only the opponent's hidden hand differs", () => {
    const bot = mctsBot(optionsFor(CONFIG, DECK_DEFS, { iterations: 8, rolloutDepth: 4 }));
    let compared = 0;
    for (const spot of SPOTS.filter((_, i) => i % 4 === 1)) {
      const twin = swapOpponentHand(spot.state, spot.seat);
      if (twin === null) continue;
      expect(hashState(twin)).not.toBe(hashState(spot.state));
      expect(projectState(twin, spot.seat)).toEqual(projectState(spot.state, spot.seat));
      const twinLegal = legalIntents(twin, spot.seat, DECK_DEFS);
      expect(twinLegal).toEqual(spot.legal);
      const real = bot.choose(inputOf(spot));
      const other = bot.choose(inputOf({ ...spot, state: twin, legal: twinLegal }));
      expect(other).toEqual(real);
      compared++;
    }
    expect(compared).toBeGreaterThan(0);
  }, 180_000);

  it("is handed the projection only: the opponent's hidden cards are placeholders", () => {
    const spot = SPOTS.find((s) => s.state.players[s.seat === "p1" ? "p2" : "p1"].hand.length > 0)!;
    const input = inputOf(spot);
    const foeHand = spot.state.players[spot.seat === "p1" ? "p2" : "p1"].hand;
    for (const id of foeHand) expect(input.view.cards[id]).toBeUndefined();
  });
});

describe("mctsBot: a mulligan", () => {
  function mulliganSpot(): Spot {
    let state = createGame(CONFIG, DECK_DEFS);
    for (let n = 0; n < 200 && state.status.kind !== "finished"; n++) {
      const legal = {
        p1: legalIntents(state, "p1", DECK_DEFS),
        p2: legalIntents(state, "p2", DECK_DEFS),
      };
      const seat = SEATS.find((s) => legal[s].some(notConcede))!;
      if (legal[seat].filter((intent) => intent.type === "mulligan").length > 1) {
        return { state, seat, legal: legal[seat] };
      }
      const input = botInput(state, seat, DECK_DEFS, {
        rng: botRng(1, seat, state.seq),
        legal: legal[seat],
      });
      state = applyIntent(state, heuristicBot.choose(input), DECK_DEFS).state;
    }
    throw new Error("no mulligan with several choices in the game");
  }

  it("takes the heuristic mulligan without searching", () => {
    const spot = mulliganSpot();
    let searched = 0;
    const counting: Bot = {
      name: "counting",
      choose(input) {
        searched++;
        return randomBot.choose(input);
      },
    };
    const bot = mctsBot(optionsFor(CONFIG, DECK_DEFS, { rolloutBot: counting }));
    const input = botInput(spot.state, spot.seat, DECK_DEFS, {
      rng: botRng(3, spot.seat, spot.state.seq),
      legal: spot.legal,
    });
    const intent = bot.choose(input);
    expect(intent.type).toBe("mulligan");
    expect(intent).toEqual(heuristicBot.choose(input));
    expect(searched).toBe(0);
  }, 120_000);
});

describe("mctsBot: a pending decision", () => {
  /** O primeiro estado em que o assento tem uma decisão pendente com várias respostas. */
  function pendingDecisionSpot(): Spot {
    let state = createGame(DECISION_CONFIG, DECK_DEFS);
    for (let n = 0; n < 600 && state.status.kind !== "finished"; n++) {
      const legal = {
        p1: legalIntents(state, "p1", DECK_DEFS),
        p2: legalIntents(state, "p2", DECK_DEFS),
      };
      const seat = SEATS.find((s) => legal[s].some(notConcede))!;
      const options = legal[seat].filter(notConcede);
      if (state.pendingDecision !== null && options.length > 1) {
        return { state, seat, legal: legal[seat] };
      }
      const pick =
        options.find((i) => i.type === "decide") ??
        options.find((i) => i.type === "mulligan" || i.type === "startGame") ??
        options.find((i) => i.type === "playCard") ??
        options[0]!;
      state = applyIntent(state, pick, DECK_DEFS).state;
    }
    throw new Error("no pending decision with several answers in the game");
  }

  it("decides by the v1 heuristic, a legal answer, without searching", () => {
    const spot = pendingDecisionSpot();
    const config = DECISION_CONFIG;
    let searched = 0;
    const counting: Bot = {
      name: "counting",
      choose(input) {
        searched++;
        return randomBot.choose(input);
      },
    };
    const bot = mctsBot(optionsFor(config, DECK_DEFS, { rolloutBot: counting }));
    const input = botInput(spot.state, spot.seat, DECK_DEFS, {
      rng: botRng(2, spot.seat, spot.state.seq),
      legal: spot.legal,
    });
    expect(input.view.pendingDecision).not.toBeNull();
    const intent = bot.choose(input);
    expect(input.legal).toContain(intent);
    expect(intent.type).toBe("decide");
    expect(intent).toEqual(heuristicBot.choose(input));
    expect(searched).toBe(0);
    // O intent escolhido avança o estado real.
    expect(() => applyIntent(spot.state, intent, DECK_DEFS)).not.toThrow();
  }, 120_000);
});

describe("evaluate", () => {
  const spot = SPOTS[SPOTS.length - 1]!;

  it("is 1 for a win and 0 for a loss", () => {
    const won = { ...spot.state, status: { kind: "finished", winner: "p1", reason: "victory" } };
    expect(evaluate(won as GameState, "p1", DECK_DEFS, DEFAULT_RULES)).toBe(1);
    expect(evaluate(won as GameState, "p2", DECK_DEFS, DEFAULT_RULES)).toBe(0);
  });

  it("stays inside (0, 1) and rises with the seat's points", () => {
    const base = evaluate(spot.state, "p1", DECK_DEFS, DEFAULT_RULES);
    const ahead = produce(spot.state, (draft) => {
      draft.players.p1.points += 3;
    });
    const better = evaluate(ahead, "p1", DECK_DEFS, DEFAULT_RULES);
    expect(base).toBeGreaterThan(0);
    expect(better).toBeGreaterThan(base);
    expect(better).toBeLessThan(1);
    expect(evaluate(ahead, "p2", DECK_DEFS, DEFAULT_RULES)).toBeLessThan(
      evaluate(spot.state, "p2", DECK_DEFS, DEFAULT_RULES),
    );
  });
});
