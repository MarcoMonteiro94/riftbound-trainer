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
  type Game,
} from "./helpers";

const shuriken = free("Shuriken Flip");
const real = def("Shuriken Flip");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(shuriken, sergeant, poro);
const realDefs = defsOf(real, sergeant, poro);

function cast(game: Game, enemy: string | null, friendly: string, location: string) {
  let picks = 0;
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      picks += 1;
      return picks === 1 ? (enemy === null ? [] : [enemy]) : [friendly];
    }
    if (decision.kind === "chooseLocation") return location;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Shuriken Flip: Deal 2 to up to one enemy unit at a battlefield, then move a friendly unit. [Flow] [3][A].", () => {
  it("is registered with Flow [3][A] and the damage-then-move effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Shuriken Flip")).toBe(true);
    expect(CARD_SCRIPTS["Shuriken Flip"]!.keywords).toEqual([
      { id: "flow", value: { energy: 3, power: ["A"] } },
    ]);
    expect(CARD_SCRIPTS["Shuriken Flip"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", count: { upTo: 1 }, bind: "enemy" },
        { kind: "deal", target: { bound: "enemy" }, amount: 2 },
        { kind: "choose", bind: "friendly" },
        { kind: "move", units: { bound: "friendly" }, to: "chosen" },
      ],
    });
  });

  it("deals 2 to the chosen enemy unit at a battlefield and moves a friendly unit", () => {
    const game = makeGame(
      {
        p1: { hand: [shuriken.id], base: [poro.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [ally] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    placeAt(game, 1, "p1", [ally!]);
    game.play(shuriken.id);
    expect([...optionsOf(game)]).toEqual([enemy!]);
    cast(game, enemy!, ally!, field(game, 0).card);
    expect(game.state.cards[enemy!]!.damage).toBe(2);
    expect(field(game, 0).units).toContain(ally);
  });

  it("may deal no damage and still moves the friendly unit", () => {
    const game = makeGame(
      { p1: { hand: [shuriken.id], base: [poro.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [ally] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.play(shuriken.id);
    cast(game, null, ally!, field(game, 0).card);
    expect(game.state.cards[enemy!]!.damage).toBe(0);
    expect(field(game, 0).units).toContain(ally);
  });

  it("never offers enemy units at a base and rejects without a friendly unit", () => {
    const game = makeGame({ p1: { hand: [shuriken.id] }, p2: { base: [sergeant.id] } }, defs);
    expect(rejectionOf(() => game.play(shuriken.id)).code).toBe("no_legal_targets");
  });

  it("is playable from the trash for its Flow cost and is banished afterwards", () => {
    const game = makeGame({ p1: { hand: [shuriken.id], base: [poro.id] } }, realDefs);
    const [spell] = namedIn(game, "p1", "hand", real.id);
    const [ally] = namedIn(game, "p1", "base", poro.id);
    let moved = spell!;
    game.edit((draft) => {
      moved = moveCard(draft, spell!, { zone: "trash", seat: "p1" });
      draft.runePools.p1.energy = 3;
      draft.runePools.p1.universal = 1;
    });
    placeAt(game, 1, "p1", [ally!]);
    game.apply({ type: "playCard", seat: "p1", cardId: moved });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [ally!];
      if (decision.kind === "chooseLocation") return field(game, 0).card;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.universal).toBe(0);
    expect(namedIn(game, "p1", "banishment", real.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", real.id)).toHaveLength(0);
  });
});
