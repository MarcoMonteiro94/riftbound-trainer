import { describe, expect, it } from "vitest";
import type { CardDefinition, CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  driveWith,
  field,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
} from "./helpers";

const dragon = free("Corrupted Dragon");
const poro = free("Daring Poro");

const five: CardDefinition = {
  id: "five-unit",
  name: "Five Unit",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 5,
  tags: [],
};
const six: CardDefinition = {
  id: "six-unit",
  name: "Six Unit",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 6,
  tags: [],
};
const defs = defsOf(dragon, poro, five, six);

function playDragon(yourPoints: number) {
  const game = makeGame({ p1: { hand: [dragon.id] } }, defs);
  game.edit((draft) => {
    draft.players.p1.points = yourPoints;
  });
  game.play(dragon.id);
  resolveAll(game);
  return game;
}

interface AttackSetup {
  readonly small: CardInstanceId;
  readonly fiveId: CardInstanceId;
  readonly bigHere: CardInstanceId;
  readonly bigAway: CardInstanceId;
  readonly dragonId: CardInstanceId;
}

function attackWithDragon(accept: boolean, pick: "one" | "all" = "one") {
  const game = makeGame(
    {
      p1: { base: [dragon.id] },
      p2: { base: [poro.id, five.id, six.id, six.id] },
    },
    defs,
  );
  const [dragonId] = namedIn(game, "p1", "base", dragon.id);
  const [small] = namedIn(game, "p2", "base", poro.id);
  const [fiveId] = namedIn(game, "p2", "base", five.id);
  const [bigHere, bigAway] = namedIn(game, "p2", "base", six.id);
  placeAt(game, 0, "p2", [small!, fiveId!, bigHere!]);
  attack(game, [dragonId!]);
  settle(game);
  driveWith(game, (decision) => {
    if (decision.kind === "yesNo") return accept;
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly string[];
      expect(options).toContain(small!);
      expect(options).toContain(fiveId!);
      expect(options).not.toContain(bigHere!);
      expect(options).not.toContain(bigAway!);
      return pick === "all" ? [...options] : [small!];
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  resolveAll(game);
  const setup: AttackSetup = {
    small: small!,
    fiveId: fiveId!,
    bigHere: bigHere!,
    bigAway: bigAway!,
    dragonId: dragonId!,
  };
  return { game, ...setup };
}

describe("Corrupted Dragon: enters ready unless your score is near victory; attack may move any number of enemy units here with 5 Might or less to their base.", () => {
  it("is registered with the conditional enter-ready replacement and the optional attack move", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Corrupted Dragon")).toBe(true);
    expect(CARD_SCRIPTS["Corrupted Dragon"]!.abilities).toMatchObject([
      {
        kind: "replacement",
        event: "enterBoard",
        condition: {
          kind: "not",
          condition: { kind: "withinVictoryScore", whose: "you", distance: 3 },
        },
        replaceWith: [{ kind: "modifyEntry", exhausted: false }],
      },
      {
        kind: "triggered",
        optional: true,
        trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "choose", when: "resolution", count: "anyNumber" },
            { kind: "move", to: { baseOf: { bound: "units" } } },
          ],
        },
      },
    ]);
  });

  it("enters ready when your score is not within 3 points of the Victory Score, else exhausted", () => {
    const far = playDragon(4);
    const [farId] = namedIn(far, "p1", "base", dragon.id);
    expect(far.state.cards[farId!]!.exhausted).toBe(false);

    const near = playDragon(5);
    const [nearId] = namedIn(near, "p1", "base", dragon.id);
    expect(near.state.cards[nearId!]!.exhausted).toBe(true);
  });

  it("may move any number of enemy units here with 5 Might or less to their base, not 6+ Might units", () => {
    const { game, small, fiveId, bigHere, bigAway, dragonId } = attackWithDragon(true, "all");
    expect(field(game, 0).units).not.toContain(small);
    expect(field(game, 0).units).not.toContain(fiveId);
    expect(field(game, 0).units).toContain(bigHere);
    expect(field(game, 0).units).toContain(dragonId);
    expect(field(game, 0).units).not.toContain(bigAway);
    expect(namedIn(game, "p2", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", five.id)).toHaveLength(1);
  });

  it("accepts and moves a chosen subset, and does nothing when declined", () => {
    const one = attackWithDragon(true, "one");
    expect(field(one.game, 0).units).not.toContain(one.small);
    expect(field(one.game, 0).units).toContain(one.fiveId);
    expect(field(one.game, 0).units).toContain(one.bigHere);
    expect(field(one.game, 0).units).toContain(one.dragonId);

    const declined = attackWithDragon(false);
    expect(field(declined.game, 0).units).toContain(declined.small);
    expect(field(declined.game, 0).units).toContain(declined.fiveId);
    expect(field(declined.game, 0).units).toContain(declined.bigHere);
  });
});
