import { describe, expect, it } from "vitest";
import { moveCard } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  driveWith,
  field,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  rejectionOf,
} from "./helpers";

const twilight = free("Twilight Step");
const real = def("Twilight Step");
const poro = free("Daring Poro"); // Might 2
const sergeant = free("Vanguard Sergeant"); // Might 4
const defs = defsOf(twilight, poro, sergeant);
const realDefs = defsOf(real, poro, sergeant);

describe("Twilight Step: Move a unit with 3 Might or less. [Flow] [4][chaos].", () => {
  it("is registered with Flow [4][chaos] and a Might-3-or-less filter", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Twilight Step")).toBe(true);
    expect(CARD_SCRIPTS["Twilight Step"]!.keywords).toEqual([
      { id: "flow", value: { energy: 4, power: ["chaos"] } },
    ]);
    expect(CARD_SCRIPTS["Twilight Step"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", might: { op: "lte", value: 3 } },
          bind: "unit",
        },
        { kind: "move", units: { bound: "unit" }, to: "chosen" },
      ],
    });
  });

  it("moves a unit with 3 Might or less to the chosen Base or battlefield", () => {
    const game = makeGame(
      { p1: { hand: [twilight.id], base: [poro.id, sergeant.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [small] = namedIn(game, "p1", "base", poro.id);
    const [enemySmall] = namedIn(game, "p2", "base", poro.id);
    const [big] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 1, "p2", [enemySmall!]);
    game.play(twilight.id);
    expect([...optionsOf(game)].sort()).toEqual([small!, enemySmall!].sort());
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [small!];
      if (decision.kind === "chooseLocation") return field(game, 0).card;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(field(game, 0).units).toContain(small);
    expect(game.state.players.p1.base).toContain(big);
  });

  it("rejects a unit with more than 3 Might as a target", () => {
    const game = makeGame({ p1: { hand: [twilight.id], base: [sergeant.id] } }, defs);
    expect(rejectionOf(() => game.play(twilight.id)).code).toBe("no_legal_targets");
  });

  it("is playable from the trash for its Flow cost and is banished afterwards", () => {
    const game = makeGame({ p1: { hand: [twilight.id, poro.id] } }, realDefs);
    const [spell] = namedIn(game, "p1", "hand", real.id);
    const [small] = namedIn(game, "p1", "hand", poro.id);
    let moved = spell!;
    let placed = small!;
    game.edit((draft) => {
      moved = moveCard(draft, spell!, { zone: "trash", seat: "p1" });
      placed = moveCard(draft, small!, { zone: "base", seat: "p1" });
      draft.runePools.p1.energy = 4;
      draft.runePools.p1.power.chaos = 1;
    });
    placeAt(game, 0, "p1", [placed]);
    game.apply({ type: "playCard", seat: "p1", cardId: moved });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [placed];
      if (decision.kind === "chooseLocation") return "base";
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.chaos ?? 0).toBe(0);
    expect(namedIn(game, "p1", "banishment", real.id)).toHaveLength(1);
  });
});
