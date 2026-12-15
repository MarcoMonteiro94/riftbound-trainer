import { expect, it } from "vitest";
import { produce } from "immer";
import { buildState } from "@tests/unit/engine/fixtures/build-state";
import { DECK_DEFS } from "@tests/unit/engine/fixtures/decks";
import { botInput, botRng } from "./bot";
import { createBot } from "./levels";

it("accepts the bot seed directly, with explicit public search context when needed", () => {
  expect(createBot("facil", 12).name).toBe("facil");
  expect(createBot("normal", 12).name).toBe("normal");
  const pool = {
    p1: { mainDeck: [], runeDeck: [] },
    p2: { mainDeck: [], runeDeck: [] },
  };
  for (const level of ["dificil", "mestre"] as const) {
    expect(createBot(level, 12, { pool, defs: DECK_DEFS }).name).toBe(level);
    expect(() => createBot(level, 12)).toThrow(/card pool/);
  }
});

it("search levels pursue the final Conquer instead of spending a turn activating runes", () => {
  const runes = Array<string>(6).fill("a-rune-fury");
  const ownDeck = Array<string>(10).fill("a-unit-2");
  const enemyDeck = Array<string>(10).fill("b-unit-1");
  const state = produce(
    buildState({
      p1: { mainDeck: ownDeck, base: ["a-unit-1"], runes },
      p2: { mainDeck: enemyDeck },
    }),
    (draft) => {
      draft.players.p1.points = 7;
      draft.scoredThisTurn.p1 = [draft.battlefields[0]!.card];
    },
  );
  const pool = {
    p1: { mainDeck: ["a-unit-1", ...ownDeck], runeDeck: runes },
    p2: { mainDeck: enemyDeck, runeDeck: [] },
  };
  for (const level of ["dificil", "mestre"] as const) {
    for (let seed = 0; seed < 4; seed++) {
      const input = botInput(state, "p1", DECK_DEFS, { rng: botRng(12, "p1", 0) });
      const choice = createBot(level, seed, { pool, defs: DECK_DEFS }).choose(input);
      expect(choice, `${level}, seed ${seed}`).toMatchObject({
        type: "standardMove",
        destination: { kind: "battlefield", id: state.battlefields[1]!.card },
      });
    }
  }
}, 30_000);
