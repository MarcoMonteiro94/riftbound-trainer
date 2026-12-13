import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  applyIntent,
  DEFAULT_RULES,
  getMight,
  hashState,
  moveCard,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { BASIC_RUNE_SCRIPTS, CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { ANNIE_FIERY } from "@/lib/sim/scripts/cards/annie-fiery";
import { GAREN_COMMANDER } from "@/lib/sim/scripts/cards/garen-commander";
import { scenario } from "./harness";

/**
 * Starter lot #103: the passives of the starters. "Other friendly units have +1 Might here."
 * (Garen - Commander) and "Your spells and abilities deal 1 Bonus Damage." (Annie - Fiery).
 * The cards are the catalog's; the damage sources (a spell, an ability) are test-local
 * scripts, since the real ones belong to other lots.
 */
const LOT = [ANNIE_FIERY, GAREN_COMMANDER];

const def = (name: string) => toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {});
const fiery = def("Annie - Fiery");
const commander = def("Garen - Commander");
const rugged = def("Garen - Rugged");
const sergeant = def("Vanguard Sergeant");

const AT_BATTLEFIELD = { type: "unit", location: "battlefield" } as const;
const spell = (id: string): CardDefinition => ({
  id,
  name: id,
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
});
// A unit with the ability "[Exhaust]: Deal 2 to a unit at a battlefield."
const pinger: CardDefinition = {
  id: "pinger",
  name: "pinger",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 1,
  tags: [],
};

const defs = {
  ...Object.fromEntries([fiery, commander, rugged, sergeant].map((card) => [card.id, card])),
  bolt: spell("bolt"),
  blast: spell("blast"),
  pinger,
};
const scripts = [
  ...BASIC_RUNE_SCRIPTS,
  ...LOT,
  // "Deal 2 to a unit at a battlefield."
  {
    name: "bolt",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: AT_BATTLEFIELD,
          count: { exact: 1 },
          bind: "t",
        },
        { kind: "deal", target: { bound: "t" }, amount: 2 },
      ],
    },
  },
  // "Deal 3 to all enemy units at a battlefield."
  {
    name: "blast",
    abilities: [],
    effect: {
      kind: "deal",
      target: { type: "unit", controller: "enemy", location: "battlefield" },
      amount: 3,
    },
  },
  {
    name: "pinger",
    abilities: [
      {
        id: "ping",
        kind: "activated",
        cost: { exhaustSelf: true },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "choose", filter: AT_BATTLEFIELD, count: { exact: 1 }, bind: "t" },
            { kind: "deal", target: { bound: "t" }, amount: 2 },
          ],
        },
      },
    ],
  },
];

const providers = DEFAULT_RULES.effectProviders;

type Game = ReturnType<typeof makeGame>;
const makeGame = (setup: Parameters<typeof scenario>[0]) => scenario(setup, defs, scripts);
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);
const damageOf = (game: Game, id: CardInstanceId) => game.state.cards[id]!.damage;
const place = (game: Game, id: CardInstanceId, index: 0 | 1 | "base") =>
  game.edit((draft) => {
    if (index === "base") moveCard(draft, id, { zone: "base", seat: draft.cards[id]!.controller });
    else moveCard(draft, id, { zone: "battlefield", battlefield: index, slot: "units" });
  });
const idOf = (game: Game, defId: string, nth = 0) =>
  Object.values(game.state.cards).filter((card) => card.defId === defId)[nth]!.id;

describe("the lot's scripts", () => {
  it("pass buildScriptMap and are registered by name", () => {
    expect(Object.keys(buildScriptMap(LOT)).sort()).toEqual(["Annie - Fiery", "Garen - Commander"]);
    for (const { name } of LOT) expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
  });

  it("make toCardDefinition carry one passive each", () => {
    for (const { name } of LOT) {
      const definition = toCardDefinition(findCatalogCard(name)!);
      expect(definition.abilities, name).toHaveLength(1);
      expect(definition.abilities![0]).toMatchObject({ kind: "passive" });
    }
  });
});

