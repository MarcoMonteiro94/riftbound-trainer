import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const isolate = def("Isolate");
const freeIsolate = free("Isolate");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(isolate, freeIsolate, poro, sergeant, gust);

function play(game: Game, pick?: string) {
  game.play(freeIsolate.id);
  const decision = game.state.pendingDecision;
  if (decision !== null) game.decide([pick ?? decision.options[0]!]);
  resolveAll(game);
}

describe("Isolate: Move an enemy unit from a battlefield to its base; draw 1 if an enemy unit is alone there.", () => {
  it("is registered as a spell with the move and conditional draw", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Isolate")).toBe(true);
    expect(CARD_SCRIPTS["Isolate"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "battlefield", occupiedByUnits: "enemy" } },
        { kind: "choose", filter: { type: "unit", controller: "enemy" } },
        { kind: "move", to: { baseOf: { bound: "unit" } } },
        { kind: "if", then: { kind: "draw", amount: 1 } },
      ],
    });
  });

  it("moves the enemy unit to its base and draws 1 when another enemy is left alone there", () => {
    const game = makeGame(
      {
        p1: { hand: [freeIsolate.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { base: [poro.id, sergeant.id] },
      },
      defs,
    );
    const [poroId] = namedIn(game, "p2", "base", poro.id);
    const [sergeantId] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [poroId!, sergeantId!]);
    play(game, poroId!);
    expect(game.state.players.p2.base).toContain(poroId);
    expect(field(game, 0).units).not.toContain(poroId);
    expect(field(game, 0).units).toContain(sergeantId);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("does not draw when no enemy is left at that battlefield", () => {
    const game = makeGame(
      {
        p1: { hand: [freeIsolate.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    play(game, enemy!);
    expect(game.state.players.p2.base).toContain(enemy);
    expect(field(game, 0).units).not.toContain(enemy);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });

  it("does not draw when two enemies share that battlefield", () => {
    const game = makeGame(
      {
        p1: { hand: [freeIsolate.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { base: [poro.id, poro.id, sergeant.id] },
      },
      defs,
    );
    const [a, b] = namedIn(game, "p2", "base", poro.id);
    const [sergeantId] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [a!, b!, sergeantId!]);
    play(game, sergeantId!);
    expect(field(game, 0).units).toEqual(expect.arrayContaining([a, b]));
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });

  it("rejects when no enemy unit is at a battlefield", () => {
    const game = makeGame(
      {
        p1: { hand: [freeIsolate.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    expect(rejectionOf(() => game.play(freeIsolate.id)).code).toBe("no_legal_targets");
  });
});
