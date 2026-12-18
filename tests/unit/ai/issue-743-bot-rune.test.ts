import { describe, expect, it } from "vitest";
import { applyIntent, legalIntents, projectState, type IntentInput } from "@/lib/sim/engine";
import {
  botInput,
  botRng,
  createBot,
  createHeuristicBot,
  playMatch,
  poolFromConfig,
  type Bot,
} from "@/lib/sim/ai";
import { DECK_DEFS, duelConfigF2 } from "@/lib/sim/client/fixtures/decks";
import { buildState } from "../engine/fixtures/build-state";

const REACTION_DEFS = {
  ...DECK_DEFS,
  "b-reaction-draw": {
    ...DECK_DEFS["b-reaction"]!,
    id: "b-reaction-draw",
    name: "b-reaction-draw",
    effect: { kind: "draw", amount: 1 } as const,
  },
};

/** p1 played an Action spell; p2 has Priority facing it with a ready Mind Rune. */
function facingCard(hand: readonly string[]) {
  const initial = buildState({
    p1: { hand: ["a-spell"], runes: ["a-rune-fury"] },
    p2: { hand, runes: ["b-rune-mind"], base: ["b-unit-1"] },
  });
  const play = legalIntents(initial, "p1", REACTION_DEFS).find(
    (intent) => intent.type === "playCard" && intent.seat === "p1",
  );
  if (!play) throw new Error("expected p1 to have a playable spell");
  const played = applyIntent(initial, play, REACTION_DEFS).state;
  const pass = legalIntents(played, "p1", REACTION_DEFS).find(
    (intent) => intent.type === "passPriority",
  );
  if (!pass) throw new Error("expected p1 to be able to pass Priority");
  return applyIntent(played, pass, REACTION_DEFS).state;
}

function chooseMany(bot: Bot, state: ReturnType<typeof facingCard>, seeds: number) {
  return Array.from({ length: seeds }, (_, seed) => {
    const input = botInput(state, "p2", REACTION_DEFS, {
      rng: botRng(seed, "p2", state.seq),
    });
    return bot.choose({ ...input });
  });
}

describe("#743: the bot never spends Runes between plays", () => {
  it("normal and easy bots never choose a standalone activateRune during full matches", () => {
    for (const level of ["facil", "normal"] as const) {
      for (const seed of [1, 2]) {
        const config = duelConfigF2(seed);
        const bot = createBot(level, seed, { pool: poolFromConfig(config), defs: DECK_DEFS });
        const result = playMatch(
          config,
          DECK_DEFS,
          { p1: bot, p2: bot },
          {
            maxSteps: 2_000,
            botSeed: 12,
          },
        );
        expect(result.finished, `${level} seed ${seed}`).toBe(true);
        expect(
          result.log.filter((intent) => intent.type === "activateRune"),
          `${level} seed ${seed}`,
        ).toEqual([]);
      }
    }
  }, 120_000);

  it("passes Priority instead of activating a Rune, even with the easiest noise", () => {
    const state = facingCard([]);
    expect(legalIntents(state, "p2", REACTION_DEFS).some((i) => i.type === "activateRune")).toBe(
      true,
    );
    const bot = createHeuristicBot(undefined, { noise: 20 });
    for (const choice of chooseMany(bot, state, 40)) {
      expect(choice.type).toBe("passPriority");
    }
  });

  it("pays for a reaction with its Rune through playCard, never a standalone Rune Add", () => {
    const state = facingCard(["b-reaction-draw"]);
    const choice = createHeuristicBot().choose(
      botInput(state, "p2", REACTION_DEFS, { rng: botRng(12, "p2", state.seq) }),
    );
    expect(choice).toMatchObject({ type: "playCard", seat: "p2" });
    const intent = choice as Extract<IntentInput, { type: "playCard" }>;
    expect(intent.payWith?.length ?? 0).toBeGreaterThan(0);
    for (const noisy of chooseMany(createHeuristicBot(undefined, { noise: 20 }), state, 40)) {
      expect(noisy.type).not.toBe("activateRune");
    }
  });

  it("search levels keep standalone Rune Adds out of their candidates", () => {
    const state = facingCard(["b-reaction-draw"]);
    const input = botInput(state, "p2", REACTION_DEFS, {
      rng: botRng(12, "p2", state.seq),
    });
    expect(projectState(state, "p2").chain.items.length).toBeGreaterThan(0);
    const options = { pool: poolFromConfig(duelConfigF2(1)), defs: REACTION_DEFS };
    for (const level of ["dificil", "mestre"] as const) {
      for (let seed = 0; seed < 4; seed++) {
        const choice = createBot(level, seed, options).choose(input);
        expect(choice.type, `${level} seed ${seed}`).not.toBe("activateRune");
      }
    }
  }, 30_000);
});
