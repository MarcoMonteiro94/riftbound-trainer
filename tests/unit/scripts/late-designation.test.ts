import { describe, expect, it } from "vitest";
import {
  assertConservation,
  getMight,
  DEFAULT_RULES,
  markCleanup,
  moveCard,
  runTasks,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameEvent,
  type KeywordInstance,
} from "@/lib/sim/engine";
import { scenario } from "./harness";

/*
 * #209: the Attack Trigger of a unit that arrives after the Combat opened. The
 * `combatStarted` event covers the units there when it opens; a unit that
 * arrives later gains its designation in a Cleanup (323.2.a) and the engine
 * reports it as `unitDesignated`, which an Attack or Defend Trigger also names.
 */

const unit = (
  id: string,
  might: number,
  extra: Partial<CardDefinition> = {},
  keywords: readonly KeywordInstance[] = [],
): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
  keywords,
  ...extra,
});

/** "When I attack, draw 1." / "When I defend, draw 1." / "When a Combat starts, draw 1." */
const drawOn = (role: "attacker" | "defender" | undefined) => ({
  abilities: [
    {
      id: "trigger",
      kind: "triggered" as const,
      trigger: {
        event: "combatStarted" as const,
        ...(role === undefined ? {} : { role }),
        filter: { self: true as const },
      },
      effect: { kind: "draw" as const, amount: 1 },
    },
  ],
});

const DEFS: CardDefinitionMap = {
  filler: unit("filler", 3),
  enemy: unit("enemy", 4),
  attackDraw: unit("attackDraw", 2, drawOn("attacker")),
  defendDraw: unit("defendDraw", 2, drawOn("defender")),
  startDraw: unit("startDraw", 2, drawOn(undefined)),
  disarmer: unit("disarmer", 2, {}, [{ id: "disarm" }]),
  relocate: {
    id: "relocate",
    name: "relocate",
    type: "spell",
    domains: [],
    energyCost: 0,
    powerCost: [],
    tags: [],
    keywords: [{ id: "action" }],
  },
};

const SCRIPTS = [
  // "Move a friendly unit to a battlefield."
  {
    name: "relocate",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "friendly", location: "base" },
          count: { exact: 1 },
          bind: "u",
        },
        { kind: "choose", filter: { type: "battlefield" }, count: { exact: 1 }, bind: "b" },
        { kind: "move", units: { bound: "u" }, to: { bound: "b" } },
      ],
    },
  },
];

const DECK = ["filler", "filler", "filler", "filler", "filler", "filler"];

/**
 * p1 is Attacking battlefield 0 (p2's) with `filler`, p2 defends with `enemy`, in the
 * Combat Showdown, and p1 holds `late` in their Base and `relocate` in hand.
 */
function openCombat(late: string) {
  const game = scenario(
    {
      p1: { hand: ["relocate"], base: ["filler", late], mainDeck: DECK },
      p2: { base: ["enemy"], mainDeck: DECK },
    },
    DEFS,
    SCRIPTS,
  );
  const [attacker, arriving] = game.state.players.p1.base as [CardInstanceId, CardInstanceId];
  const defender = game.state.players.p2.base[0]!;
  const bf = game.state.battlefields[0]!.card;
  game.edit((draft) => {
    for (const id of [attacker, defender]) {
      moveCard(draft, id, { zone: "battlefield", battlefield: 0, slot: "units" });
    }
    const field = draft.battlefields[0]!;
    field.controller = "p2";
    field.contestedBy = "p1";
    draft.showdown = {
      battlefield: bf,
      kind: "combat",
      focus: "p1",
      focusPasses: [],
      combat: {
        attacker: "p1",
        defender: "p2",
        designations: { [attacker]: "attacker", [defender]: "defender" },
        step: "showdown",
      },
    };
  });
  assertConservation(game.state);
  return { game, attacker, arriving, defender, bf };
}

type Open = ReturnType<typeof openCombat>;

/** p1 moves `arriving` to the battlefield and the spell resolves; returns the events. */
function arrive({ game, bf }: Open): GameEvent[] {
  const events: GameEvent[] = [];
  events.push(...game.play("relocate").events);
  // The unit is the only one in the Base: chosen for the player.
  events.push(...game.decide([bf]).events);
  for (let pass = 0; pass < 2 && game.state.chain.items.length > 0; pass += 1) {
    events.push(...game.apply({ type: "passPriority", seat: game.state.chain.priority! }).events);
  }
  return events;
}

describe("the Attack Trigger of a unit that arrives after the Combat opened (#209, 383.4.e)", () => {
  it("the unit gains the Attacker designation in the Cleanup and reports it", () => {
    const state = openCombat("attackDraw");
    const events = arrive(state);
    const { game, arriving, bf } = state;
    expect(game.state.showdown!.combat!.designations[arriving]).toBe("attacker");
    expect(events).toContainEqual({
      kind: "unitDesignated",
      battlefield: bf,
      unit: arriving,
      role: "attacker",
      seat: "p1",
    });
    // The two units there when the Combat opened are not reported again.
    expect(events.filter((event) => event.kind === "unitDesignated")).toHaveLength(1);
  });

  it("its 'when I attack' trigger goes on the chain and resolves", () => {
    const state = openCombat("attackDraw");
    const { game } = state;
    const handBefore = game.state.players.p1.hand.length;
    arrive(state);
    expect(game.state.chain.items).toMatchObject([{ origin: "triggered", controller: "p1" }]);
    game.passBoth();
    // The spell left the hand, the trigger drew 1.
    expect(game.state.players.p1.hand.length).toBe(handBefore - 1 + 1);
  });

  it("[Disarm] (an Attack Trigger) of the late unit gives -1 Might to an enemy unit here", () => {
    const state = openCombat("disarmer");
    const { game, defender } = state;
    arrive(state);
    expect(game.state.chain.items).toMatchObject([
      { origin: "triggered", abilityId: "kw:disarm:0" },
    ]);
    game.passBoth();
    expect(getMight(game.state, game.defs, defender, DEFAULT_RULES.effectProviders)).toBe(3);
  });

  it("a Defend Trigger does not fire for a unit that arrives as an Attacker", () => {
    const state = openCombat("defendDraw");
    arrive(state);
    expect(state.game.state.chain.items).toEqual([]);
  });

  it("neither does a 'when a Combat starts' trigger: that Combat started already", () => {
    const state = openCombat("startDraw");
    arrive(state);
    expect(state.game.state.chain.items).toEqual([]);
  });

  it("a unit that changes controller to the Attacker's side gets the designation and its trigger", () => {
    const { game, defender } = openCombat("filler");
    game.edit((draft) => {
      draft.cards[defender]!.defId = "attackDraw";
    });
    // p1 takes the Defender: it was a Defender and becomes an Attacker (323.2.b).
    const events: GameEvent[] = [];
    game.edit((draft) => {
      draft.cards[defender]!.controller = "p1";
      markCleanup(draft, "statusChange");
      events.push(...runTasks(draft, { defs: game.defs, rules: DEFAULT_RULES }));
    });
    expect(game.state.showdown?.combat?.designations[defender]).toBe("attacker");
    expect(events).toContainEqual(
      expect.objectContaining({ kind: "unitDesignated", unit: defender, role: "attacker" }),
    );
  });
});
