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
} from "./helpers";

const brittle = free("Brittle Steel");
const machete = free("Hunter's Machete");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(brittle, machete, sergeant);

describe("Brittle Steel: Kill a gear. [Flow] [4][fury].", () => {
  it("is registered with Flow and the choose-and-kill effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Brittle Steel")).toBe(true);
    expect(CARD_SCRIPTS["Brittle Steel"]!.keywords).toEqual([
      { id: "flow", value: { energy: 4, power: ["fury"] } },
    ]);
    expect(CARD_SCRIPTS["Brittle Steel"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "gear" }, count: { exact: 1 }, bind: "gear" },
        { kind: "kill", target: { bound: "gear" } },
      ],
    });
  });

  it("kills a chosen gear and leaves other gears alone", () => {
    const game = makeGame(
      { p1: { hand: [brittle.id], base: [machete.id, sergeant.id] }, p2: { base: [machete.id] } },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", machete.id);
    const [theirs] = namedIn(game, "p2", "base", machete.id);
    game.play(brittle.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([mine!, theirs!].sort());
    game.decide([theirs!]);
    resolveAll(game);
    expect(game.state.cards[theirs!]).toBeUndefined();
    expect(namedIn(game, "p2", "trash", machete.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", machete.id)).toHaveLength(1);
  });

  it("cannot be played without a gear on the board", () => {
    const game = makeGame({ p1: { hand: [brittle.id], base: [sergeant.id] } }, defs);
    expect(rejectionOf(() => game.play(brittle.id)).code).toBe("no_legal_targets");
  });

  it("plays from the trash for its Flow cost and is banished", () => {
    const game = makeGame({ p1: { hand: [brittle.id], base: [machete.id] }, p2: {} }, defs);
    const [card] = namedIn(game, "p1", "hand", brittle.id);
    const [gear] = namedIn(game, "p1", "base", machete.id);
    const inTrash = handToTrash(game, card!, "p1");
    game.edit((draft) => {
      draft.runePools.p1.energy = 4;
      draft.runePools.p1.power.fury = 1;
    });
    game.apply({ type: "playCard", seat: "p1", cardId: inTrash });
    settle(game);
    if (game.state.pendingDecision !== null) game.decide([gear!]);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.fury ?? 0).toBe(0);
    expect(namedIn(game, "p1", "banishment", brittle.id)).toHaveLength(1);
    expect(game.state.cards[gear!]).toBeUndefined();
  });
});