describe("Garen - Commander: other friendly units have +1 Might here", () => {
  it("gives +1 to the other friendly units in the same Base, never to itself", () => {
    const game = makeGame({ p1: { base: [commander.id, sergeant.id, rugged.id] } });
    expect(mightOf(game, idOf(game, commander.id))).toBe(5);
    expect(mightOf(game, idOf(game, sergeant.id))).toBe(5);
    expect(mightOf(game, idOf(game, rugged.id))).toBe(6);
  });

  it("gives +1 to the friendly units at its battlefield only", () => {
    const game = makeGame({
      p1: { base: [commander.id, sergeant.id, sergeant.id, sergeant.id] },
    });
    const commanderId = idOf(game, commander.id);
    const [together, elsewhere, home] = [0, 1, 2].map((n) => idOf(game, sergeant.id, n));
    place(game, commanderId, 0);
    place(game, together!, 0);
    place(game, elsewhere!, 1);
    expect(mightOf(game, commanderId)).toBe(5);
    expect(mightOf(game, together!)).toBe(5);
    expect(mightOf(game, elsewhere!)).toBe(4);
    expect(mightOf(game, home!)).toBe(4);
  });

  it("does not buff enemy units at the same battlefield", () => {
    const game = makeGame({ p1: { base: [commander.id] }, p2: { base: [sergeant.id] } });
    const enemy = idOf(game, sergeant.id);
    place(game, idOf(game, commander.id), 0);
    place(game, enemy, 0);
    expect(mightOf(game, enemy)).toBe(4);
  });

  it("turns on and off with where it is: it follows the Commander when it moves", () => {
    const game = makeGame({ p1: { base: [commander.id, sergeant.id] } });
    const commanderId = idOf(game, commander.id);
    const unit = idOf(game, sergeant.id);
    place(game, unit, 0);
    expect(mightOf(game, unit)).toBe(4);
    place(game, commanderId, 0);
    expect(mightOf(game, unit)).toBe(5);
    place(game, commanderId, 1);
    expect(mightOf(game, unit)).toBe(4);
  });

  it("is off while the card is in the hand and ends when it leaves the board", () => {
    const game = makeGame({ p1: { hand: [commander.id], base: [sergeant.id] } });
    const unit = idOf(game, sergeant.id);
    expect(mightOf(game, unit)).toBe(4);
    place(game, game.state.players.p1.hand[0]!, "base");
    expect(mightOf(game, unit)).toBe(5);
    // Entering the board makes a new object (124), so the card has a new id.
    const card = idOf(game, commander.id);
    game.edit((draft) => {
      moveCard(draft, card, { zone: "trash", seat: "p1" });
    });
    expect(mightOf(game, unit)).toBe(4);
  });

  it("two Commanders buff each other, one each (no self-buff, no double count)", () => {
    const game = makeGame({ p1: { base: [commander.id, commander.id, sergeant.id] } });
    expect(mightOf(game, idOf(game, commander.id, 0))).toBe(6);
    expect(mightOf(game, idOf(game, commander.id, 1))).toBe(6);
    expect(mightOf(game, idOf(game, sergeant.id))).toBe(6);
  });
});

