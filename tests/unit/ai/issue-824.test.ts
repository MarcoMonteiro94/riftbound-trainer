import { describe, expect, it } from "vitest";
import { botInput, botRng, createBot, heuristicBot } from "@/lib/sim/ai";
import type { BattlefieldState, CardInstanceId, GameState } from "@/lib/sim/engine";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { def, defsOf } from "../scripts/lot-308/helpers";
import { buildState } from "../engine/fixtures/build-state";

const poro = def("Lonely Poro");
const azir = def("Azir - Ascendant");
const defs = { ...DECK_DEFS, ...defsOf(poro, azir) };

/** p2 to act in Main, Poro (2 Might) ready in Base; 6-Might Azir holds both battlefields. */
function poroAgainstAzir(): GameState {
  const initial = buildState({
    turnPlayer: "p2",
    p1: { base: [azir.id, azir.id] },
    p2: { base: [poro.id] },
  });
  const poroId = initial.players.p2.base[0]!;
  const [azirId, otherAzirId] = initial.players.p1.base;
  return {
    ...initial,
    players: {
      ...initial.players,
      p1: { ...initial.players.p1, base: [] },
      p2: { ...initial.players.p2, base: [poroId] },
    },
    battlefields: [
      {
        ...initial.battlefields[0]!,
        units: [azirId!],
        controller: "p1",
      } as BattlefieldState,
      {
        ...initial.battlefields[1]!,
        units: [otherAzirId!],
        controller: "p1",
      } as BattlefieldState,
    ] as const,
  } satisfies GameState;
}

function choose(state: GameState, bot: ReturnType<typeof createBot>, seed: number) {
  return bot.choose(botInput(state, "p2", defs, { rng: botRng(seed, "p2", state.seq) }));
}

describe("#824: the bot does not make suicidal Standard Moves", () => {
  it("passes instead of moving a 2-Might Poro into a 6-Might Azir on the enemy battlefield", () => {
    const state = poroAgainstAzir();
    const input = botInput(state, "p2", defs, { rng: botRng(1, "p2", state.seq) });
    const moves = input.legal.filter((intent) => intent.type === "standardMove");
    expect(moves.length).toBeGreaterThan(0);
    const choice = heuristicBot.choose(input);
    expect(["endTurn", "passFocus"]).toContain(choice.type);
    expect(choice.type).not.toBe("standardMove");
  });

  it("never picks the suicidal move on normal or easy, for any seed", () => {
    const state = poroAgainstAzir();
    for (const level of ["facil", "normal"] as const) {
      for (let seed = 1; seed <= 30; seed++) {
        const bot = createBot(level, seed);
        const choice = choose(state, bot, seed);
        expect(choice.type, `${level} seed ${seed}`).toBe("endTurn");
      }
    }
  });

  it("still moves a unit to an empty battlefield it can take", () => {
    const initial = buildState({ turnPlayer: "p2", p2: { base: [poro.id] } });
    const poroId = initial.players.p2.base[0]!;
    const state: GameState = {
      ...initial,
      players: { ...initial.players, p2: { ...initial.players.p2, base: [poroId] } },
      battlefields: [
        { ...initial.battlefields[0]!, units: [], controller: null },
        initial.battlefields[1]!,
      ] as const,
    };
    const input = botInput(state, "p2", defs, { rng: botRng(1, "p2", state.seq) });
    expect(input.legal.some((intent) => intent.type === "standardMove")).toBe(true);
    const choice = heuristicBot.choose(input);
    expect(choice.type).toBe("standardMove");
    const moved = (choice as Extract<typeof choice, { type: "standardMove" }>).unitIds;
    expect(moved).toEqual<CardInstanceId[]>([poroId]);
  });
});
