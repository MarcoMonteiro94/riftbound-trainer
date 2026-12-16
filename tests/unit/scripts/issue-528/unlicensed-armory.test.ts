import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  setPool,
  type Game,
} from "../lot-336/helpers";

const armory = free("Unlicensed Armory");
const ally = free("Daring Poro");
const other = free("Vanguard Sergeant");
const enemy = free("Vanguard Sergeant");

const killProbe: CardDefinition = {
  id: "kill-probe",
  name: "Kill Probe",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  keywords: [{ id: "reaction" }],
};
const KILL_SCRIPT = {
  name: "Kill Probe",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      { kind: "kill", target: { bound: "target" } },
    ],
  },
};
const defs = defsOf(armory, ally, other, enemy, killProbe);
const filling = (n = 6) => Array<string>(n).fill(other.id);

function setup(options: { fury?: number; exhausted?: boolean; withAlly?: boolean } = {}) {
  const game = makeGame(
    {
      p1: {
        base: [armory.id, other.id, ...(options.withAlly === false ? [] : [ally.id])],
        hand: [other.id, killProbe.id],
        mainDeck: filling(),
      },
      p2: { base: [enemy.id], mainDeck: filling() },
    },
    defs,
    [KILL_SCRIPT],
  );
  const [gear] = namedIn(game, "p1", "base", armory.id);
  const [discard] = namedIn(game, "p1", "hand", other.id);
  const [allyId] = namedIn(game, "p1", "base", ally.id);
  const [otherId] = namedIn(game, "p1", "base", other.id);
  if (allyId !== undefined) placeAt(game, 0, "p1", [allyId]);
  if (options.withAlly !== false) placeAt(game, 0, "p1", [otherId!]);
  setPool(game, 0, { fury: options.fury ?? 1 });
  game.edit((draft) => {
    if (options.exhausted === true) draft.cards[gear!]!.exhausted = true;
  });
  return {
    game,
    gear: gear!,
    discard: discard!,
    target: allyId ?? otherId!,
    other: otherId!,
    otherDefId: other.id,
  };
}

function activate(
  game: Game,
  gear: string,
  discard: string,
  target: string,
  extra: { yesNo?: boolean } = {},
) {
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear as never,
    abilityId: "discardExhaustProtectUnit",
  });
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly string[];
      if (options.includes(discard)) return [discard];
      if (options.includes(target)) return [target];
      throw new Error(`Unexpected options ${options.join(", ")}`);
    }
    if (decision.kind === "yesNo") return extra.yesNo ?? true;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

