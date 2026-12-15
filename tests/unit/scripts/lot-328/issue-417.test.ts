import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf, type CardDefinition } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  conquerWith,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const providers = DEFAULT_RULES.effectProviders;

/** Drives decisions and priority passes until the chain is empty and the walk settles. */
function drive(
  game: Game,
  answer: (decision: NonNullable<Game["state"]["pendingDecision"]>) => unknown,
): void {
  for (let guard = 0; guard < 120; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      game.decide(answer(decision));
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The chain did not settle");
}

const gust = free("Gust");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const ruination = free("The Ruination");
const shadowCall = free("Shadow's Call");

describe("#417: phase condition (LeBlanc - Fragmented)", () => {
  const leblanc = free("LeBlanc - Fragmented");
  const defs = defsOf(leblanc, ruination, shadowCall, gust);

  it("is registered with Assault and the conditional Deathknell", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "LeBlanc - Fragmented")).toBe(true);
    expect(CARD_SCRIPTS["LeBlanc - Fragmented"]!.keywords).toMatchObject([
      { id: "assault" },
      {
        id: "deathknell",
        ability: {
          trigger: { event: "unitKilled", filter: { self: true } },
          effect: {
            kind: "if",
            condition: { kind: "phase", phase: "beginning", whose: "you" },
            then: { kind: "draw", amount: 2 },
            else: { kind: "draw", amount: 1 },
          },
        },
      },
    ]);
  });

  it("draws 2 when it dies during its controller's Beginning Phase", () => {
    const game = makeGame(
      {
        p1: {
          hand: [shadowCall.id],
          base: [leblanc.id],
          mainDeck: Array<string>(10).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(10).fill(gust.id) },
      },
      defs,
    );
    game.play(shadowCall.id);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", leblanc.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toContainEqual({
      id: "temporary",
    });
    game.apply({ type: "endTurn", seat: "p1" });
    drive(game, () => []);
    game.apply({ type: "endTurn", seat: "p2" });
    drive(game, () => []);
    expect(game.state.cards[unit!]).toBeUndefined();
    expect(namedIn(game, "p1", "trash", leblanc.id)).toHaveLength(1);
    // 2 from Shadow's Call, 2 from the Deathknell in the Beginning Phase, 1 from the Draw Phase.
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(5);
  });

  it("draws 1 when it dies outside the Beginning Phase", () => {
    const game = makeGame(
      {
        p1: {
          hand: [ruination.id],
          base: [leblanc.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    game.play(ruination.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", leblanc.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });
});

describe("#417: event battlefield for tokens, copies and effect filters (LeBlanc - Deceiver)", () => {
  const deceiver = free("LeBlanc - Deceiver");
  const defs = defsOf(deceiver, sergeant, gust, poro);

  function conquerTriggered(game: Game) {
    const [mine] = namedIn(game, "p1", "base", sergeant.id);
    conquerWith(game, [mine!], 0);
    return mine!;
  }

  it("is registered with the optional discard-and-exhaust trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "LeBlanc - Deceiver")).toBe(true);
    expect(CARD_SCRIPTS["LeBlanc - Deceiver"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", player: "you" },
      optional: true,
      cost: { discard: { count: 1 }, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "playToken",
            token: "Reflection",
            count: 1,
            location: "eventBattlefield",
            exhausted: false,
          },
          { kind: "doThis" },
        ],
      },
    });
  });

  it("discards 1, exhausts the legend and plays a ready Reflection copy there with Temporary", () => {
    const game = makeGame(
      {
        p1: {
          legend: deceiver.id,
          base: [sergeant.id],
          hand: [gust.id, gust.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    const [legend] = namedIn(game, "p1", "legendZone", deceiver.id);
    const mine = conquerTriggered(game);
    const seen: string[] = [];
    drive(game, (decision) => {
      if (decision.kind === "yesNo") {
        seen.push("yesNo");
        return true;
      }
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly string[];
        if (options.every((id) => game.state.players.p1.hand.includes(id as never))) {
          seen.push("discard");
          return [options[0]!];
        }
        seen.push("model");
        return [options[0]!];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(seen).toEqual(["yesNo", "discard"]);
    expect(game.state.cards[legend!]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    const field = game.state.battlefields[0]!;
    expect(field.units).toContain(mine);
    const token = field.units.find((id) => game.state.cards[id]!.token);
    expect(token).toBeDefined();
    expect(game.state.cards[token!]).toMatchObject({
      defId: sergeant.id,
      owner: "p1",
      controller: "p1",
      token: true,
      exhausted: false,
    });
    expect(getMight(game.state, game.defs, token!, providers)).toBe(4);
    expect(keywordsOf(game.state, game.defs, token!, providers)).toContainEqual({
      id: "temporary",
    });
    // The token sits at the event battlefield, not at its controller's Base.
    expect(game.state.players.p1.base).not.toContain(token);
  });

  it("does nothing when declined", () => {
    const game = makeGame(
      {
        p1: {
          legend: deceiver.id,
          base: [sergeant.id],
          hand: [gust.id, gust.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    const [legend] = namedIn(game, "p1", "legendZone", deceiver.id);
    conquerTriggered(game);
    drive(game, (decision) => {
      if (decision.kind === "yesNo") return false;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[legend!]!.exhausted).toBe(false);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(2);
    expect(game.state.battlefields[0]!.units.filter((id) => game.state.cards[id]!.token)).toEqual(
      [],
    );
  });

  it("cannot say yes without a card to discard", () => {
    const game = makeGame(
      {
        p1: {
          legend: deceiver.id,
          base: [sergeant.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    conquerTriggered(game);
    const decision = game.state.pendingDecision!;
    expect(decision).toMatchObject({ kind: "yesNo", seat: "p1" });
    expect(rejectionOf(() => game.decide(true)).code).toBe("invalid_intent");
    drive(game, () => false);
    expect(game.state.players.p1.hand).toHaveLength(0);
  });

  it("createToken and effect filters read the event battlefield", () => {
    const probe: CardDefinition = {
      id: "probe",
      name: "Event Probe",
      type: "unit",
      domains: [],
      energyCost: 0,
      powerCost: [],
      might: 1,
      tags: [],
    };
    const probeScript = {
      name: "Event Probe",
      abilities: [
        {
          id: "onScoreToken",
          kind: "triggered",
          trigger: { event: "scored", player: "you" },
          effect: {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "unit", atEventBattlefield: true },
                count: { exact: 1 },
                bind: "model",
              },
              {
                kind: "createToken",
                token: "Reflection",
                count: 1,
                location: "eventBattlefield",
                exhausted: false,
                copyFrom: { bound: "model" },
              },
            ],
          },
        },
      ],
    };
    const probeDefs = defsOf(probe, sergeant, gust);
    const game = makeGame(
      {
        p1: { base: [probe.id, sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      probeDefs,
      [probeScript],
    );
    const [mine] = namedIn(game, "p1", "base", sergeant.id);
    conquerWith(game, [mine!], 0);
    resolveAll(game);
    const field = game.state.battlefields[0]!;
    const token = field.units.find((id) => game.state.cards[id]!.token);
    expect(token).toBeDefined();
    expect(game.state.cards[token!]).toMatchObject({
      defId: sergeant.id,
      controller: "p1",
      exhausted: false,
    });
  });
});

describe("#417: deaths during the Beginning Phase (Shadow Watcher)", () => {
  const watcher = free("Shadow Watcher");
  const defs = defsOf(watcher, poro, shadowCall, ruination, gust);

  it("is registered with the conditional ready replacement", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Shadow Watcher")).toBe(true);
    expect(CARD_SCRIPTS["Shadow Watcher"]!.abilities[0]).toMatchObject({
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: { kind: "unitDiedThisTurn", whose: "you", during: "beginningPhase" },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    });
  });

  it("enters ready when a friendly unit died during its controller's Beginning Phase", () => {
    const game = makeGame(
      {
        p1: {
          hand: [shadowCall.id, watcher.id],
          base: [poro.id],
          mainDeck: Array<string>(10).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(10).fill(gust.id) },
      },
      defs,
    );
    const [friendly] = namedIn(game, "p1", "base", poro.id);
    game.play(shadowCall.id);
    resolveAll(game);
    game.apply({ type: "endTurn", seat: "p1" });
    drive(game, () => []);
    game.apply({ type: "endTurn", seat: "p2" });
    drive(game, () => []);
    expect(game.state.cards[friendly!]).toBeUndefined();
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(game.state.unitDeathsDuringBeginningThisTurn.p1).toBe(1);
    game.play(watcher.id);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", watcher.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);
  });

  it("enters exhausted when no friendly unit died, or one died outside the Beginning Phase", () => {
    const none = makeGame({ p1: { hand: [watcher.id], base: [poro.id] } }, defs);
    none.play(watcher.id);
    resolveAll(none);
    const [noneUnit] = namedIn(none, "p1", "base", watcher.id);
    expect(none.state.cards[noneUnit!]!.exhausted).toBe(true);

    const mainDeath = makeGame({ p1: { hand: [ruination.id, watcher.id], base: [poro.id] } }, defs);
    mainDeath.play(ruination.id);
    resolveAll(mainDeath);
    expect(mainDeath.state.unitDeathsThisTurn.p1).toBe(1);
    expect(mainDeath.state.unitDeathsDuringBeginningThisTurn.p1).toBe(0);
    mainDeath.play(watcher.id);
    resolveAll(mainDeath);
    const [unit] = namedIn(mainDeath, "p1", "base", watcher.id);
    expect(mainDeath.state.cards[unit!]!.exhausted).toBe(true);
  });
});

describe("#417: object-cost bindings (Forgotten Signpost)", () => {
  const signpost = free("Forgotten Signpost");
  const defs = defsOf(signpost, sergeant, poro, gust);

  it("is registered with the bound exhausted unit used as the destination", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Forgotten Signpost")).toBe(true);
    expect(CARD_SCRIPTS["Forgotten Signpost"]!.abilities[0]).toMatchObject({
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: {
        exhaustSelf: true,
        exhaust: { filter: { type: "unit", controller: "friendly" } },
      },
      effect: {
        kind: "move",
        units: {
          type: "unit",
          controller: "friendly",
          not: { in: { bound: "cost:exhaust" } },
        },
        to: { locationOf: { bound: "cost:exhaust" } },
      },
    });
  });

  it("moves a different unit to the location of the unit chosen to pay the cost", () => {
    const game = makeGame(
      {
        p1: { base: [signpost.id, sergeant.id, poro.id] },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [gear] = namedIn(game, "p1", "base", signpost.id);
    const [a] = namedIn(game, "p1", "base", sergeant.id);
    const [b] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [a!]);
    placeAt(game, 1, "p1", [b!]);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "moveToExhaustedUnitLocation",
    });
    drive(game, (decision) => {
      expect(decision.kind).toBe("chooseObjects");
      const options = decision.options as readonly string[];
      expect([...options].sort()).toEqual([a!, b!].sort());
      return [b!];
    });
    expect(game.state.cards[b!]!.exhausted).toBe(true);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
    expect(game.state.battlefields[0]!.units).not.toContain(a);
    expect(game.state.battlefields[1]!.units).toEqual(expect.arrayContaining([a!, b!]));
  });

  it("cannot be activated without a ready friendly unit or when already exhausted", () => {
    const noUnit = makeGame({ p1: { base: [signpost.id] } }, defsOf(signpost));
    const [gear] = namedIn(noUnit, "p1", "base", signpost.id);
    expect(
      rejectionOf(() =>
        noUnit.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "moveToExhaustedUnitLocation",
        }),
      ).code,
    ).toBe("cannot_pay_cost");

    const exhausted = makeGame({ p1: { base: [signpost.id, sergeant.id] } }, defs);
    const [spent] = namedIn(exhausted, "p1", "base", signpost.id);
    exhausted.edit((draft) => {
      draft.cards[spent!]!.exhausted = true;
    });
    expect(
      rejectionOf(() =>
        exhausted.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: spent!,
          abilityId: "moveToExhaustedUnitLocation",
        }),
      ).code,
    ).toBe("card_exhausted");
  });

  it("accepts bound object costs and still rejects unbound ones", () => {
    const valid = {
      name: "Bound Cost Probe",
      abilities: [
        {
          id: "moveToExhausted",
          kind: "activated",
          cost: { exhaust: { filter: { type: "unit", controller: "friendly" } } },
          effect: {
            kind: "move",
            units: { bound: "cost:exhaust" },
            to: { locationOf: { bound: "cost:exhaust" } },
          },
        },
      ],
    };
    expect(() => buildScriptMap([valid])).not.toThrow();
    const invalid = {
      ...valid,
      name: "Unbound Cost Probe",
      abilities: [
        {
          ...valid.abilities[0]!,
          effect: {
            kind: "move",
            units: { bound: "cost:kill" },
            to: "base",
          },
        },
      ],
    };
    expect(() => buildScriptMap([invalid])).toThrow(/"cost:kill" is used before it is bound/);
  });
});
