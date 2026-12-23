import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { DEFAULT_RULES, hasKeyword } from "@/lib/sim/engine";
import {
  becomeField,
  conquerWith,
  defsOf,
  dummy,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  runCombat,
} from "./helpers";

const trapping = free("Trapping Grounds");
const strong = dummy("strong", 8);
const small = dummy("small", 3);
const weak = dummy("weak", 1);
const defs = defsOf(trapping, strong, small, weak);
const providers = DEFAULT_RULES.effectProviders;

describe("Trapping Grounds: When you conquer here, if you assigned 3+ excess damage, play a 1 Might Bird token with [Deflect].", () => {
  it("is registered with the excess-damage conquer trigger here and the Bird token", () => {
    expect(CARD_SCRIPTS["Trapping Grounds"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "conquer",
        player: "you",
        here: true,
        condition: {
          kind: "excessDamageAssigned",
          whose: "you",
          compare: { op: "gte", value: 3 },
        },
      },
      effect: {
        kind: "playToken",
        token: "Bird",
        count: 1,
        location: "chosen",
        keywords: [{ id: "deflect" }],
      },
    });
  });

  it("plays a 1 Might Bird token with Deflect, asking where, when conquering with 3+ excess damage", () => {
    const game = makeGame({ p1: { base: [strong.id] }, p2: { base: [weak.id] } }, defs);
    const [attacker] = namedIn(game, "p1", "base", strong.id);
    const [enemy] = namedIn(game, "p2", "base", weak.id);
    placeAt(game, 0, "p2", [enemy!]);
    becomeField(game, 0, "Trapping Grounds", "p2");
    runCombat(game, [attacker!], 0);
    // #1389: the card names no Location, so the conqueror is asked; `runCombat` answers Base.
    const birds = game.state.players.p1.base.filter(
      (id) => game.state.cards[id]!.defId === "token:Bird",
    );
    expect(birds).toHaveLength(1);
    expect(game.state.cards[birds[0]!]!.controller).toBe("p1");
    expect(hasKeyword(game.state, game.defs, birds[0]!, "deflect", providers)).toBe(true);
  });

  it("plays no Bird when excess damage is below 3", () => {
    const game = makeGame({ p1: { base: [small.id] }, p2: { base: [weak.id] } }, defs);
    const [attacker] = namedIn(game, "p1", "base", small.id);
    const [enemy] = namedIn(game, "p2", "base", weak.id);
    placeAt(game, 0, "p2", [enemy!]);
    becomeField(game, 0, "Trapping Grounds", "p2");
    runCombat(game, [attacker!], 0);
    expect(
      game.state.battlefields[0]!.units.some((id) => game.state.cards[id]!.defId === "token:Bird"),
    ).toBe(false);
  });

  it("plays no Bird when conquering without an attack", () => {
    const game = makeGame({ p1: { base: [strong.id] } }, defs);
    const [attacker] = namedIn(game, "p1", "base", strong.id);
    becomeField(game, 0, "Trapping Grounds", null);
    conquerWith(game, [attacker!]);
    resolveAll(game);
    expect(
      game.state.battlefields[0]!.units.some((id) => game.state.cards[id]!.defId === "token:Bird"),
    ).toBe(false);
  });
});
