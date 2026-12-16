import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  conquerWith,
  defsOf,
  driveWith,
  free,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  resolveAll,
  settle,
} from "./helpers";

const red = free("Red Brambleback");
const poro = free("Daring Poro");
const plundering = free("Plundering Poro");
const gust = free("Gust");
const rune = free("Fury Rune");
const defs = defsOf(red, poro, plundering, gust, rune);

describe("Red Brambleback: [Accelerate]; your conquer effects here trigger an additional time; when I conquer, Buff a friendly unit.", () => {
  it("is registered with Accelerate, the here-conquer extra trigger and the conquer buff", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Red Brambleback")).toBe(true);
    expect(CARD_SCRIPTS["Red Brambleback"]!.keywords).toEqual([{ id: "accelerate" }]);
    expect(CARD_SCRIPTS["Red Brambleback"]!.abilities).toMatchObject([
      {
        kind: "passive",
        effects: [
          {
            affects: { player: "you" },
            op: { kind: "additionalTrigger", event: "scored", method: "conquer", at: "here" },
          },
        ],
      },
      {
        kind: "triggered",
        trigger: { event: "scored", method: "conquer", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "choose", filter: { type: "unit", controller: "friendly" } },
            { kind: "buff", target: { bound: "unit" } },
          ],
        },
      },
    ]);
  });

  it("has Accelerate: pays [1][fury] to enter ready or enters exhausted", () => {
    const pay = (accepted: boolean) => {
      const game = makeGame(
        { p1: { hand: [red.id], runeDeck: Array<string>(4).fill(rune.id) } },
        defs,
      );
      game.edit((draft) => {
        draft.runePools.p1.energy = 1;
        draft.runePools.p1.power.fury = 1;
      });
      game.play(red.id);
      expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
      answer(game, accepted);
      resolveAll(game);
      return namedIn(game, "p1", "base", red.id).map((id) => game.state.cards[id]!.exhausted);
    };
    expect(pay(false)).toEqual([true]);
    expect(pay(true)).toEqual([false]);
  });

  it("conquering here triggers my conquer effect twice, buffing two friendly units", () => {
    const game = makeGame({ p1: { base: [red.id, poro.id] } }, defs);
    const [redId] = namedIn(game, "p1", "base", red.id);
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    conquerWith(game, [redId!, poroId!]);
    const chosen: string[] = [];
    driveWith(game, (decision) => {
      if (decision.kind === "orderItems") return [...(decision.options as readonly string[])];
      if (decision.kind !== "chooseObjects") throw new Error(`Unexpected ${decision.kind}`);
      const options = decision.options as readonly string[];
      const pick = options.find((id) => !chosen.includes(id))!;
      chosen.push(pick);
      return [pick];
    });
    expect(chosen.sort()).toEqual([redId!, poroId!].sort());
    expect(mightOf(game, redId!)).toBe(5);
    expect(mightOf(game, poroId!)).toBe(3);
  });

  it("does not add triggers for a conquest away from Red Brambleback's battlefield", () => {
    const game = makeGame({ p1: { base: [red.id, plundering.id] } }, defs);
    const [redId] = namedIn(game, "p1", "base", red.id);
    const [plunderingId] = namedIn(game, "p1", "base", plundering.id);
    placeAt(game, 0, "p1", [redId!]);
    conquerWith(game, [plunderingId!], 1);
    settle(game);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", "token:Gold")).toHaveLength(1);
  });
});
