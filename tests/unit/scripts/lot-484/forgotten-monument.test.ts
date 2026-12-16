import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { becomeField, defsOf, free, makeGame, namedIn, type Game } from "./helpers";

const monument = free("Forgotten Monument");
const poro = free("Daring Poro");
const defs = defsOf(monument, poro);

function conquer(game: Game, seat: "p1" | "p2", unitId: string, index: 0 | 1 = 0) {
  game.apply({
    type: "standardMove",
    seat,
    unitIds: [unitId as never],
    destination: { kind: "battlefield", id: game.state.battlefields[index]!.card },
  });
  game.apply({ type: "passFocus", seat });
  game.apply({ type: "passFocus", seat: seat === "p1" ? "p2" : "p1" });
}

describe("Forgotten Monument: Players can't score here until their third turn.", () => {
  it("is registered with the two per-player turnsStarted passives", () => {
    expect(CARD_SCRIPTS["Forgotten Monument"]!.abilities).toMatchObject([
      {
        kind: "passive",
        condition: { kind: "turnsStarted", whose: "you", compare: { op: "lt", value: 3 } },
        effects: [
          {
            affects: { player: "you" },
            op: { kind: "restriction", action: "score", at: "here" },
          },
        ],
      },
      {
        kind: "passive",
        condition: { kind: "turnsStarted", whose: "opponent", compare: { op: "lt", value: 3 } },
        effects: [
          {
            affects: { player: "opponent" },
            op: { kind: "restriction", action: "score", at: "here" },
          },
        ],
      },
    ]);
  });

  it("blocks a player before their third turn and allows them from their third turn", () => {
    const blocked = makeGame({ p1: { base: [poro.id] }, p2: { base: [poro.id] } }, defs);
    becomeField(blocked, 0, "Forgotten Monument", null);
    const [early] = namedIn(blocked, "p1", "base", poro.id);
    conquer(blocked, "p1", early!);
    expect(blocked.state.players.p1.points).toBe(0);
    expect(blocked.state.battlefields[0]!.controller).toBe("p1");

    const allowed = makeGame({ p1: { base: [poro.id] }, p2: { base: [poro.id] } }, defs);
    becomeField(allowed, 0, "Forgotten Monument", null);
    allowed.edit((draft) => {
      draft.turn.turnsStarted.p1 = 3;
    });
    const [third] = namedIn(allowed, "p1", "base", poro.id);
    conquer(allowed, "p1", third!);
    expect(allowed.state.players.p1.points).toBe(1);
  });

  it("checks each player's own turn count, not the shared turn number", () => {
    const game = makeGame({ p1: { base: [poro.id] }, p2: { base: [poro.id] } }, defs);
    becomeField(game, 0, "Forgotten Monument", null);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
      draft.turn.turnsStarted.p1 = 3;
      draft.turn.turnsStarted.p2 = 2;
    });
    const [unit] = namedIn(game, "p2", "base", poro.id);
    conquer(game, "p2", unit!);
    expect(game.state.players.p1.points).toBe(0);
    expect(game.state.players.p2.points).toBe(0);

    const ready = makeGame({ p1: { base: [poro.id] }, p2: { base: [poro.id] } }, defs);
    becomeField(ready, 0, "Forgotten Monument", null);
    ready.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
      draft.turn.turnsStarted.p1 = 3;
      draft.turn.turnsStarted.p2 = 3;
    });
    const [readyUnit] = namedIn(ready, "p2", "base", poro.id);
    conquer(ready, "p2", readyUnit!);
    expect(ready.state.players.p2.points).toBe(1);
  });

  it("does not restrict scoring at another battlefield", () => {
    const game = makeGame({ p1: { base: [poro.id] }, p2: { base: [poro.id] } }, defs);
    becomeField(game, 0, "Forgotten Monument", null);
    const [unit] = namedIn(game, "p1", "base", poro.id);
    conquer(game, "p1", unit!, 1);
    expect(game.state.players.p1.points).toBe(1);
  });
});
