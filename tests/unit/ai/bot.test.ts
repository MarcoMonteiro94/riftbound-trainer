import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";
import { botInput, botRng, playMatch, randomBot, type Bot, type BotInput } from "@/lib/sim/ai";
import {
  applyIntent,
  createGame,
  HIDDEN_DEF_ID,
  hashState,
  legalIntents,
  opponentOf,
  replay,
  SEATS,
  type CardDefinitionMap,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DECK_A_F2, DECK_DEFS, duelConfigF2 } from "@/lib/sim/client/fixtures/decks";

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const MAX_STEPS = 20_000;
const BOTS = { p1: randomBot, p2: randomBot };

describe("the ai layer is pure (ESLint)", () => {
  it("flags a file in src/lib/sim/ai importing React or calling Math.random", async () => {
    const eslint = new ESLint();
    const code = [
      'import { useState } from "react";',
      "export const roll = () => [useState, Math.random()];",
      "",
    ].join("\n");
    const [result] = await eslint.lintText(code, { filePath: "src/lib/sim/ai/probe.ts" });
    const rules = result?.messages.map((m) => m.ruleId);
    expect(rules).toContain("no-restricted-imports");
    expect(rules).toContain("no-restricted-properties");
  }, 60_000);

  it("allows the ai layer to import the engine, scripts and cards", async () => {
    const eslint = new ESLint();
    const code = [
      'import { legalIntents } from "@/lib/sim/engine";',
      'import { buildScriptMap } from "@/lib/sim/scripts";',
      'import { getCardCatalog } from "@/lib/sim/cards";',
      "export const used = [legalIntents, buildScriptMap, getCardCatalog];",
      "",
    ].join("\n");
    const [result] = await eslint.lintText(code, { filePath: "src/lib/sim/ai/probe.ts" });
    expect(result?.messages.filter((m) => m.ruleId === "no-restricted-imports")).toEqual([]);
  }, 60_000);

  it("flags the engine importing the ai layer", async () => {
    const eslint = new ESLint();
    const code = 'import { randomBot } from "@/lib/sim/ai";\nexport const used = randomBot;\n';
    const [result] = await eslint.lintText(code, { filePath: "src/lib/sim/engine/probe.ts" });
    const restricted = result?.messages.filter((m) => m.ruleId === "no-restricted-imports");
    expect(restricted).toHaveLength(1);
  }, 60_000);
});

describe("playMatch", () => {
  it.each(SEEDS)(
    "seed %i: two randomBots finish within maxSteps and replay to the same hash",
    (seed) => {
      const config = duelConfigF2(seed);
      const result = playMatch(config, DECK_DEFS, BOTS, { maxSteps: MAX_STEPS });
      expect(result.finished).toBe(true);
      expect(result.winner).not.toBeNull();
      expect(result.steps).toBeLessThanOrEqual(MAX_STEPS);
      expect(result.log).toHaveLength(result.steps);
      expect(hashState(replay(config, result.log, DECK_DEFS).state)).toBe(hashState(result.state));
    },
    60_000,
  );

  it("is deterministic: the same config gives the same log", () => {
    const a = playMatch(duelConfigF2(7), DECK_DEFS, BOTS, { maxSteps: MAX_STEPS });
    const b = playMatch(duelConfigF2(7), DECK_DEFS, BOTS, { maxSteps: MAX_STEPS });
    expect(b.log).toEqual(a.log);
  }, 60_000);

  it("stops at maxSteps without a winner when the match is not over", () => {
    const result = playMatch(duelConfigF2(3), DECK_DEFS, BOTS, { maxSteps: 10 });
    expect(result).toMatchObject({ finished: false, winner: null, steps: 10 });
    expect(result.log).toHaveLength(10);
  });

  it("rejects a bot that answers for the other seat", () => {
    const cheater: Bot = {
      name: "cheater",
      choose: ({ seat }) => ({ type: "concede", seat: opponentOf(seat) }),
    };
    expect(() =>
      playMatch(duelConfigF2(1), DECK_DEFS, { p1: cheater, p2: cheater }, { maxSteps: 5 }),
    ).toThrow(/cheater/);
  });

  it("rejects an illegal intent and names the bot", () => {
    const passer: Bot = { name: "passer", choose: ({ seat }) => ({ type: "endTurn", seat }) };
    expect(() =>
      playMatch(duelConfigF2(1), DECK_DEFS, { p1: passer, p2: passer }, { maxSteps: 5 }),
    ).toThrow(/passer .* illegal intent/);
  });

  it("the bots' rng does not depend on the match seed", () => {
    const capture = (seed: number) => {
      let rng: BotInput["rng"] | null = null;
      const spy: Bot = {
        name: "spy",
        choose: (input) => ((rng = input.rng), randomBot.choose(input)),
      };
      playMatch(duelConfigF2(seed), DECK_DEFS, { p1: spy, p2: spy }, { maxSteps: 1, botSeed: 9 });
      return rng;
    };
    expect(capture(1)).toEqual(capture(2));
  });

  it("reports a concession as the other seat's win", () => {
    const quitter: Bot = { name: "quitter", choose: ({ seat }) => ({ type: "concede", seat }) };
    const result = playMatch(
      duelConfigF2(1),
      DECK_DEFS,
      { p1: quitter, p2: quitter },
      { maxSteps: 5 },
    );
    expect(result).toMatchObject({ finished: true, reason: "concede", steps: 1 });
    expect(result.winner).toBe(opponentOf(result.log[0]!.seat));
  });
});