describe("Annie - Fiery: your spells and abilities deal 1 Bonus Damage", () => {
  const withEnemy = (p1: { hand?: string[]; base?: string[] }) => {
    const game = makeGame({ p1, p2: { base: [rugged.id, rugged.id] } });
    const [first, second] = game.state.players.p2.base;
    place(game, first!, 0);
    place(game, second!, 0);
    return { game, first: first!, second: second! };
  };
  const cast = (game: Game, defId: string, ...answers: unknown[]) => {
    game.play(defId);
    for (const answer of answers) if (game.state.pendingDecision) game.decide(answer);
    game.passBoth();
  };

  it("adds 1 to a spell's Deal while Annie is on the board", () => {
    const { game, first } = withEnemy({ hand: ["bolt"], base: [fiery.id] });
    cast(game, "bolt", [first]);
    expect(damageOf(game, first)).toBe(3);
  });

  it("adds nothing while Annie is only in the hand", () => {
    const inHand = withEnemy({ hand: ["bolt", fiery.id] });
    cast(inHand.game, "bolt", [inHand.first]);
    expect(damageOf(inHand.game, inHand.first)).toBe(2);
  });

  it("stops when Annie leaves the board", () => {
    const { game, first } = withEnemy({ hand: ["bolt"], base: [fiery.id] });
    game.edit((draft) => {
      moveCard(draft, idOf(game, fiery.id), { zone: "trash", seat: "p1" });
    });
    cast(game, "bolt", [first]);
    expect(damageOf(game, first)).toBe(2);
  });

  it("an area spell deals +1 to each unit on its own", () => {
    const { game, first, second } = withEnemy({ hand: ["blast"], base: [fiery.id] });
    cast(game, "blast");
    expect([damageOf(game, first), damageOf(game, second)]).toEqual([4, 4]);
  });

  it("an area spell without Annie deals the printed amount", () => {
    const { game, first, second } = withEnemy({ hand: ["blast"] });
    cast(game, "blast");
    expect([damageOf(game, first), damageOf(game, second)]).toEqual([3, 3]);
  });

  it("adds to the damage of an ability as well", () => {
    const game = makeGame({
      p1: { base: [fiery.id, "pinger"] },
      p2: { base: [rugged.id] },
    });
    const target = game.state.players.p2.base[0]!;
    place(game, target, 0);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: idOf(game, "pinger"),
      abilityId: "ping",
    });
    if (game.state.pendingDecision) game.decide([target]);
    game.passBoth();
    expect(damageOf(game, target)).toBe(3);
  });

  it("two Annies sum their Bonus Damage and apply it once (714)", () => {
    const { game, first } = withEnemy({ hand: ["bolt"], base: [fiery.id, fiery.id] });
    cast(game, "bolt", [first]);
    expect(damageOf(game, first)).toBe(4);
  });

  it("does not boost the opponent's spells", () => {
    const game = makeGame({ p1: { hand: ["bolt"] }, p2: { base: [fiery.id, rugged.id] } });
    const target = idOf(game, rugged.id);
    place(game, target, 0);
    cast(game, "bolt", [target]);
    expect(damageOf(game, target)).toBe(2);
  });

  describe("Combat Damage takes no Bonus Damage", () => {
    /** p1 moves `movers` to the battlefield held by p2's Garen - Rugged; returns the damage it takes. */
    function combatDamageToDefender(movers: string[]) {
      const game = makeGame({ p1: { base: movers }, p2: { base: [rugged.id] } });
      const defender = game.state.players.p2.base[0]!;
      const field = game.state.battlefields[0]!.card;
      game.edit((draft) => {
        draft.players.p2.base = [];
        draft.battlefields[0]!.units.push(defender);
        draft.battlefields[0]!.controller = "p2";
      });
      game.apply({
        type: "standardMove",
        seat: "p1",
        unitIds: [...game.state.players.p1.base],
        destination: { kind: "battlefield", id: field },
      });
      const events = [
        game.apply({ type: "passFocus", seat: "p1" }),
        game.apply({ type: "passFocus", seat: "p2" }),
      ].flatMap((result) => result.events);
      // With two Attackers the Defender assigns its damage too: lethal to each in order.
      while (game.state.pendingDecision?.kind === "assignCombatDamage") {
        const [option] = game.state.pendingDecision.options as unknown as {
          total: number;
          targets: { id: string }[];
        }[];
        let left = option!.total;
        const answer: Record<string, number> = {};
        for (const { id, lethalRemaining } of option!.targets as unknown as {
          id: string;
          lethalRemaining: number;
        }[]) {
          answer[id] = Math.min(left, lethalRemaining);
          left -= answer[id]!;
        }
        events.push(...game.decide(answer).events);
      }
      return events
        .filter((event) => event.kind === "damageDealt" && event.target === defender)
        .reduce((sum, event) => sum + (event.kind === "damageDealt" ? event.amount : 0), 0);
    }

    it("Annie fighting deals her Might, no more", () => {
      expect(combatDamageToDefender([fiery.id])).toBe(4);
    });

    it("her side deals the sum of Might as it always did", () => {
      expect(combatDamageToDefender([fiery.id, sergeant.id])).toBe(8);
    });
  });

  it("replays the cast to the same state", () => {
    const { game, first } = withEnemy({ hand: ["bolt"], base: [fiery.id] });
    const initialState = game.state;
    const intents = [game.play("bolt").intent];
    const decision = game.state.pendingDecision;
    if (decision) {
      intents.push(game.decide([first]).intent);
    }
    while (game.state.chain.items.length > 0) {
      const seat = game.state.chain.priority!;
      intents.push(game.apply({ type: "passPriority", seat }).intent);
    }
    expect(damageOf(game, first)).toBe(3);
    let replayed = initialState;
    for (const intent of intents) replayed = applyIntent(replayed, intent, game.defs).state;
    expect(hashState(replayed)).toBe(hashState(game.state));
  });
});
