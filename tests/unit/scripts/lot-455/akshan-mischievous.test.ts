import { describe, expect, it } from "vitest";
import { hashState, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, makeGame, namedIn, setPool, type Game } from "./helpers";

const akshan = def("Akshan - Mischievous");

const plainGear: CardDefinition = {
  id: "plain-gear-test",
  name: "Plain Gear Test",
  type: "gear",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  tags: [],
};

const equipment: CardDefinition = {
  ...plainGear,
  id: "equipment-test",
  name: "Equipment Test",
  tags: ["Equipment"],
};

const victim: CardDefinition = {
  id: "victim-test",
  name: "Victim Test",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
};

const destroyer: CardDefinition = {
  id: "destroyer-test",
  name: "Destroyer Test",
  type: "spell",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: { kind: "kill", target: { type: "unit", controller: "friendly" } },
};

const defs = defsOf(akshan, plainGear, equipment, victim, destroyer);

function settleDecisions(game: Game, choose: (options: readonly string[]) => string[] = () => []) {
  for (let guard = 0; guard < 80; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "orderItems") {
        game.decide([...(decision.options as string[])]);
      } else if (decision.kind === "chooseObjects") {
        game.decide(choose(decision.options as string[]));
      } else {
        throw new Error(`Unexpected decision ${decision.kind}`);
      }
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The game did not settle");
}

describe("Akshan - Mischievous: pay [body][body] to move an enemy gear to your base, control it while I remain, and attach an Equipment.", () => {
  it("is registered with Weaponmaster, the optional cost and the steal trigger", () => {
    expect(CARD_SCRIPTS["Akshan - Mischievous"]!.keywords).toEqual([{ id: "weaponmaster" }]);
    expect(CARD_SCRIPTS["Akshan - Mischievous"]!.additionalCosts).toEqual([
      { id: "body", optional: true, cost: { power: ["body", "body"] } },
    ]);
    expect(CARD_SCRIPTS["Akshan - Mischievous"]!.abilities).toMatchObject([
      {
        id: "onPlayPaidStealGear",
        kind: "triggered",
        trigger: {
          event: "cardPlayed",
          filter: { self: true },
          condition: { kind: "paidAdditional", id: "body" },
        },
      },
    ]);
  });

  it("moves a non-Equipment enemy gear to your Base and gives it back when Akshan leaves", () => {
    const game = makeGame(
      {
        p1: { hand: [akshan.id, destroyer.id] },
        p2: { base: [plainGear.id] },
      },
      defs,
    );
    setPool(game, 4, { body: 2 });
    const [gear] = namedIn(game, "p2", "base", plainGear.id);
    game.play(akshan.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(true);
    settleDecisions(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.body ?? 0).toBe(0);
    expect(namedIn(game, "p1", "base", plainGear.id)).toEqual([gear!]);
    expect(game.state.cards[gear!]!.controller).toBe("p1");
    expect(game.state.cards[gear!]!.attachedTo).toBeUndefined();
    const [aks] = namedIn(game, "p1", "base", akshan.id);
    expect(game.state.cards[aks!]!.controller).toBe("p1");

    game.play(destroyer.id);
    settleDecisions(game);
    expect(namedIn(game, "p1", "base", akshan.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "base", plainGear.id)).toEqual([gear!]);
    expect(game.state.cards[gear!]!.controller).toBe("p2");
  });

  it("attaches a stolen Equipment to Akshan", () => {
    const game = makeGame({ p1: { hand: [akshan.id] }, p2: { base: [equipment.id] } }, defs);
    setPool(game, 4, { body: 2 });
    const [gear] = namedIn(game, "p2", "base", equipment.id);
    game.play(akshan.id);
    game.decide(true);
    settleDecisions(game);
    const [aks] = namedIn(game, "p1", "base", akshan.id);
    expect(namedIn(game, "p1", "base", equipment.id)).toEqual([gear!]);
    expect(game.state.cards[gear!]!.controller).toBe("p1");
    expect(game.state.cards[gear!]!.attachedTo).toBe(aks);
    expect(game.state.cards[aks!]!.attachments).toEqual([gear!]);
  });

  it("detaches an enemy Equipment from its unit before moving and attaching it to Akshan", () => {
    const game = makeGame(
      {
        p1: { hand: [akshan.id] },
        p2: { base: [victim.id, equipment.id] },
      },
      defs,
    );
    const [gearId] = namedIn(game, "p2", "base", equipment.id);
    const [victimId] = namedIn(game, "p2", "base", victim.id);
    game.edit((draft) => {
      draft.cards[gearId!]!.attachedTo = victimId!;
      draft.cards[victimId!]!.attachments = [gearId!];
    });
    setPool(game, 4, { body: 2 });
    game.play(akshan.id);
    game.decide(true);
    settleDecisions(game);
    const [aks] = namedIn(game, "p1", "base", akshan.id);
    expect(game.state.cards[gearId!]!.controller).toBe("p1");
    expect(game.state.cards[gearId!]!.attachedTo).toBe(aks);
    expect(game.state.cards[victimId!]!.attachments).toBeUndefined();
  });

  it("does nothing when the additional cost is declined", () => {
    const game = makeGame({ p1: { hand: [akshan.id] }, p2: { base: [plainGear.id] } }, defs);
    setPool(game, 4, { body: 2 });
    const [gear] = namedIn(game, "p2", "base", plainGear.id);
    game.play(akshan.id);
    game.decide(false);
    settleDecisions(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.body ?? 0).toBe(2);
    expect(namedIn(game, "p2", "base", plainGear.id)).toEqual([gear!]);
    expect(game.state.cards[gear!]!.controller).toBe("p2");
  });

  it("offers only enemy gears as targets and does nothing with none", () => {
    const game = makeGame(
      {
        p1: { hand: [akshan.id], base: [plainGear.id] },
        p2: { base: [plainGear.id, plainGear.id] },
      },
      defs,
    );
    setPool(game, 4, { body: 2 });
    const friendly = namedIn(game, "p1", "base", plainGear.id)[0]!;
    const enemies = namedIn(game, "p2", "base", plainGear.id);
    game.play(akshan.id);
    game.decide(true);
    settleDecisions(game, (options) => {
      expect(new Set(options)).toEqual(new Set(enemies));
      expect(options).not.toContain(friendly);
      return [options[0]!];
    });
    expect(game.state.cards[friendly]!.controller).toBe("p1");
    expect(namedIn(game, "p1", "base", plainGear.id)).toContain(friendly);
    expect(namedIn(game, "p1", "base", plainGear.id)).toHaveLength(2);

    const empty = makeGame({ p1: { hand: [akshan.id] } }, defs);
    setPool(empty, 4, { body: 2 });
    empty.play(akshan.id);
    empty.decide(true);
    settleDecisions(empty);
    expect(namedIn(empty, "p1", "base", akshan.id)).toHaveLength(1);
  });

  it("is deterministic", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: [akshan.id] }, p2: { base: [plainGear.id] } }, defs);
      setPool(game, 4, { body: 2 });
      game.play(akshan.id);
      game.decide(true);
      settleDecisions(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
