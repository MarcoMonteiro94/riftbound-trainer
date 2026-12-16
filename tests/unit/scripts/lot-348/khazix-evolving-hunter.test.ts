import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { attack, defsOf, driveWith, free, makeGame, namedIn, placeAt, resolveAll } from "./helpers";

const khazix = free("Kha'Zix - Evolving Hunter");
const dummy: CardDefinition = {
  id: "durable-10",
  name: "Durable Ten",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 10,
  tags: [],
};
const defs = defsOf(khazix, dummy);

function attackStaged(xp: number, accept: boolean) {
  const game = makeGame({ p1: { base: [khazix.id] }, p2: { base: [dummy.id] } }, defs);
  const [unit] = namedIn(game, "p1", "base", khazix.id);
  const [enemy] = namedIn(game, "p2", "base", dummy.id);
  placeAt(game, 0, "p2", [enemy!]);
  game.edit((draft) => {
    draft.players.p1.xp = xp;
  });
  attack(game, [unit!]);
  driveWith(game, (decision) => {
    if (decision.kind === "yesNo") {
      const options = (decision as { options?: readonly boolean[] }).options;
      return options !== undefined && !options.includes(accept) ? options[0]! : accept;
    }
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly string[];
      return [options.includes(enemy!) ? enemy! : options[0]!];
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return { game, unit: unit!, enemy: enemy! };
}

describe("Kha'Zix - Evolving Hunter: [Hunt]. When I attack, you may spend 3 XP to deal damage equal to my Might to an enemy unit here.", () => {
  it("is registered with Hunt and the optional 3 XP attack trigger", () => {
    expect(CARD_SCRIPTS["Kha'Zix - Evolving Hunter"]!.keywords).toEqual([{ id: "hunt" }]);
    expect(CARD_SCRIPTS["Kha'Zix - Evolving Hunter"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      optional: true,
      cost: { spendXp: 3 },
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
    });
  });

  it("spends 3 XP to deal its Might to an enemy unit here when accepted", () => {
    const { game, enemy } = attackStaged(3, true);
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(0);
    expect(game.state.cards[enemy]!.damage).toBe(5);
  });

  it("deals nothing and keeps the XP when declined", () => {
    const { game, enemy } = attackStaged(3, false);
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(3);
    expect(game.state.cards[enemy]!.damage).toBe(0);
  });

  it("does not offer the trigger with fewer than 3 XP", () => {
    const { game, enemy } = attackStaged(2, true);
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(2);
    expect(game.state.cards[enemy]!.damage).toBe(0);
  });

  it("spends nothing when there is no enemy unit here to target", () => {
    const game = makeGame({ p1: { base: [khazix.id] }, p2: { base: [dummy.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", khazix.id);
    game.edit((draft) => {
      draft.players.p1.xp = 3;
    });
    attack(game, [unit!]);
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") return [(decision.options as readonly string[])[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(3);
    expect(namedIn(game, "p2", "base", dummy.id)).toHaveLength(1);
  });

  it("Hunt gains 1 XP when it conquers", () => {
    const game = makeGame({ p1: { base: [khazix.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", khazix.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(1);
  });
});