function kill(game: Game, target: string, payFury: boolean | null = true) {
  let asked = false;
  game.play(killProbe.id);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return [target];
    if (decision.kind === "yesNo") {
      asked = true;
      return payFury ?? true;
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return asked;
}

describe("Unlicensed Armory: discard 1, exhaust: the next time a friendly unit dies this turn, you may pay [fury] to recall it exhausted instead.", () => {
  it("is registered with the activated ability and the delayed paid replacement", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Unlicensed Armory")).toBe(true);
    expect(hasRulesScript("Unlicensed Armory")).toBe(true);
    expect(cardRulesSupport(findCatalogCard("Unlicensed Armory")!)).toBe(true);
    expect(CARD_SCRIPTS["Unlicensed Armory"]!.abilities).toMatchObject([
      {
        id: "discardExhaustProtectUnit",
        kind: "activated",
        cost: { discard: { count: 1 }, exhaustSelf: true },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "choose", filter: { type: "unit", controller: "friendly" } },
            {
              kind: "createDelayed",
              delayed: {
                window: { duration: "thisTurn", once: true },
                ability: {
                  kind: "replacement",
                  event: "kill",
                  mode: "instead",
                  may: true,
                  cost: { power: ["fury"] },
                },
              },
            },
          ],
        },
      },
    ]);
  });

  it("discards 1, exhausts itself, chooses a friendly unit and registers the replacement", () => {
    const { game, gear, discard, target } = setup();
    activate(game, gear, discard, target);
    expect(game.state.cards[gear]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "trash", other.id)).toHaveLength(1);
    expect(game.state.replacements).toHaveLength(1);
    expect(game.state.replacements[0]).toMatchObject({
      controller: "p1",
      script: { once: true, ability: { event: "kill", may: true } },
    });
  });

  it("pays [fury] to recall the chosen unit exhausted instead of dying", () => {
    const { game, gear, discard, target } = setup({ fury: 1 });
    activate(game, gear, discard, target);
    const asked = kill(game, target);
    expect(asked).toBe(true);
    expect(game.state.cards[target]).toMatchObject({ exhausted: true, controller: "p1" });
    expect(game.state.players.p1.base).toContain(target);
    expect(game.state.battlefields[0]!.units).not.toContain(target);
    expect(namedIn(game, "p1", "trash", ally.id)).toHaveLength(0);
    expect(game.state.runePools.p1.power.fury ?? 0).toBe(0);
    expect(game.state.replacements).toHaveLength(0);
  });

  it("declining the payment lets the unit die and keeps the [fury]", () => {
    const { game, gear, discard, target } = setup({ fury: 1 });
    activate(game, gear, discard, target);
    expect(kill(game, target, false)).toBe(true);
    expect(game.state.cards[target]).toBeUndefined();
    expect(namedIn(game, "p1", "trash", ally.id)).toHaveLength(1);
    expect(game.state.runePools.p1.power.fury ?? 0).toBe(1);
  });

  it("does not offer the payment without [fury]: the unit dies normally", () => {
    const { game, gear, discard, target } = setup({ fury: 0 });
    activate(game, gear, discard, target);
    expect(kill(game, target, null)).toBe(false);
    expect(game.state.cards[target]).toBeUndefined();
    expect(namedIn(game, "p1", "trash", ally.id)).toHaveLength(1);
  });

  it("protects only the chosen unit", () => {
    const { game, gear, discard, target, other, otherDefId } = setup({ fury: 1 });
    activate(game, gear, discard, target);
    expect(kill(game, other, true)).toBe(false);
    expect(game.state.cards[other]).toBeUndefined();
    expect(namedIn(game, "p1", "trash", otherDefId)).toHaveLength(2);
    expect(game.state.cards[target]).toBeDefined();
  });

  it("expires at the end of the turn", () => {
    const { game, gear, discard, target } = setup({ fury: 1 });
    activate(game, gear, discard, target);
    game.apply({ type: "endTurn", seat: "p1" });
    game.apply({ type: "endTurn", seat: "p2" });
    expect(game.state.replacements).toHaveLength(0);
    expect(kill(game, target, true)).toBe(false);
    expect(game.state.cards[target]).toBeUndefined();
  });

  it("rejects activation without a card to discard, a ready gear or a friendly unit", () => {
    const noDiscard = makeGame({ p1: { base: [armory.id, ally.id], hand: [] } }, defs, [
      KILL_SCRIPT,
    ]);
    const [gear] = namedIn(noDiscard, "p1", "base", armory.id);
    expect(
      rejectionOf(() =>
        noDiscard.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "discardExhaustProtectUnit",
        }),
      ).code,
    ).toBe("cannot_pay_cost");

    const exhausted = setup({ exhausted: true });
    expect(
      rejectionOf(() =>
        exhausted.game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: exhausted.gear as never,
          abilityId: "discardExhaustProtectUnit",
        }),
      ).code,
    ).toBe("card_exhausted");

    const lonely = makeGame(
      { p1: { base: [armory.id], hand: [other.id] }, p2: { base: [enemy.id] } },
      defs,
      [KILL_SCRIPT],
    );
    const [lonelyGear] = namedIn(lonely, "p1", "base", armory.id);
    expect(
      rejectionOf(() =>
        lonely.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: lonelyGear!,
          abilityId: "discardExhaustProtectUnit",
        }),
      ).code,
    ).toBe("no_legal_targets");
  });

  it("replays deterministically and keeps hidden hands hidden", () => {
    const run = () => {
      const { game, gear, discard, target } = setup({ fury: 1 });
      activate(game, gear, discard, target);
      kill(game, target);
      return game;
    };
    const first = run();
    const second = run();
    expect(hashState(first.state)).toBe(hashState(second.state));
    const opponent = projectState(first.state, "p2");
    for (const handle of opponent.players.p1.hand) {
      expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
    }
  });
});
