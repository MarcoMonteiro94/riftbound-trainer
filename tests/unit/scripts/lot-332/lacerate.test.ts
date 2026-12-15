import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  handToTrash,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const spell = free("Lacerate");
const sunhawk = free("Solari Sunhawk");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(spell, sunhawk, sergeant);

function castLacerate(game: Game, target: string) {
  game.play(spell.id);
  if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([target]);
  resolveAll(game);
}

describe("Lacerate: Choose a unit. If Empowered disempower it. Then kill it if it has 3 Might or less. [Flow]", () => {
  it("is registered with Flow, disempower and the conditional kill", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Lacerate")).toBe(true);
    expect(CARD_SCRIPTS["Lacerate"]!.keywords).toEqual([
      { id: "flow", value: { energy: 4, power: ["order", "order"] } },
    ]);
    expect(CARD_SCRIPTS["Lacerate"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
        { kind: "disempower", target: { bound: "unit" } },
        {
          kind: "if",
          condition: {
            kind: "count",
            filter: { type: "unit", in: { bound: "unit" }, might: { op: "lte", value: 3 } },
            compare: { op: "gte", value: 1 },
          },
          then: { kind: "kill", target: { bound: "unit" } },
        },
      ],
    });
  });

  it("disempowers an Empowered unit first, dropping it to 3 Might, and then kills it", () => {
    const game = makeGame({ p1: { hand: [spell.id] }, p2: { base: [sunhawk.id] } }, defs);
    const [unit] = namedIn(game, "p2", "base", sunhawk.id);
    game.edit((draft) => {
      draft.cards[unit!]!.empowered = true;
      draft.runePools.p1.universal = 2;
    });
    castLacerate(game, unit!);
    expect(namedIn(game, "p2", "trash", sunhawk.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", sunhawk.id)).toHaveLength(0);
  });

  it("kills a unit with 3 Might or less and leaves a 4 Might unit alive", () => {
    const small = makeGame({ p1: { hand: [spell.id] }, p2: { base: [sunhawk.id] } }, defs);
    const [smallUnit] = namedIn(small, "p2", "base", sunhawk.id);
    castLacerate(small, smallUnit!);
    expect(namedIn(small, "p2", "trash", sunhawk.id)).toHaveLength(1);

    const big = makeGame({ p1: { hand: [spell.id] }, p2: { base: [sergeant.id] } }, defs);
    const [bigUnit] = namedIn(big, "p2", "base", sergeant.id);
    castLacerate(big, bigUnit!);
    expect(namedIn(big, "p2", "base", sergeant.id)).toHaveLength(1);
    expect(namedIn(big, "p2", "trash", sergeant.id)).toHaveLength(0);
  });

  it("cannot be played without a unit on the board", () => {
    const game = makeGame({ p1: { hand: [spell.id] } }, defs);
    expect(rejectionOf(() => game.play(spell.id)).code).toBe("no_legal_targets");
  });

  it("plays from the trash for its Flow cost and is banished", () => {
    const game = makeGame({ p1: { hand: [spell.id] }, p2: { base: [sunhawk.id] } }, defs);
    const [card] = namedIn(game, "p1", "hand", spell.id);
    const [target] = namedIn(game, "p2", "base", sunhawk.id);
    const inTrash = handToTrash(game, card!, "p1");
    game.edit((draft) => {
      draft.runePools.p1.energy = 4;
      draft.runePools.p1.power.order = 2;
    });
    game.apply({ type: "playCard", seat: "p1", cardId: inTrash });
    settle(game);
    if (game.state.pendingDecision !== null) game.decide([target!]);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.order ?? 0).toBe(0);
    expect(namedIn(game, "p2", "trash", sunhawk.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "banishment", spell.id)).toHaveLength(1);
  });
});