/** Every BotInput a seat receives over a randomBot match. */
function inputsOfMatch(seed: number, defs: CardDefinitionMap, config = duelConfigF2(seed)) {
  const seen: { input: BotInput; state: GameState }[] = [];
  let state = createGame(config, defs);
  for (let step = 0; state.status.kind !== "finished" && step < MAX_STEPS; step++) {
    const seat = SEATS.find((s) =>
      legalIntents(state, s, defs).some((intent) => intent.type !== "concede"),
    )!;
    const input = botInput(state, seat, defs, { rng: botRng(seed, seat, state.seq) });
    seen.push({ input, state });
    state = applyIntent(state, randomBot.choose(input), defs).state;
  }
  return seen;
}

describe("BotInput carries only what the seat may know", () => {
  it("never contains the defId or id of a card in the opponent's hand", () => {
    for (const seed of [1, 2, 3]) {
      for (const { input, state } of inputsOfMatch(seed, DECK_DEFS)) {
        const text = JSON.stringify(input);
        const visibleDefs = new Set(Object.values(input.view.cards).map((card) => card.defId));
        for (const cid of state.players[opponentOf(input.seat)].hand) {
          const { defId } = state.cards[cid]!;
          expect(text).not.toContain(`"${cid}"`);
          // A copy on the board is public; the card in hand is not.
          if (!visibleDefs.has(defId)) expect(text).not.toContain(defId);
        }
      }
    }
  }, 120_000);

  it("a card only the opponent's hand holds never reaches the bot", () => {
    const SECRET = "secret-card-in-hand";
    const defs: CardDefinitionMap = {
      ...DECK_DEFS,
      [SECRET]: { ...DECK_DEFS["a-unit-1"]!, id: SECRET, name: SECRET },
    };
    // p1's whole Main Deck is the secret card, so its opening hand holds four.
    const config = {
      ...duelConfigF2(5),
      players: {
        ...duelConfigF2(5).players,
        p1: { ...DECK_A_F2, mainDeck: DECK_A_F2.mainDeck.map(() => SECRET) },
      },
    };
    const state = createGame(config, defs);
    expect(state.players.p1.hand.map((cid) => state.cards[cid]!.defId)).toContain(SECRET);
    const input = botInput(state, "p2", defs, { rng: botRng(5, "p2", state.seq) });
    expect(JSON.stringify(input)).not.toContain(SECRET);
    expect(Object.keys(input.defs)).not.toContain(SECRET);
    for (const cid of input.view.players.p1.hand) {
      expect(input.view.cards[cid]!.defId).toBe(HIDDEN_DEF_ID);
    }
  });

  it("gives the definitions of every card the seat can see", () => {
    const state = createGame(duelConfigF2(2), DECK_DEFS);
    const input = botInput(state, "p1", DECK_DEFS, { rng: botRng(2, "p1", 0) });
    for (const card of Object.values(input.view.cards)) {
      if (card.defId !== HIDDEN_DEF_ID) expect(input.defs[card.defId]).toBeDefined();
    }
    expect(input.legal).toEqual(legalIntents(state, "p1", DECK_DEFS));
  });
});

describe("randomBot", () => {
  it("never concedes when another intent is legal", () => {
    for (const seed of [4, 5, 6]) {
      for (const { input } of inputsOfMatch(seed, DECK_DEFS)) {
        expect(input.legal.some((intent) => intent.type !== "concede")).toBe(true);
        expect(randomBot.choose(input).type).not.toBe("concede");
      }
    }
  }, 120_000);

  it("concedes only when conceding is all it may do", () => {
    const state = createGame(duelConfigF2(1), DECK_DEFS);
    const seat: Seat = "p1";
    const input: BotInput = {
      ...botInput(state, seat, DECK_DEFS, { rng: botRng(1, seat, 0) }),
      legal: [{ type: "concede", seat }],
    };
    expect(randomBot.choose(input)).toEqual({ type: "concede", seat });
  });

  it("is deterministic for the same input and varies with the rng", () => {
    const state = createGame(duelConfigF2(4), DECK_DEFS);
    const seat = SEATS.find((s) =>
      legalIntents(state, s, DECK_DEFS).some((intent) => intent.type !== "concede"),
    )!;
    const pick = (rngSeed: number): IntentInput =>
      randomBot.choose(botInput(state, seat, DECK_DEFS, { rng: botRng(rngSeed, seat, 0) }));
    expect(pick(1)).toEqual(pick(1));
    const picks = new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(pick(i))));
    expect(picks.size).toBeGreaterThan(1);
  });

  it("botRng differs per seat and per seq", () => {
    expect(botRng(1, "p1", 0)).not.toEqual(botRng(1, "p2", 0));
    expect(botRng(1, "p1", 0)).not.toEqual(botRng(1, "p1", 1));
    expect(botRng(1, "p1", 0)).toEqual(botRng(1, "p1", 0));
  });
});
