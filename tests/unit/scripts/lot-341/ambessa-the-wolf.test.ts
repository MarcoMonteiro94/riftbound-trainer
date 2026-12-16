import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, legalIntents, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  setPool,
  settle,
  type Game,
} from "./helpers";

const providers = DEFAULT_RULES.effectProviders;
const ambessa = free("Ambessa - The Wolf");
const poro = free("Daring Poro");
const pingSpell: CardDefinition = {
  id: "ping-enemy-spell",
  name: "Ping Enemy Spell",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  keywords: [{ id: "reaction" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "deal", target: { bound: "target" }, amount: 2 },
    ],
  },
};
const defs = defsOf(ambessa, poro, pingSpell);

const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function activateDirect(game: Game, sourceId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: sourceId as never,
    abilityId: "kw:empower:0",
  });
}

describe("Ambessa - The Wolf: [Empower] [3][body]. [Empowered][>] +3 Might and can't be dealt damage unless in combat.", () => {
  it("is registered with Empower 3 body and the Empowered +3 Might and damage shield", () => {
    const keywords = CARD_SCRIPTS["Ambessa - The Wolf"]!.keywords!;
    expect(keywords[0]).toEqual({ id: "empower", value: { energy: 3, power: ["body"] } });
    expect(keywords.filter((keyword) => keyword.id === "empowered")).toHaveLength(2);
  });

  it("empowers for 3 Energy and a body Rune, gaining +3 Might", () => {
    const game = makeGame({ p1: { base: [ambessa.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", ambessa.id);
    expect(mightOf(game, unit!)).toBe(4);
    setPool(game, 3, { body: 1 });
    activateDirect(game, unit!);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.body ?? 0).toBe(0);
    expect(game.state.cards[unit!]!.empowered).toBe(true);
    expect(mightOf(game, unit!)).toBe(7);
    expect(
      legalIntents(game.state, "p1", game.defs).some(
        (intent) => intent.type === "activateAbility" && intent.abilityId === "kw:empower:0",
      ),
    ).toBe(false);
  });

  it("rejects Empower without the body Rune or the Energy", () => {
    const game = makeGame({ p1: { base: [ambessa.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", ambessa.id);
    setPool(game, 3);
    expect(rejectionOf(() => activateDirect(game, unit!)).code).toBe("cannot_pay_cost");
    setPool(game, 2, { body: 1 });
    expect(rejectionOf(() => activateDirect(game, unit!)).code).toBe("cannot_pay_cost");
    expect(game.state.cards[unit!]!.empowered ?? false).toBe(false);
  });

  it("prevents spell damage outside combat but takes it while in combat", () => {
    const outOfCombat = makeGame(
      {
        p1: { base: [ambessa.id] },
        p2: { hand: [pingSpell.id] },
      },
      defs,
    );
    const [ambessaId] = namedIn(outOfCombat, "p1", "base", ambessa.id);
    outOfCombat.edit((draft) => {
      draft.cards[ambessaId!]!.empowered = true;
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    outOfCombat.play(pingSpell.id, { seat: "p2" });
    resolveAll(outOfCombat);
    expect(outOfCombat.state.cards[ambessaId!]!.damage).toBe(0);

    const unempowered = makeGame(
      { p1: { base: [ambessa.id] }, p2: { hand: [pingSpell.id] } },
      defs,
    );
    const [plainId] = namedIn(unempowered, "p1", "base", ambessa.id);
    unempowered.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    unempowered.play(pingSpell.id, { seat: "p2" });
    resolveAll(unempowered);
    expect(unempowered.state.cards[plainId!]!.damage).toBe(2);

    const inCombat = makeGame(
      {
        p1: { base: [ambessa.id] },
        p2: { base: [poro.id], hand: [pingSpell.id] },
      },
      defs,
    );
    const [inCombatId] = namedIn(inCombat, "p1", "base", ambessa.id);
    const [defender] = namedIn(inCombat, "p2", "base", poro.id);
    placeAt(inCombat, 0, "p2", [defender!]);
    inCombat.edit((draft) => void (draft.cards[inCombatId!]!.empowered = true));
    attack(inCombat, [inCombatId!]);
    resolveAll(inCombat);
    settle(inCombat);
    expect(inCombat.state.showdown?.kind).toBe("combat");
    if (inCombat.state.showdown?.focus === "p1") {
      inCombat.apply({ type: "passFocus", seat: "p1" });
    }
    expect(inCombat.state.showdown?.focus).toBe("p2");
    inCombat.play(pingSpell.id, { seat: "p2" });
    for (let i = 0; i < 4 && inCombat.state.chain.items.length > 0; i += 1) {
      const priority = inCombat.state.chain.priority;
      if (priority !== null) inCombat.apply({ type: "passPriority", seat: priority });
    }
    expect(inCombat.state.cards[inCombatId!]!.damage).toBe(2);
  });
});
